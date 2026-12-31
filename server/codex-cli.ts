import { isAbsolute } from 'node:path';
import { open, constants } from 'node:fs/promises';
import type { AgentRecord } from './agent-registry.js';
import { initialRuntime, type Runtime } from './codex-adapter.js';
export interface CliSnapshot {
 schemaVersion:1; source:'codex-cli-json'; dataKind:'real'|'simulated'; sessionId:string; cliVersion:string;
 event:'thread.started'|'turn.started'|'turn.completed'|'turn.failed'|'stream.closed';
 observedAt:string; startedAt:string|null; endedAt:string|null;
 usage:Record<string,number>|null;
}
const idPattern=/^[a-zA-Z0-9_-]{1,128}$/;
const fields=['input_tokens','output_tokens','cached_input_tokens','cache_write_input_tokens','reasoning_output_tokens'] as const;
function usage(value:any):Record<string,number>|null {
 if(!value||!Number.isSafeInteger(value.input_tokens+value.output_tokens)||value.input_tokens+value.output_tokens===0||!['input_tokens','output_tokens'].every(k=>Number.isSafeInteger(value[k])&&value[k]>=0))return null;
 const result:Record<string,number>={};for(const key of fields){if(value[key]!==undefined){if(!Number.isSafeInteger(value[key])||value[key]<0)return null;result[key]=value[key];}}return result;
}
// Consumes only the explicitly piped invocation. Raw items, prompts, messages and errors never leave this function.
export function projectCliEvent(prior:CliSnapshot|null,event:any,version:string,now=Date.now(),dataKind:'real'|'simulated'='real'):CliSnapshot|null {
 if(!event||typeof event!=='object'||!['0.166.0','0.180.0'].includes(version))return prior;
 const at=new Date(now).toISOString();
 if(event.type==='thread.started'){
  if(prior||typeof event.thread_id!=='string'||!idPattern.test(event.thread_id))return prior;
  return {schemaVersion:1,source:'codex-cli-json',dataKind,sessionId:event.thread_id,cliVersion:version,event:'thread.started',observedAt:at,startedAt:null,endedAt:null,usage:null};
 }
 if(!prior||prior.endedAt)return prior;
 if(event.type==='turn.started'&&!prior.startedAt)return {...prior,event:'turn.started',observedAt:at,startedAt:at};
 if((event.type==='turn.completed'||event.type==='turn.failed')&&prior.startedAt)return {...prior,event:event.type,observedAt:at,endedAt:at,usage:event.type==='turn.completed'?usage(event.usage):null};
 return prior;
}
export function closeCliStream(prior:CliSnapshot|null,now=Date.now()):CliSnapshot|null {return prior&&!prior.endedAt?{...prior,event:'stream.closed',observedAt:new Date(now).toISOString(),endedAt:new Date(now).toISOString(),usage:null}:prior;}
function parseSnapshot(v:any):CliSnapshot|null {
 if(v?.schemaVersion!==1||v.source!=='codex-cli-json'||!['real','simulated'].includes(v.dataKind)||!idPattern.test(v.sessionId)||v.cliVersion!=='0.166.0')return null;
 if(!['thread.started','turn.started','turn.completed','turn.failed','stream.closed'].includes(v.event))return null;
 const validDate=(x:any)=>typeof x==='string'&&Number.isFinite(Date.parse(x));
 if(!validDate(v.observedAt)||v.startedAt!==null&&!validDate(v.startedAt)||v.endedAt!==null&&!validDate(v.endedAt))return null;
 if(v.startedAt&&v.endedAt&&Date.parse(v.endedAt)<Date.parse(v.startedAt))return null;
 if(v.event==='thread.started'&&(v.startedAt!==null||v.endedAt!==null)||v.event==='turn.started'&&(!v.startedAt||v.endedAt!==null)||['turn.completed','turn.failed'].includes(v.event)&&(!v.startedAt||!v.endedAt)||v.event==='stream.closed'&&!v.endedAt)return null;
 return {schemaVersion:1,source:'codex-cli-json',dataKind:v.dataKind,sessionId:v.sessionId,cliVersion:v.cliVersion,event:v.event,observedAt:v.observedAt,startedAt:v.startedAt,endedAt:v.endedAt,usage:v.event==='turn.completed'?usage(v.usage):null};
}
export class CodexCliAdapter {
 constructor(private files:Record<string,string>,private allowedIds:string[],private now=()=>Date.now()){if(Object.keys(files).length>100||Object.entries(files).some(([id,path])=>!idPattern.test(id)||typeof path!=='string'||!isAbsolute(path)))throw Error('Invalid CLI snapshot configuration');}
 async runtime(agent:AgentRecord):Promise<Runtime|null>{
  const id=agent.sessionReference;if(agent.platform!=='codex'||!id||!agent.bindings.length||!this.allowedIds.includes(id)||!Object.hasOwn(this.files,id))return null;
  const base={...initialRuntime(),source:'codex-cli-json' as const};
  let file;try{
   // Never enumerate paths; refuse symlink snapshots and bound input size before reading.
   file=await open(this.files[id],constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);const stat=await file.stat();if(!stat.isFile()||stat.size>16384)throw Error();
   const buffer=Buffer.alloc(16385);const {bytesRead}=await file.read(buffer,0,buffer.length,0);if(bytesRead>16384)throw Error();const snapshot=parseSnapshot(JSON.parse(buffer.subarray(0,bytesRead).toString('utf8')));if(!snapshot||snapshot.sessionId!==id)return {...base,reason:'cli_snapshot_contract_mismatch'};
   const stale=this.now()-Date.parse(snapshot.observedAt)>15000||Date.parse(snapshot.observedAt)>this.now()+1000;
   const ended=!!snapshot.endedAt;const t=snapshot.usage;const total=t?t.input_tokens+t.output_tokens:null;
   return {...base,dataKind:snapshot.dataKind,protocolVersion:snapshot.cliVersion,compatibility:'baseline',sourceStatus:ended?'closed':stale?'stale':'connected',status:ended?'stopped':stale?'unknown':'running',observedAt:snapshot.observedAt,sourceAt:null,expiresAt:ended?null:new Date(Date.parse(snapshot.observedAt)+15000).toISOString(),eventSource:snapshot.event,nativeStatus:null,turnStatus:snapshot.event==='turn.completed'?'completed':snapshot.event==='turn.failed'?'failed':snapshot.event==='turn.started'?'inProgress':null,tokenUsage:t?{inputTokens:t.input_tokens,outputTokens:t.output_tokens,totalTokens:total!,cachedInputTokens:t.cached_input_tokens??null,cacheWriteInputTokens:t.cache_write_input_tokens??null,reasoningOutputTokens:t.reasoning_output_tokens??null}:null,usageScope:'session_cumulative_snapshot',durationMs:snapshot.startedAt&&snapshot.endedAt?Date.parse(snapshot.endedAt)-Date.parse(snapshot.startedAt):null,reason:snapshot.event==='stream.closed'?'stream_closed_without_terminal_event':stale&&!ended?'cli_snapshot_stale':''};
  }catch{return {...base,reason:'cli_snapshot_unavailable'};}finally{await file?.close();}
 }
}
