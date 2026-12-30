import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,chmod,realpath,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PassThrough } from 'node:stream';
import { EventEmitter,once } from 'node:events';
import { Registry } from './registry.js';
import { AgentRegistry } from './agent-registry.js';
import { DelegationManager } from './delegation.js';
import { allowTestAuthorization } from './test-authorization.js';
const exec=promisify(execFile);
async function fixture(runner?:any){
 const dir=await realpath(await mkdtemp(join(tmpdir(),'aecc-delegate-'))),root=join(dir,'workspace'),dataDir=join(dir,'data');await mkdir(root);await exec('/usr/bin/git',['init',root]);await exec('/usr/bin/git',['-C',root,'remote','add','origin','git@github.com:zwdjoin/aecc.git']);
 const bin=join(dir,'codex');await writeFile(bin,'#!/bin/sh\nprintf "codex-cli 0.166.0\\n"\n');await chmod(bin,0o700);
 const registry=new Registry(join(dataDir,'projects.json')),agents=new AgentRegistry(join(dataDir,'agents.json'));const agent=await agents.save({name:'execution',platform:'codex',capabilities:[],bindings:[{projectId:'aecc',maefTaskIds:[]}]},await registry.list());
 const options={dataDir,executor:bin,workspaces:{aecc:{root,repository:'zwdjoin/aecc'}},registry,agents,runner};const manager=new DelegationManager(options);const input={projectId:'aecc',agentId:agent.id,target:{type:'new',label:'PRIVATE_TARGET'},goal:'PRIVATE_GOAL',prompt:'PRIVATE_PROMPT',plannedTokenBudget:100};return {dir,root,dataDir,bin,manager,options,input};
}
function child(){const c:any=new EventEmitter();c.stdin=new PassThrough();c.stdout=new PassThrough();c.stderr=new PassThrough();c.kill=()=>{c.emit('close',null);return true};return c;}
async function waitForState(manager:DelegationManager,id:string,state:string){
 for(let attempt=0;attempt<200;attempt++){
  const record=(await manager.list()).find(item=>item.id===id);
  if(record?.state===state)return record;
  await new Promise(resolve=>setTimeout(resolve,10));
 }
 throw new Error(`Delegation did not reach ${state}`);
}
test('preview persists digests only, rejects arbitrary execution fields and fails closed without verified containment',async()=>{
 const f=await fixture();try{const p=await f.manager.preview(f.input);assert.equal(f.manager.configuration().enabled,false);const raw=await readFile(join(f.dataDir,'delegations.json'),'utf8');assert.ok(!raw.includes('PRIVATE'));await assert.rejects(f.manager.preview({...f.input,command:'sh'}));await assert.rejects(f.manager.confirm(p.id,{confirmed:true,confirmationToken:'wrong'}));await assert.rejects(f.manager.confirm(p.id,{confirmed:true,confirmationToken:p.confirmationToken}));assert.equal((await f.manager.list())[0].state,'permission_denied');}finally{await rm(f.dir,{recursive:true,force:true})}
});
test('fixed adapter is idempotent, streams only safe metadata and distinguishes exit from turn success',async()=>{
 let launches=0;const c=child();const f=await fixture((_cmd:any,args:any,opts:any)=>{launches++;assert.ok(!args.includes('--sandbox'));assert.ok(!args.includes('--ignore-rules'));assert.ok(args.includes('permissions.aecc.network.enabled=false'));assert.equal(opts.env.GITHUB_TOKEN,undefined);return c;});
 try{const p=await f.manager.preview(f.input);const confirmation={confirmed:true,confirmationToken:p.confirmationToken};await Promise.all([f.manager.confirm(p.id,confirmation),f.manager.confirm(p.id,confirmation)]);assert.equal(launches,1);
 c.stdout.write(JSON.stringify({type:'thread.started',thread_id:'test-session'})+'\n');c.stdout.write(JSON.stringify({type:'turn.started'})+'\n');c.stdout.write(JSON.stringify({type:'item.completed',item:{text:'PRIVATE_REPLY'}})+'\n');c.stdout.write(JSON.stringify({type:'turn.completed',usage:{input_tokens:10,output_tokens:1}})+'\n');c.emit('close',0);const r=await waitForState(f.manager,p.id,'completed');assert.equal(r.sessionId,'test-session');assert.ok(!(await readFile(f.manager.snapshotPath(r.id),'utf8')).includes('PRIVATE'));assert.ok(!(await readFile(join(f.dataDir,'delegations.json'),'utf8')).includes('PRIVATE'));}finally{await rm(f.dir,{recursive:true,force:true})}
});
test('repository changes invalidate authorization and restart never relaunches uncertain runs',async()=>{
 let launches=0;const f=await fixture(()=>{launches++;return child()});try{const p=await f.manager.preview(f.input);await exec('/usr/bin/git',['-C',f.root,'remote','set-url','origin','git@github.com:other/repo.git']);await assert.rejects(f.manager.confirm(p.id,{confirmed:true,confirmationToken:p.confirmationToken}));assert.equal(launches,0);await exec('/usr/bin/git',['-C',f.root,'remote','set-url','origin','git@github.com:zwdjoin/aecc.git']);await f.manager.confirm(p.id,{confirmed:true,confirmationToken:p.confirmationToken});const restarted=new DelegationManager(f.options);assert.equal((await restarted.list())[0].state,'unknown_after_restart');await assert.rejects(restarted.confirm(p.id,{confirmed:true,confirmationToken:p.confirmationToken}));assert.equal(launches,1);}finally{await rm(f.dir,{recursive:true,force:true})}
});

