import type { AgentRecord } from './agent-registry.js';

export interface Runtime {
 status: string; sourceStatus: string; observedAt: string | null; sourceAt: string | null;
 source: 'codex-app-server' | 'codex-cli-json'; dataKind: 'real' | 'unknown' | 'simulated'; protocolVersion: string | null;
 compatibility: string; nativeStatus: string | null; turnStatus: string | null;
 eventSource: string | null; model: string | null; tokenUsage: {inputTokens:number;outputTokens:number;totalTokens:number;cachedInputTokens?:number|null;cacheWriteInputTokens?:number|null;reasoningOutputTokens?:number|null} | null;
 usageScope?:'session_cumulative_snapshot'; durationMs?:number|null;
 reason: string; expiresAt: string | null;
}
export interface SocketLike {
 readyState: number; send(data:string):void; close():void;
 addEventListener(type:string, listener:(event:any)=>void):void;
}
const sessionPattern=/^[a-zA-Z0-9_-]{1,128}$/;
const nativeStates=new Set(['idle','active','notLoaded','systemError']);
const turnStates=new Set(['inProgress','completed','interrupted','failed']);
const models=/^[a-zA-Z0-9_.:/-]{1,100}$/;
export function initialRuntime():Runtime { return {status:'unavailable',sourceStatus:'not_connected',observedAt:null,sourceAt:null,source:'codex-app-server',dataKind:'unknown',protocolVersion:null,compatibility:'unchecked',nativeStatus:null,turnStatus:null,eventSource:null,model:null,tokenUsage:null,reason:'未配置受控 Codex 连接或 Session 未获授权',expiresAt:null}; }

