import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, rename, constants } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AgentRecord } from './agent-registry.js';
import type { Runtime } from './codex-adapter.js';
import { InputError } from './registry.js';
export const usageKeys=['inputTokens','outputTokens','cachedInputTokens','cacheWriteInputTokens','reasoningOutputTokens','totalTokens'] as const;
export type Usage=Record<typeof usageKeys[number],number|null>;
export interface ResourceSample {
 recordId:string;sessionId:string;source:string;interfaceVersion:string|null;dataKind:string;
 agentIds:string[];projectId:string|null;maefTaskIds:string[];observedAt:string;sourceAt:string|null;recordedAt:string;
 eventSource:string|null;usageScope:'session_cumulative_snapshot';usage:Usage|null;durationMs:number|null;
 diagnostics:string[];stale:boolean;terminal:boolean;model:null;cost:null;decision:string;
}
interface Observation {sessionId:string;source:string;dataKind:string;observedAt:string;terminal:boolean;stale:boolean}
interface State {schemaVersion:1;history:ResourceSample[];observations:Observation[]}
const identifier=/^[a-zA-Z0-9_-]{1,128}$/;
const safeId=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=200&&!/[\x00-\x1f]/.test(v);
const iso=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const sources=new Set(['codex-cli-json','codex-app-server']);
const events=new Set(['thread.started','turn.started','turn.completed','turn.failed','stream.closed','initialize','thread/read','thread/turns/list','thread/status/changed','turn/started','turn/completed','thread/tokenUsage/updated','error']);
const diagnosticSet=new Set(['missing_usage','stale_source','source_unavailable','counter_reset','out_of_order','timestamp_conflict','cross_source_ignored','association_changed','ambiguous_project','simulated_data','unknown_interface','history_limit_reached','optional_usage_missing']);
function usage(value:any):Usage|null {
 if(!value||!['inputTokens','outputTokens'].every(k=>Number.isSafeInteger(value[k])&&value[k]>=0)||!Number.isSafeInteger(value.inputTokens+value.outputTokens))return null;
 const result={} as Usage;for(const k of usageKeys){const n=value[k];result[k]=Number.isSafeInteger(n)&&n>=0?n:null;}result.totalTokens=value.inputTokens+value.outputTokens;return result;
}
function fingerprint(s:ResourceSample){const {recordId,recordedAt,stale,...v}=s;return createHash('sha256').update(JSON.stringify(v)).digest('hex');}
function binding(agents:AgentRecord[]){const projects=[...new Set(agents.flatMap(a=>a.bindings.map(b=>b.projectId)))].sort();return {agentIds:agents.map(a=>a.id).sort(),projectId:projects.length===1?projects[0]:null,maefTaskIds:projects.length===1?[...new Set(agents.flatMap(a=>a.bindings.flatMap(b=>b.maefTaskIds)))].sort():[]};}
// Durable resource history is separate from MAEF. One server owns this local file; writes are serialized and atomic.
export class ResourceStore {
 private queue:Promise<unknown>=Promise.resolve();
 constructor(private path:string,private now=()=>Date.now()){}
 private async read():Promise<State>{
  let file;try{file=await open(this.path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);const stat=await file.stat();if(!stat.isFile()||stat.size>16*1024*1024)throw Error('resource_store_invalid');const b=Buffer.alloc(16*1024*1024+1);const {bytesRead}=await file.read(b,0,b.length,0);if(bytesRead>b.length-1)throw Error('resource_store_invalid');const v=JSON.parse(b.subarray(0,bytesRead).toString());if(v.schemaVersion!==1||!Array.isArray(v.history)||v.history.length>10000)throw Error('resource_store_invalid');
   // Rebuild every persisted row using the same approved fields; unknown/raw attributes never reach API responses.
   const history=v.history.map((r:any)=>{
    if(!r||!identifier.test(r.sessionId)||!sources.has(r.source)||!iso(r.observedAt)||!iso(r.recordedAt)||!['real','simulated','unknown'].includes(r.dataKind)||!Array.isArray(r.agentIds)||r.agentIds.some((s:any)=>!safeId(s))||!Array.isArray(r.maefTaskIds)||r.maefTaskIds.some((s:any)=>!safeId(s))||r.projectId!==null&&!safeId(r.projectId)||!['accepted','missing','out_of_order','counter_reset','cross_source_ignored','timestamp_conflict'].includes(r.decision))throw Error('resource_store_invalid');
    return {recordId:typeof r.recordId==='string'&&/^[a-f0-9]{64}$/.test(r.recordId)?r.recordId:'',sessionId:r.sessionId,source:r.source,interfaceVersion:r.interfaceVersion==='0.166.0'?'0.166.0':null,dataKind:r.dataKind,agentIds:r.agentIds,projectId:r.projectId,maefTaskIds:r.maefTaskIds,observedAt:r.observedAt,recordedAt:r.recordedAt,sourceAt:iso(r.sourceAt)?r.sourceAt:null,eventSource:events.has(r.eventSource)?r.eventSource:null,usageScope:'session_cumulative_snapshot',usage:usage(r.usage),durationMs:Number.isSafeInteger(r.durationMs)&&r.durationMs>=0?r.durationMs:null,diagnostics:Array.isArray(r.diagnostics)?r.diagnostics.filter((d:any)=>diagnosticSet.has(d)):[],stale:!!r.stale,terminal:r.terminal===true,model:null,cost:null,decision:r.decision} as ResourceSample;
   });const observations=(v.observations??[]).map((o:any)=>{if(!o||!identifier.test(o.sessionId)||!sources.has(o.source)||!['real','simulated','unknown'].includes(o.dataKind)||!iso(o.observedAt))throw Error();return {sessionId:o.sessionId,source:o.source,dataKind:o.dataKind,observedAt:o.observedAt,terminal:o.terminal===true,stale:o.stale===true};});if(observations.length>10000)throw Error();return {schemaVersion:1,history,observations};
  }catch(e:any){if(e.code==='ENOENT')return {schemaVersion:1,history:[],observations:[]};throw Error('resource_store_unavailable');}finally{await file?.close();}
 }
 ingest(agents:AgentRecord[],runtimes:Map<string,Runtime>):Promise<void>{
  const run=async()=>{const state=await this.read();let changed=false;
   for(const id of new Set(agents.filter(a=>a.platform==='codex'&&a.sessionReference&&identifier.test(a.sessionReference)&&a.bindings.length).map(a=>a.sessionReference!))){
    const linked=agents.filter(a=>a.sessionReference===id&&a.platform==='codex'&&a.bindings.length);const r=runtimes.get(id);if(!r||!sources.has(r.source))continue;
    const rows=state.history.filter(s=>s.sessionId===id);const first=rows.find(s=>s.dataKind===r.dataKind);const currentBinding=binding(linked);const attribution=first?{agentIds:first.agentIds,projectId:first.projectId,maefTaskIds:first.maefTaskIds}:currentBinding;
    const diagnostics:string[]=[];if(JSON.stringify(currentBinding)!==JSON.stringify(attribution))diagnostics.push('association_changed');if(!attribution.projectId)diagnostics.push('ambiguous_project');
    const u=r.compatibility==='baseline'?usage(r.tokenUsage):null;if(!u)diagnostics.push('missing_usage');else if(usageKeys.some(k=>u[k]===null))diagnostics.push('optional_usage_missing');
    if(r.dataKind==='simulated')diagnostics.push('simulated_data');if(r.compatibility!=='baseline')diagnostics.push('unknown_interface');
    const stale=r.sourceStatus==='stale'||!!r.expiresAt&&this.now()>=Date.parse(r.expiresAt);if(stale)diagnostics.push('stale_source');if(['disconnected','not_connected'].includes(r.sourceStatus))diagnostics.push('source_unavailable');
    const observedAt=iso(r.observedAt)?r.observedAt:new Date(this.now()).toISOString();
    const s:ResourceSample={recordId:'',sessionId:id,source:r.source,interfaceVersion:r.protocolVersion==='0.166.0'?'0.166.0':null,dataKind:r.dataKind, ...attribution,observedAt,sourceAt:iso(r.sourceAt)?r.sourceAt:null,recordedAt:new Date(this.now()).toISOString(),eventSource:events.has(r.eventSource!)?r.eventSource:null,usageScope:'session_cumulative_snapshot',usage:u,durationMs:Number.isSafeInteger(r.durationMs)&&r.durationMs!>=0?r.durationMs!:null,diagnostics,stale,terminal:['completed','failed','interrupted'].includes(r.turnStatus??'')||r.sourceStatus==='closed',model:null,cost:null,decision:u?'accepted':'missing'};
    const accepted=rows.filter(row=>row.decision==='accepted'&&row.usage&&row.dataKind===r.dataKind);const prior=accepted.at(-1);
    if(prior&&u){
     if(s.source!==prior.source||s.dataKind!==prior.dataKind){s.decision='cross_source_ignored';s.diagnostics.push('cross_source_ignored');}
     else if(Date.parse(s.observedAt)<Date.parse(prior.observedAt)){s.decision='out_of_order';s.diagnostics.push('out_of_order');}
     else if(Date.parse(s.observedAt)===Date.parse(prior.observedAt)&&JSON.stringify(u)!==JSON.stringify(prior.usage)){s.decision='timestamp_conflict';s.diagnostics.push('timestamp_conflict');}
     else if(rows.some(row=>row.decision==='counter_reset'&&row.dataKind===r.dataKind&&row.source===r.source)||usageKeys.some(k=>u[k]!==null&&prior.usage![k]!==null&&u[k]!<prior.usage![k]!)){s.decision='counter_reset';s.diagnostics.push('counter_reset');}
    }
    const headIndex=state.observations.findIndex(o=>o.sessionId===id&&o.source===s.source&&o.dataKind===s.dataKind);const head=state.observations[headIndex];
    if(!head||Date.parse(s.observedAt)>=Date.parse(head.observedAt)){const observation={sessionId:id,source:s.source,dataKind:s.dataKind,observedAt:s.observedAt,terminal:s.terminal,stale:s.stale};if(JSON.stringify(head)!==JSON.stringify(observation)){if(headIndex<0)state.observations.push(observation);else state.observations[headIndex]=observation;changed=true;}}
    // Identical values from repeated polling are one observation, irrespective of local refresh time.
    const last=rows.at(-1);if(last&&JSON.stringify([last.source,last.dataKind,last.usage,last.eventSource,last.durationMs,last.terminal,last.sourceAt,last.diagnostics,last.decision])===JSON.stringify([s.source,s.dataKind,s.usage,s.eventSource,s.durationMs,s.terminal,s.sourceAt,s.diagnostics,s.decision]))continue;
    s.recordId=fingerprint(s);if(rows.some(row=>row.recordId===s.recordId))continue;
    if(state.history.length>=10000)throw Error('resource_history_limit_reached');state.history.push(s);changed=true;
   }
   if(changed){const serialized=JSON.stringify(state);if(Buffer.byteLength(serialized)>16*1024*1024||state.observations.length>10000)throw Error('resource_history_limit_reached');await mkdir(dirname(this.path),{recursive:true,mode:0o700});const temp=this.path+'.'+randomUUID()+'.tmp';const file=await open(temp,'wx',0o600);try{await file.writeFile(serialized);}finally{await file.close();}await rename(temp,this.path);}
  };const next=this.queue.then(run);this.queue=next.catch(()=>{});return next;
 }
 async query(filters:Record<string,string|undefined>={}){
  await this.queue;const state=await this.read();const {project_id,agent_id,session_id,source,data_kind,from,to}=filters;
  if(source&&!sources.has(source)||data_kind&&!['real','simulated','unknown'].includes(data_kind)||from&&!iso(from)||to&&!iso(to)||from&&to&&Date.parse(from)>Date.parse(to))throw new InputError('资源筛选参数无效');
  const scope=state.history.filter(s=>(!project_id||s.projectId===project_id)&&(!agent_id||s.agentIds.includes(agent_id))&&(!session_id||s.sessionId===session_id)&&(!source||s.source===source)&&(!data_kind||s.dataKind===data_kind)&&(!from||Date.parse(s.observedAt)>=Date.parse(from))&&(!to||Date.parse(s.observedAt)<=Date.parse(to)));
  const sessions:ResourceSample[]=[];
  for(const id of new Set(scope.map(s=>s.sessionId))){
   const rows=scope.filter(s=>s.sessionId===id);const latest=rows.at(-1)!;
   const accepted=rows.filter(s=>s.decision==='accepted'&&s.usage&&s.dataKind==='real').at(-1)??rows.filter(s=>s.decision==='accepted'&&s.usage).at(-1);
   const evidence=accepted??latest;const matching=rows.filter(s=>s.source===evidence.source&&s.dataKind===evidence.dataKind);const recent=matching.at(-1)!;
   const persistent=new Set(['counter_reset','out_of_order','cross_source_ignored','timestamp_conflict','association_changed']);
   const diagnostics=[...new Set([...recent.diagnostics,...rows.flatMap(s=>s.diagnostics.filter(d=>persistent.has(d)&&s.dataKind===evidence.dataKind&&(s.source===evidence.source||d==='cross_source_ignored'||d==='association_changed')))])];
   const head=state.observations.find(o=>o.sessionId===id&&o.source===evidence.source&&o.dataKind===evidence.dataKind);
   sessions.push({...evidence,usage:accepted?.usage??null,diagnostics,stale:head?head.stale||!head.terminal&&this.now()-Date.parse(head.observedAt)>15000:recent.stale,lastObservedAt:head?.observedAt??evidence.observedAt} as ResourceSample);
  }
  const known=sessions.filter(s=>s.usage&&s.dataKind==='real');const summary:any={sessionCount:sessions.length,knownSessionCount:known.length,unknownSessionCount:sessions.length-known.length};
  for(const k of usageKeys){const values=known.map(s=>s.usage![k]).filter((v):v is number=>v!==null);const sum=values.reduce((a,b)=>a+b,0);summary[k]=values.length&&Number.isSafeInteger(sum)?sum:null;}
  summary.coverage=!sessions.length?'empty':known.length===sessions.length&&sessions.every(s=>!s.stale&&!s.diagnostics.length)?'complete':'partial';
  return {queriedAt:new Date(this.now()).toISOString(),summary,sessions,history:scope.slice(-500).reverse(),diagnostics:[...(scope.length>500?['history_truncated_to_latest_500']:[]),...(summary.coverage==='partial'?['partial_coverage']:[])]};
 }
}
