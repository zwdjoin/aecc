import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ResourceStore } from './resources.js';
import { initialRuntime,type Runtime } from './codex-adapter.js';
import type { AgentRecord } from './agent-registry.js';
const a={id:'agent-a',platform:'codex',sessionReference:'session-a',bindings:[{projectId:'aecc',maefTaskIds:['TASK-MODEL-RESOURCE-CENTER']}]} as AgentRecord;
const at=(n:number)=>new Date(1767225600000+n*1000).toISOString();
const runtime=(input=10,output=2,n=0,more:Partial<Runtime>={}):Runtime=>({...initialRuntime(),source:'codex-cli-json',dataKind:'real',compatibility:'baseline',protocolVersion:'0.166.0',observedAt:at(n),sourceStatus:'closed',turnStatus:'completed',eventSource:'turn.completed',durationMs:1000,tokenUsage:{inputTokens:input,outputTokens:output,totalTokens:input+output,cachedInputTokens:0,cacheWriteInputTokens:0,reasoningOutputTokens:0},...more});
async function fixture(){const dir=await mkdtemp(join(tmpdir(),'aecc-resources-'));return {dir,store:new ResourceStore(join(dir,'resources.json'))};}
test('real engineering-generated counter vectors preserve cumulative identity without refresh sums',async()=>{
 const vectors=JSON.parse(await readFile('tests/fixtures/resource-counters.json','utf8'));
 for(const v of vectors){const {dir,store}=await fixture();try{for(const s of v.inputs)await store.ingest([a],new Map([['session-a',runtime(s.inputTokens,s.outputTokens,0,{observedAt:s.observedAt})]]));const result=await store.query();assert.equal(result.summary.inputTokens,v.expectedInputTokens,v.name);assert.equal(result.summary.outputTokens,v.expectedOutputTokens,v.name);}finally{await rm(dir,{recursive:true,force:true})}}
});
test('coverage vectors distinguish zero, unknown and simulated values',async()=>{
 const vectors=JSON.parse(await readFile('tests/fixtures/resource-coverage.json','utf8'));
 for(const v of vectors){const {dir,store}=await fixture();try{await store.ingest([a],new Map([['session-a',runtime(12,3,0,{dataKind:v.dataKind,tokenUsage:v.usage})]]));const result=await store.query();assert.equal(result.summary.knownSessionCount,v.expectedKnownSessionCount);assert.equal(result.summary.cachedInputTokens,v.expectedCachedInputTokens);}finally{await rm(dir,{recursive:true,force:true})}}
});
test('restart, duplicate polls, independent sessions and agent duplication have stable totals',async()=>{
 const {dir,store}=await fixture();try{const b={...a,id:'agent-b',sessionReference:'session-b'};const rs=new Map([['session-a',runtime()],['session-b',runtime(20,4)]]);await Promise.all([store.ingest([a,b,{...a,id:'shared'}],rs),store.ingest([a,b,{...a,id:'shared'}],rs)]);const before=await store.query();assert.equal(before.summary.totalTokens,36);assert.equal(before.history.length,2);const restarted=new ResourceStore(join(dir,'resources.json'));assert.deepEqual((await restarted.query()).summary,before.summary);await restarted.ingest([a,b,{...a,id:'shared'}],rs);assert.equal((await restarted.query()).summary.totalTokens,36);assert.equal((await restarted.query()).history.length,2);}finally{await rm(dir,{recursive:true,force:true})}
});
test('cross-source counts ignored and re-association cannot move historical spend',async()=>{
 const {dir,store}=await fixture();try{await store.ingest([a],new Map([['session-a',runtime()]]));await store.ingest([{...a,bindings:[{projectId:'other',maefTaskIds:['PRIVATE-TASK']}]}],new Map([['session-a',runtime(90,8,1,{source:'codex-app-server'})]]));const r=await store.query();assert.equal(r.summary.totalTokens,12);assert.ok(r.sessions[0].diagnostics.includes('cross_source_ignored'));assert.ok(r.sessions[0].diagnostics.includes('association_changed'));assert.equal((await store.query({project_id:'other'})).summary.sessionCount,0);assert.ok(!JSON.stringify(await store.query({project_id:'aecc'})).includes('PRIVATE-TASK'));}finally{await rm(dir,{recursive:true,force:true})}
});
test('missing or conflicting data preserve last accepted resource counts and diagnostics',async()=>{
 const {dir,store}=await fixture();try{await store.ingest([a],new Map([['session-a',runtime()]]));await store.ingest([a],new Map([['session-a',runtime(40,8,0)]]));await store.ingest([a],new Map([['session-a',runtime(10,2,1,{tokenUsage:null})]]));const r=await store.query();assert.equal(r.summary.totalTokens,12);assert.equal(r.summary.coverage,'partial');assert.ok(r.sessions[0].diagnostics.includes('timestamp_conflict'));assert.equal(r.sessions[0].model,null);assert.equal(r.sessions[0].cost,null);}finally{await rm(dir,{recursive:true,force:true})}
});
test('filters are snapshot selection, reject invalid dates; disk projection excludes raw fields',async()=>{
 const {dir,store}=await fixture();try{await store.ingest([a],new Map([['session-a',runtime()]]));await store.ingest([a],new Map([['session-a',runtime(20,4,1)]]));assert.equal((await store.query({from:at(1)})).summary.totalTokens,24);assert.equal((await store.query({agent_id:'missing'})).summary.sessionCount,0);await assert.rejects(store.query({from:'bad'}));const file=join(dir,'resources.json');const data=JSON.parse(await readFile(file,'utf8'));data.history[0].prompt='SECRET';await writeFile(file,JSON.stringify(data));assert.ok(!JSON.stringify(await store.query()).includes('SECRET'));}finally{await rm(dir,{recursive:true,force:true})}
});