test('persisted record field injection is projected away and oversize state fails closed',async()=>{
 const f=await fixture();try{await f.manager.preview(f.input);const path=join(f.dataDir,'delegations.json');const data=JSON.parse(await readFile(path,'utf8'));data.runs[0].rawPrompt='LEAK';data.runs[0].diagnostic='LEAK';await writeFile(path,JSON.stringify(data));const next=new DelegationManager(f.options);assert.ok(!JSON.stringify(await next.list()).includes('LEAK'));await writeFile(path,'x'.repeat(4*1024*1024+1));await assert.rejects(new DelegationManager(f.options).list());}finally{await rm(f.dir,{recursive:true,force:true})}
});
test('timeout force-kills an ignoring child and records timeout independently of exit code',async()=>{
 const c=child();const signals:string[]=[];c.kill=(signal:string)=>{signals.push(signal);if(signal==='SIGKILL')c.emit('close',null);return true};const f=await fixture(()=>c);const manager=new DelegationManager({...f.options,timeoutMs:10});try{const p=await manager.preview(f.input);await manager.confirm(p.id,{confirmed:true,confirmationToken:p.confirmationToken});await new Promise(r=>setTimeout(r,2300));assert.deepEqual(signals,['SIGTERM','SIGKILL']);assert.equal((await manager.list())[0].state,'timed_out');}finally{await rm(f.dir,{recursive:true,force:true})}
});

