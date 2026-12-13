import test from 'node:test';
import assert from 'node:assert/strict';
import { CodexAdapter, type SocketLike } from './codex-adapter.js';
import type { AgentRecord } from './agent-registry.js';
class Socket implements SocketLike {
 readyState=1; sent:any[]=[]; handlers=new Map<string,((e:any)=>void)[]>();
 addEventListener(k:string,f:(e:any)=>void){this.handlers.set(k,[...(this.handlers.get(k)??[]),f]);}
 emit(k:string,e:any={}){for(const f of this.handlers.get(k)??[])f(e);}
 send(s:string){this.sent.push(JSON.parse(s));} close(){}
 receive(m:unknown){this.emit('message',{data:JSON.stringify(m)});}
}
const agent={id:'a',platform:'codex',sessionReference:'test-session',bindings:[{projectId:'p',maefTaskIds:['TASK']}]} as AgentRecord;
function setup(version='0.166.0'){
 let now=100000;const socket=new Socket();const adapter=new CodexAdapter({url:'ws://127.0.0.1:4999',sessionIds:['test-session'],socketFactory:()=>socket,now:()=>now,ttlMs:1000});
 adapter.sync([agent]);socket.emit('open');socket.receive({id:socket.sent[0].id,result:{userAgent:`aecc/${version} (Mac OS)`}});
 return {socket,adapter,advance:()=>{now+=2000}};
}
test('only explicitly registered and operator-approved project sessions are queried; protocol contains no controls',()=>{
 const {socket,adapter}=setup();try {
  assert.deepEqual(socket.sent.map(m=>m.method),['initialize','initialized','thread/read','thread/turns/list']);assert.deepEqual(socket.sent[2].params,{threadId:'test-session',includeTurns:false});
  adapter.sync([{...agent,sessionReference:'private-session'}]);assert.equal(adapter.runtime(agent).status,'unavailable');
  assert.ok(!JSON.stringify(socket.sent).includes('private-session'));
 }finally{adapter.stop()}
});
test('metadata whitelist excludes preview, body, paths and errors; states retain interrupted semantics and provenance',()=>{
 const {socket,adapter,advance}=setup();try {
  socket.receive({id:socket.sent[2].id,result:{thread:{id:'test-session',status:{type:'idle'},model:'gpt-6.1-sol',preview:'SECRET',path:'SECRET',turns:[{prompt:'SECRET'}]}}});
  assert.equal(adapter.runtime(agent).nativeStatus,'idle');assert.equal(adapter.runtime(agent).tokenUsage,null);
  socket.receive({method:'thread/status/changed',params:{threadId:'private-session',status:{type:'active'}}});assert.equal(adapter.runtime(agent).nativeStatus,'idle');
  socket.receive({method:'thread/status/changed',emittedAtMs:90000,params:{threadId:'test-session',status:{type:'active'}}});assert.equal(adapter.runtime(agent).status,'active');
  socket.receive({method:'turn/completed',emittedAtMs:95000,params:{threadId:'test-session',turn:{status:'interrupted',items:[{text:'SECRET'}]}}});
  socket.receive({method:'thread/status/changed',emittedAtMs:96000,params:{threadId:'test-session',status:{type:'idle'}}});
  assert.equal(adapter.runtime(agent).turnStatus,'interrupted');assert.equal(adapter.runtime(agent).status,'idle');assert.equal(adapter.runtime(agent).sourceAt,new Date(96000).toISOString());
  assert.ok(!JSON.stringify(adapter.runtime(agent)).includes('SECRET'));
  advance();assert.equal(adapter.runtime(agent).sourceStatus,'stale');assert.equal(adapter.runtime(agent).status,'unknown');
  socket.emit('close');assert.equal(adapter.runtime(agent).sourceStatus,'disconnected');assert.equal(adapter.runtime(agent).status,'unavailable');assert.equal(adapter.runtime(agent).turnStatus,'interrupted');
 }finally{adapter.stop()}
});
test('0.172.0-alpha.2 gets separate fail-closed compatibility result; no metadata query assumed compatible',()=>{
 const {socket,adapter}=setup('0.172.0-alpha.2');try{assert.equal(adapter.runtime(agent).protocolVersion,'0.172.0-alpha.2');assert.equal(adapter.runtime(agent).compatibility,'unverified_version');assert.equal(socket.sent.length,2);assert.equal(adapter.runtime(agent).reason,'protocol_version_not_verified')}finally{adapter.stop()}
});
test('unknown states and malformed token values never become success or zero',()=>{
 const {socket,adapter}=setup();try{
 socket.receive({method:'thread/status/changed',params:{threadId:'test-session',status:{type:'SECRET'}}});assert.equal(adapter.runtime(agent).nativeStatus,null);assert.equal(adapter.runtime(agent).reason,'unknown_native_status');
 socket.receive({method:'thread/tokenUsage/updated',params:{threadId:'test-session',tokenUsage:{total:{inputTokens:2,outputTokens:-1,totalTokens:1}}}});assert.equal(adapter.runtime(agent).tokenUsage,null);
 socket.receive({method:'thread/tokenUsage/updated',params:{threadId:'test-session',tokenUsage:{total:{inputTokens:2,outputTokens:1,totalTokens:3}}}});assert.equal(adapter.runtime(agent).tokenUsage?.totalTokens,3);
 socket.receive({method:'error',params:{threadId:'test-session',error:{message:'SECRET',data:'SECRET'}}});assert.ok(!JSON.stringify(adapter.runtime(agent)).includes('SECRET'));
 }finally{adapter.stop()}
});
test('endpoint configuration forbids nonlocal hosts and credential-bearing URLs',()=>{
 for(const url of ['ws://example.com:10','wss://127.0.0.1:10','ws://user:secret@localhost:10','ws://localhost:10/?token=secret'])assert.throws(()=>new CodexAdapter({url}));
});