// Operator-owned connection only. No URL, executable, credentials or control methods enter through HTTP.
export class CodexAdapter {
 private socket:SocketLike|null=null;
 private connected=false; private initialized=false; private version:string|null=null; private compatibility='unchecked';
 private sequence=0; private generation=0; private connecting=false;
 private allowed=new Set<string>(); private states=new Map<string,Runtime>();
 private pending=new Map<number,{method:string;session?:string;timer:ReturnType<typeof setTimeout>}>();
 private diagnostics=new Map<string,Map<string,string>>();
 private stateTimes=new Map<string,number>();
 private openTimer:ReturnType<typeof setTimeout>|null=null;
 private timer:ReturnType<typeof setInterval>|null=null;
 constructor(private options:{url?:string;sessionIds?:string[];ttlMs?:number;pollMs?:number;requestTimeoutMs?:number;socketFactory?:(url:string)=>SocketLike;now?:()=>number}={}) {
  if(options.url){const u=new URL(options.url);if(u.protocol!=='ws:'||!['127.0.0.1','[::1]','localhost'].includes(u.hostname)||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error('Codex endpoint must be a loopback WebSocket URL without credentials');}
  if((options.sessionIds??[]).some(id=>!sessionPattern.test(id)))throw Error('Invalid Codex Session allowlist');
 }
 private now(){return this.options.now?.()??Date.now();}
 sync(agents:AgentRecord[]){
  const authorized=new Set(this.options.sessionIds??[]);
  const next=new Set(agents.filter(a=>a.platform==='codex'&&a.bindings.length&&a.sessionReference&&authorized.has(a.sessionReference)).map(a=>a.sessionReference!));
  for(const id of this.states.keys())if(!next.has(id)){this.states.delete(id);this.stateTimes.delete(id);this.diagnostics.delete(id);}
  this.allowed=next;
  if(!next.size){this.stop();return;}
  if(!this.options.url)return;
  if(!this.timer){this.timer=setInterval(()=>this.poll(),this.options.pollMs??5000);this.timer.unref();}
  if(!this.socket&&!this.connecting)this.connect();
  else if(this.initialized)this.poll();
 }
 private connect(){
  this.connecting=true;this.initialized=false;const generation=++this.generation;
  try {
   const socket=this.options.socketFactory?.(this.options.url!)??new WebSocket(this.options.url!) as unknown as SocketLike;this.socket=socket;this.openTimer=setTimeout(()=>{if(generation===this.generation)this.disconnect('connect_timeout')},this.options.requestTimeoutMs??10000);this.openTimer.unref();
   socket.addEventListener('open',()=>{if(generation!==this.generation)return;if(this.openTimer)clearTimeout(this.openTimer);this.openTimer=null;this.connecting=false;this.connected=true;this.request('initialize',{clientInfo:{name:'aecc_readonly_monitor',version:'0.4.0'},capabilities:{experimentalApi:true}});});
   socket.addEventListener('message',event=>{if(generation!==this.generation||typeof event.data!=='string'||event.data.length>2*1024*1024)return;try{this.receive(JSON.parse(event.data));}catch{this.diagnose('invalid_message');}});
   socket.addEventListener('close',()=>{if(generation===this.generation)this.disconnect('disconnected');});
   socket.addEventListener('error',()=>{if(generation===this.generation)this.disconnect('connection_error');});
  } catch {this.disconnect('connection_error');}
 }
 private disconnect(reason:string){if(this.openTimer)clearTimeout(this.openTimer);this.openTimer=null;this.generation++;const socket=this.socket;this.socket=null;this.connecting=false;this.connected=false;this.initialized=false;for(const entry of this.pending.values())clearTimeout(entry.timer);this.pending.clear();socket?.close();this.diagnose(reason);}
 private diagnose(reason:string){for(const id of this.allowed){const r=this.states.get(id)??initialRuntime();this.states.set(id,{...r,reason,protocolVersion:this.version,compatibility:this.compatibility});}}
 private request(method:string,params:unknown,session?:string){
  if(!this.socket||!this.connected)return;
  const id=++this.sequence;
  const timer=setTimeout(()=>{this.pending.delete(id);if(method==='initialize')this.disconnect('initialize_timeout');else if(session&&this.allowed.has(session))this.update(session,{reason:method+'_timeout'},method,null);},this.options.requestTimeoutMs??10000);timer.unref();
  this.pending.set(id,{method,session,timer});
  try{this.socket.send(JSON.stringify({id,method,params}));}catch{this.disconnect('send_failed');}
 }
 private poll(){
  if(!this.socket&&!this.connecting&&this.allowed.size){this.connect();return;}
  if(!this.initialized||this.compatibility!=='baseline')return;
  for(const id of this.allowed)if(![...this.pending.values()].some(p=>p.session===id)){this.request('thread/read',{threadId:id,includeTurns:false},id);this.request('thread/turns/list',{threadId:id,limit:1,sortDirection:'desc',itemsView:'notLoaded'},id);}
 }
 private update(id:string,patch:Partial<Runtime>,eventSource:string,sourceAt:unknown){
  if(!this.allowed.has(id))return;
  const reasons=this.diagnostics.get(id)??new Map<string,string>();if(patch.reason!==undefined){if(patch.reason)reasons.set(eventSource,patch.reason);else reasons.delete(eventSource);}this.diagnostics.set(id,reasons);const prior=this.states.get(id);const now=this.now();if(Object.hasOwn(patch,'nativeStatus'))this.stateTimes.set(id,now);this.states.set(id,{...(this.states.get(id)??initialRuntime()),...patch,reason:[...reasons.values()].join(' / '),dataKind:'real',protocolVersion:this.version,compatibility:this.compatibility,sourceStatus:'connected',observedAt:new Date(now).toISOString(),expiresAt:new Date((this.stateTimes.get(id)??0)+(this.options.ttlMs??15000)).toISOString(),eventSource:eventSource==='thread/read'&&prior?.sourceAt?prior.eventSource:eventSource,sourceAt:eventSource==='thread/read'&&prior?.sourceAt?prior.sourceAt:typeof sourceAt==='number'&&Number.isFinite(sourceAt)&&sourceAt>0&&sourceAt<8640000000000000?new Date(sourceAt).toISOString():null});
 }
 // Immediately project a parsed message onto approved fields. Never retain raw packets or remote error text.
 private receive(m:any){
  if(!m||typeof m!=='object')return;
  if(typeof m.id==='number'){
   const p=this.pending.get(m.id);if(!p)return;this.pending.delete(m.id);clearTimeout(p.timer);
   if(m.error){if(p.method==='initialize')this.disconnect('initialize_rejected');else if(p.session)this.update(p.session,{reason:typeof m.error.code==='number'?`${p.method}_rpc_error:${m.error.code}`:'metadata_rpc_error',...(p.method==='thread/read'?{nativeStatus:null}:{})},p.method,null);return;}
   if(p.method==='initialize'){
    const match=typeof m.result?.userAgent==='string'?m.result.userAgent.match(/\/(\d+\.\d+\.\d+(?:-[\w.]+)?)(?:\s|$)/):null;
    this.version=match?.[1]??null;this.compatibility=this.version==='0.166.0'?'baseline':'unverified_version';
    this.socket?.send(JSON.stringify({method:'initialized'}));this.initialized=true;this.diagnose(this.compatibility==='baseline'?'awaiting_metadata':'protocol_version_not_verified');this.poll();return;
   }
   if(p.method==='thread/turns/list'&&p.session&&this.allowed.has(p.session)){
    if(!Array.isArray(m.result?.data)){this.update(p.session,{reason:'turn_metadata_contract_mismatch'},p.method,null);return;}const t=m.result.data[0];if(!t)this.update(p.session,{reason:''},p.method,null);
    if(t){const status=turnStates.has(t.status)?t.status:null;const at=typeof t.completedAt==='number'?t.completedAt:typeof t.startedAt==='number'?t.startedAt:null;
     this.update(p.session,{turnStatus:status,reason:status?'':'unknown_turn_status'},'thread/turns/list',at===null?null:at*1000);}
    return;
   }
   if(p.session&&this.allowed.has(p.session)&&m.result?.thread?.id===p.session){
    const t=m.result.thread;this.update(p.session,{nativeStatus:nativeStates.has(t.status?.type)?t.status.type:null,model:typeof t.model==='string'&&models.test(t.model)?t.model:null,reason:nativeStates.has(t.status?.type)?'':'unknown_native_status'},'thread/read',null);
   } else if(p.session)this.update(p.session,{reason:'metadata_contract_mismatch',nativeStatus:null},'thread/read',null);
   return;
  }
  if(!this.initialized||this.compatibility!=='baseline')return;
  const p=m.params;const id=p?.threadId;if(typeof id!=='string'||!this.allowed.has(id))return;
  if(m.method==='thread/status/changed')this.update(id,{nativeStatus:nativeStates.has(p.status?.type)?p.status.type:null,reason:nativeStates.has(p.status?.type)?'':'unknown_native_status'},m.method,m.emittedAtMs);
  if(m.method==='turn/started'||m.method==='turn/completed')this.update(id,{turnStatus:turnStates.has(p.turn?.status)?p.turn.status:null,reason:turnStates.has(p.turn?.status)?'':'unknown_turn_status'},m.method,m.emittedAtMs);
  if(m.method==='thread/tokenUsage/updated'){
   const t=p.tokenUsage?.total;const valid=t&&['inputTokens','outputTokens','totalTokens'].every(k=>Number.isSafeInteger(t[k])&&t[k]>=0);
   this.update(id,{tokenUsage:valid?{inputTokens:t.inputTokens,outputTokens:t.outputTokens,totalTokens:t.totalTokens}:null,reason:valid?'':'invalid_token_usage'},m.method,m.emittedAtMs);
  }
  if(m.method==='error')this.update(id,{reason:p.error?.codexErrorInfo?.responseStreamDisconnected?'response_stream_disconnected':'runtime_error'},'error',m.emittedAtMs);
 }
 runtime(agent:AgentRecord):Runtime{
  if(agent.platform!=='codex'||!agent.sessionReference||!this.allowed.has(agent.sessionReference))return initialRuntime();
  const r=this.states.get(agent.sessionReference)??initialRuntime();const stale=!this.initialized||this.compatibility!=='baseline'||!this.stateTimes.has(agent.sessionReference)||this.now()>=Date.parse(r.expiresAt!);
  return {...r,protocolVersion:this.version,compatibility:this.compatibility,status:!this.connected?'unavailable':stale?'unknown':r.nativeStatus??'unknown',sourceStatus:!this.connected?'disconnected':stale?'stale':'connected'};
 }
 stop(){if(this.timer)clearInterval(this.timer);this.timer=null;this.disconnect('disconnected');}
}
