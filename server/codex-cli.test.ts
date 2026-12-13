import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,rm,symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectCliEvent,closeCliStream,CodexCliAdapter } from './codex-cli.js';
import type { AgentRecord } from './agent-registry.js';
const agent={platform:'codex',sessionReference:'authorized',bindings:[{projectId:'aecc',maefTaskIds:['TASK']}]} as AgentRecord;
function snapshot(){let s=projectCliEvent(null,{type:'thread.started',thread_id:'authorized',prompt:'SECRET'},'0.166.0',10000,'simulated');s=projectCliEvent(s,{type:'turn.started'},'0.166.0',11000);return projectCliEvent(s,{type:'turn.completed',usage:{input_tokens:100,output_tokens:10,cached_input_tokens:80,reasoning_output_tokens:2,body:'SECRET'},item:{text:'SECRET'}},'0.166.0',12000)!;}
test('CLI whitelist omits bodies; cumulative snapshots are idempotent; optional cache fields remain unknown',()=>{
 const s=snapshot();assert.ok(!JSON.stringify(s).includes('SECRET'));assert.equal(s.dataKind,'simulated');assert.equal(s.usage?.cached_input_tokens,80);assert.equal(s.usage?.cache_write_input_tokens,undefined);
 assert.equal(projectCliEvent(s,{type:'turn.completed',usage:{input_tokens:999}},'0.166.0'),s);assert.equal(closeCliStream(s),s);
 assert.equal(projectCliEvent(null,{type:'thread.started',thread_id:'a'},'0.177.4'),null);
});
test('registered session file only; explicit scopes, no enumeration, snapshot duration and terminal status are faithful',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-cli-'));try{
 const file=join(dir,'snapshot.json');await writeFile(file,JSON.stringify({...snapshot(),preview:'SECRET'}));const adapter=new CodexCliAdapter({authorized:file},['authorized'],()=>999999);
 const r=await adapter.runtime(agent);assert.equal(r?.sourceStatus,'closed');assert.equal(r?.nativeStatus,null);assert.equal(r?.durationMs,1000);assert.equal(r?.sourceAt,null);assert.equal(r?.tokenUsage?.totalTokens,110);assert.equal(r?.tokenUsage?.cacheWriteInputTokens,null);assert.ok(!JSON.stringify(r).includes('SECRET'));
 assert.equal(await adapter.runtime({...agent,sessionReference:'other'}),null);assert.equal(await adapter.runtime({...agent,bindings:[]}),null);assert.equal(await new CodexCliAdapter({authorized:file},[]).runtime(agent),null);
 await writeFile(file,JSON.stringify({...snapshot(),sessionId:'other'}));assert.equal((await adapter.runtime(agent))?.reason,'cli_snapshot_contract_mismatch');
 await rm(file);await symlink(join(dir,'missing'),file);assert.equal((await adapter.runtime(agent))?.reason,'cli_snapshot_unavailable');
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('stream closure never infers completed/interrupted and missing usage stays unknown',()=>{
 const s=projectCliEvent(null,{type:'thread.started',thread_id:'authorized'},'0.166.0',10000);const ended=closeCliStream(s,12000);assert.equal(ended?.event,'stream.closed');assert.equal(ended?.usage,null);
});

test('invalid event/time combinations and default all-zero usage cannot claim completed real work',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-cli-invalid-'));try{const file=join(dir,'snapshot.json');const adapter=new CodexCliAdapter({authorized:file},['authorized']);
 await writeFile(file,JSON.stringify({...snapshot(),endedAt:null}));assert.equal((await adapter.runtime(agent))?.reason,'cli_snapshot_contract_mismatch');
 await writeFile(file,JSON.stringify({...snapshot(),usage:{input_tokens:0,output_tokens:0}}));assert.equal((await adapter.runtime(agent))?.tokenUsage,null);
 await writeFile(file,'x'.repeat(17000));assert.equal((await adapter.runtime(agent))?.reason,'cli_snapshot_unavailable');
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('collector drops raw item bodies and fails closed on persistence errors',async()=>{
 const {spawnSync}=await import('node:child_process');const {readFile,mkdir}=await import('node:fs/promises');const dir=await mkdtemp(join(tmpdir(),'aecc-collector-'));
 try{
 const input=[{type:'thread.started',thread_id:'authorized'},{type:'turn.started'},{type:'item.completed',item:{text:'SECRET'}},{type:'turn.completed',usage:{input_tokens:10,output_tokens:1}}].map(v=>JSON.stringify(v)).join('\n')+'\n';
 const file=join(dir,'out.json');const args=['node_modules/tsx/dist/cli.mjs','scripts/collect-codex-events.ts',file,'0.166.0','simulated'];const run=spawnSync(process.execPath,args,{input,encoding:'utf8',timeout:10000});assert.equal(run.status,0,run.stderr);assert.ok(!run.stdout.includes('SECRET'));const snapshot=await readFile(file,'utf8');assert.ok(!snapshot.includes('SECRET'));assert.equal(JSON.parse(snapshot).event,'turn.completed');
 await mkdir(join(dir,'blocked'));const failure=spawnSync(process.execPath,[...args.slice(0,2),join(dir,'blocked'),'0.166.0'],{input,encoding:'utf8',timeout:10000});assert.equal(failure.status,1);assert.ok(!failure.stdout.includes('sessionId'));assert.match(failure.stderr,/metadata collection failed/);
 }finally{await rm(dir,{recursive:true,force:true})}
});