test('non-status events do not extend state freshness, and reconnect initialization gates old status',()=>{
 const {socket,adapter,advance}=setup();try{
 socket.receive({id:socket.sent[2].id,result:{thread:{id:'test-session',status:{type:'active'}}}});advance();
 socket.receive({method:'error',params:{threadId:'test-session',error:{message:'ignored'}}});assert.equal(adapter.runtime(agent).sourceStatus,'stale');
 socket.emit('close');adapter.sync([agent]);socket.emit('open');assert.equal(adapter.runtime(agent).status,'unknown');
 }finally{adapter.stop()}
});
test('stuck connecting socket times out without exposing transport exception text',async()=>{
 const socket=new Socket();const adapter=new CodexAdapter({url:'ws://127.0.0.1:4999',sessionIds:['test-session'],socketFactory:()=>socket,requestTimeoutMs:10});
 try{adapter.sync([agent]);await new Promise(r=>setTimeout(r,30));assert.equal(adapter.runtime(agent).reason,'connect_timeout');assert.equal(adapter.runtime(agent).sourceStatus,'disconnected')}finally{adapter.stop()}
});
test('latest turn metadata uses notLoaded and retains original interrupted result and source timestamp',()=>{
 const {socket,adapter}=setup();try{
 const request=socket.sent.find(m=>m.method==='thread/turns/list');assert.equal(request.params.itemsView,'notLoaded');
 socket.receive({id:request.id,result:{data:[{status:'interrupted',completedAt:90,items:[]}]}});assert.equal(adapter.runtime(agent).turnStatus,'interrupted');assert.equal(adapter.runtime(agent).sourceAt,new Date(90000).toISOString());assert.equal(adapter.runtime(agent).eventSource,'thread/turns/list');
 }finally{adapter.stop()}
});

test('metadata success cannot hide independent turn metadata failure',()=>{
 const {socket,adapter}=setup();try{
 const read=socket.sent.find(m=>m.method==='thread/read');const turns=socket.sent.find(m=>m.method==='thread/turns/list');
 socket.receive({id:turns.id,error:{code:-32600,message:'SECRET'}});
 socket.receive({id:read.id,result:{thread:{id:'test-session',status:{type:'idle'}}}});
 assert.equal(adapter.runtime(agent).status,'idle');assert.match(adapter.runtime(agent).reason,/thread\/turns\/list_rpc_error:-32600/);
 }finally{adapter.stop()}
});