test('loopback API requires its own preview confirmation and rejects arbitrary execution fields',async()=>{
 const {createApp}=await import('./app.js');const f=await fixture(()=>child());const previous=process.env.AECC_DATA_DIR;process.env.AECC_DATA_DIR=f.dataDir;const app=createApp({authorizationIdentity:allowTestAuthorization(),registry:f.options.registry,delegation:f.manager,allowedOrigins:['https://allowed-monitor.invalid']});const server=app.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${(server.address() as any).port}`;
 try{const post=(path:string,body:any,headers:any={})=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});assert.equal((await post('/api/delegations/preview',{...f.input,env:{HOME:'/tmp'}})).status,400);assert.equal((await post('/api/delegations/preview',f.input,{origin:'https://allowed-monitor.invalid'})).status,403);const response=await post('/api/delegations/preview',f.input);assert.equal(response.status,201);const p:any=await response.json();assert.equal((await post(`/api/delegations/${p.id}/confirm`,{confirmed:true,confirmationToken:'wrong'})).status,400);const scoped:any=await (await fetch(base+'/api/delegations?project_id=maef')).json();assert.equal(scoped.runs.length,0);assert.equal((await post('/api/delegations/arbitrary/shell',{command:'echo'})).status,404);}finally{await new Promise<void>(r=>server.close(()=>r()));if(previous===undefined)delete process.env.AECC_DATA_DIR;else process.env.AECC_DATA_DIR=previous;await rm(f.dir,{recursive:true,force:true})}
});

test('leader exit after TERM does not cancel owned group cleanup',async()=>{
 const c=child();const signals:string[]=[];c.kill=(signal:string)=>{signals.push(signal);if(signal==='SIGTERM')c.emit('close',null);return true};const f=await fixture(()=>c);const manager=new DelegationManager({...f.options,timeoutMs:10});try{const p=await manager.preview(f.input);await manager.confirm(p.id,{confirmed:true,confirmationToken:p.confirmationToken});await new Promise(r=>setTimeout(r,2250));assert.deepEqual(signals,['SIGTERM','SIGKILL']);}finally{await rm(f.dir,{recursive:true,force:true})}
});
test('record leaf values reject nested body objects',async()=>{
 const f=await fixture();try{await f.manager.preview(f.input);const path=join(f.dataDir,'delegations.json');const v=JSON.parse(await readFile(path,'utf8'));v.runs[0].targetId={prompt:'PRIVATE'};await writeFile(path,JSON.stringify(v));await assert.rejects(new DelegationManager(f.options).list());}finally{await rm(f.dir,{recursive:true,force:true})}
});

test('unsupported version, fake MAEF target and workspace escape cannot be confirmed',async()=>{
 const f=await fixture(()=>child());try{await assert.rejects(f.manager.preview({...f.input,target:{type:'maef',taskId:'TASK-FAKE'}}));await writeFile(f.bin,'#!/bin/sh\nprintf "codex-cli 0.177.4\\n"\n');await assert.rejects(f.manager.preview(f.input));const bad=new DelegationManager({...f.options,workspaces:{aecc:{root:join(f.root,'..'),repository:'zwdjoin/aecc'}}});await assert.rejects(bad.preview(f.input));}finally{await rm(f.dir,{recursive:true,force:true})}
});
test('delegation binding accepts a real linked worktree and pins its repository identity',async()=>{
 const f=await fixture(()=>child());const linked=join(f.dir,'linked');try{
  await exec('/usr/bin/git',['-C',f.root,'config','user.email','test@example.invalid']);await exec('/usr/bin/git',['-C',f.root,'config','user.name','Test']);
  await writeFile(join(f.root,'tracked.txt'),'tracked\n');await exec('/usr/bin/git',['-C',f.root,'add','tracked.txt']);await exec('/usr/bin/git',['-C',f.root,'commit','-m','initial']);
  await exec('/usr/bin/git',['-C',f.root,'branch','feature/linked']);await exec('/usr/bin/git',['-C',f.root,'worktree','add',linked,'feature/linked']);
  const manager=new DelegationManager({...f.options,workspaces:{aecc:{root:linked,repository:'zwdjoin/aecc'}}});
  const preview=await manager.preview({...f.input});assert.equal(preview.preview.workspace,linked);assert.equal(preview.state,'preview');
  await exec('/usr/bin/git',['-C',linked,'switch','-c','feature/changed']);
  await assert.rejects(manager.confirm(preview.id,{confirmed:true,confirmationToken:preview.confirmationToken}),/执行身份已变化/);
 }finally{await rm(f.dir,{recursive:true,force:true})}
});
test('zero process exit without native completed event is failed',async()=>{
 const c=child();const f=await fixture(()=>c);try{const p=await f.manager.preview(f.input);await f.manager.confirm(p.id,{confirmed:true,confirmationToken:p.confirmationToken});c.emit('close',0);await new Promise(r=>setTimeout(r,100));assert.equal((await f.manager.list())[0].state,'failed');}finally{await rm(f.dir,{recursive:true,force:true})}
});