test('freshness updates without duplicating usage history and terminal changes persist',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-resource-time-'));let now=Date.parse(at(20));const store=new ResourceStore(join(dir,'r.json'),()=>now);
 try{await store.ingest([a],new Map([['session-a',runtime(10,2,0,{sourceStatus:'connected',turnStatus:'inProgress',durationMs:null})]]));await store.ingest([a],new Map([['session-a',runtime(10,2,19,{sourceStatus:'connected',turnStatus:'inProgress',durationMs:null})]]));const q=await store.query();assert.equal(q.summary.totalTokens,12);assert.equal(q.history.length,1);assert.equal(q.sessions[0].stale,false);assert.equal(q.sessions[0].observedAt,at(0));
 await store.ingest([a],new Map([['session-a',runtime(10,2,20,{sourceStatus:'closed',turnStatus:'interrupted',durationMs:null})]]));now=Date.parse(at(100));assert.equal((await store.query()).sessions[0].stale,false);assert.equal((await store.query()).history.length,2);
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('simulated reset and source timestamps never contaminate accepted real evidence',async()=>{
 const {dir,store}=await fixture();try{
 await store.ingest([a],new Map([['session-a',runtime(10,2,0)]]));await store.ingest([a],new Map([['session-a',runtime(20,4,1,{dataKind:'simulated',source:'codex-app-server'})]]));await store.ingest([a],new Map([['session-a',runtime(5,1,2,{dataKind:'simulated',source:'codex-app-server'})]]));
 const q=await store.query();assert.equal(q.sessions[0].source,'codex-cli-json');assert.equal(q.sessions[0].observedAt,at(0));assert.equal(q.sessions[0].dataKind,'real');
 await store.ingest([a],new Map([['session-a',runtime(30,6,3)]]));const result=await store.query();assert.equal(result.summary.totalTokens,36);assert.ok(!result.sessions[0].diagnostics.includes('counter_reset'));
 }finally{await rm(dir,{recursive:true,force:true})}
});
