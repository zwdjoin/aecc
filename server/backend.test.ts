import test from 'node:test';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Registry, WorkspaceBindings, defaults } from './registry.js';
import { GitHub } from './github.js';
import { createApp } from './app.js';
import { allowTestAuthorization } from './test-authorization.js';
const json=(body:any,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(body),{status,headers});
test('registry persistence, validation, concurrent duplicate isolation',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-'));try{const registry=new Registry(join(dir,'projects.json'));assert.equal((await registry.list()).length,4);
 const outcomes=await Promise.allSettled([registry.save({name:'New',repository:'org/repo'}),registry.save({name:'Duplicate',repository:'ORG/REPO'})]);assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal((await registry.list()).length,5);
 await assert.rejects(registry.save({name:'Bad',repository:'../../etc'}));await assert.rejects(registry.save({name:'x',repository:'a/b'},'missing'));
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('Agent registry exposes honest unavailable telemetry and isolates explicitly bound projects',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-agent-api-'));const previous=process.env.AECC_DATA_DIR;process.env.AECC_DATA_DIR=dir;
 const server=createApp({authorizationIdentity:allowTestAuthorization(),registry:new Registry(join(dir,'projects.json'))}).listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const root=`http://127.0.0.1:${(server.address() as any).port}`;
 try{
  const created=await fetch(root+'/api/agents',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Codex read only',platform:'codex',capabilities:['review'],bindings:[{projectId:'aecc',maefTaskIds:['TASK-PROJECT-TASK-VIEW']}]})});assert.equal(created.status,201);
  const global=await (await fetch(root+'/api/agents')).json() as any;assert.equal(global.agents.length,1);assert.equal(global.agents[0].runtime.status,'unavailable');assert.equal(global.agents[0].runtime.observedAt,null);assert.equal(global.agents[0].bindings[0].maefTaskIds[0],'TASK-PROJECT-TASK-VIEW');assert.equal(global.agents[0].runtime.sourceStatus,'not_connected');assert.ok(!JSON.stringify(global).includes('content_text'));
  const edited=await fetch(root+`/api/agents/${global.agents[0].id}`,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({...global.agents[0],name:'Updated Codex'})});assert.equal(edited.status,200);assert.equal((await edited.json() as any).id,global.agents[0].id);
  const scoped=await (await fetch(root+'/api/agents?project_id=imu-analyzer')).json() as any;assert.equal(scoped.agents.length,0);const bad=await fetch(root+'/api/agents?project_id=missing');assert.equal(bad.status,404);
  await assert.rejects(fetch(root+'/api/agents',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'bad',platform:'codex',capabilities:[],bindings:[{projectId:'missing',maefTaskIds:[]}]})}).then(async response=>{if(!response.ok)throw new Error(String(response.status));}));
 }finally{server.close();if(previous===undefined)delete process.env.AECC_DATA_DIR;else process.env.AECC_DATA_DIR=previous;await rm(dir,{recursive:true,force:true});}
});
test('GitHub paginates, excludes PR issues, uses only GET and isolates repositories',async()=>{
 const calls:string[]=[];const api=new GitHub((async(url:any,init:any)=>{calls.push(String(url));assert.equal(init.method,undefined);assert.equal(new URL(url).hostname,'api.github.com');assert.equal(init.headers.Authorization,'Bearer secret');if(String(url).includes('/issues?'))return String(url).includes('page=2')?json([{id:2,repository:String(url)}]):json([{id:1},{id:3,pull_request:{}}],200,{link:'<https://api.github.com/repos/x/y/issues?page=2>; rel="next"'});return json(String(url).includes('actions/runs')?{workflow_runs:[]}:[]);}) as typeof fetch,'secret');
 const a=await api.snapshot(defaults[0]);const b=await api.snapshot(defaults[1]);assert.equal(a.issues.length,2);assert.equal(b.projectId,'imu-analyzer');assert.match(b.issues[1].repository,/imu-analyzer/);assert.equal(a.errors.length,0);await api.snapshot(defaults[0]);assert.equal(calls.length,10);assert.ok(!JSON.stringify(a).includes('secret'));
});
test('GitHub distinguishes failures, retains cached data explicitly stale',async()=>{
 let failed=false;const api=new GitHub((async(url:any)=>failed?json({message:'credential secret'},403,{'x-ratelimit-remaining':'0'}):json(String(url).includes('actions/runs')?{workflow_runs:[]}:[{id:1}])) as typeof fetch);
 const good=await api.snapshot(defaults[0]);failed=true;const bad=await api.snapshot(defaults[0],true);assert.equal(bad.stale,true);assert.equal(bad.fetchedAt,good.fetchedAt);assert.equal(bad.errors.length,4);assert.equal(bad.errors[0].kind,'rate_limit');assert.equal(bad.issues.length,1);assert.ok(!JSON.stringify(bad).includes('credential'));
});
test('GitHub classifies permission, invalid payload, network, pagination truncation',async()=>{
 for(const [fetcher,kind] of [[async()=>json({},404),'permission'],[async()=>json({}),'invalid'],[async()=>{throw Error('secret')},'network'],[async(url:any)=>json(String(url).includes('actions/runs')?{workflow_runs:[]}:[],200,{link:'<x>; rel="next"'}),'truncated']] as const){const snap=await new GitHub(fetcher as typeof fetch,undefined,10,1).snapshot(defaults[0]);assert.equal(snap.errors[0].kind,kind);assert.equal(snap.stale,true);}
});
test('API isolates unknown ids and rejects cross origin config writes',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-'));const app=createApp({authorizationIdentity:allowTestAuthorization(),registry:new Registry(join(dir,'projects.json')),github:new GitHub((async()=>json([])) as typeof fetch)});const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));const address=server.address() as any;const root=`http://127.0.0.1:${address.port}`;
 try{assert.equal((await fetch(root+'/api/projects/missing/snapshot')).status,404);assert.equal((await fetch(root+'/api/projects',{method:'POST',headers:{origin:'https://evil.test','content-type':'application/json'},body:'{}'})).status,403);assert.equal((await (await fetch(root+'/api/projects')).json()).length,4);assert.equal((await fetch(root+'/api/projects',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Demo',repository:'org/demo'})})).status,501);}finally{server.close();await rm(dir,{recursive:true,force:true});}
});
test('body consumption timeout and first failed read never claims successful fetch',async()=>{
 const fetcher=(async(_url:any,init:any)=>({ok:true,headers:new Headers(),json:()=>new Promise((_resolve,reject)=>init.signal.addEventListener('abort',()=>reject(Error('body aborted'))))})) as typeof fetch;
 const snapshot=await new GitHub(fetcher,undefined,10,1,10).snapshot(defaults[0]);assert.equal(snapshot.errors[0].kind,'timeout');assert.equal(snapshot.fetchedAt,null);assert.ok(snapshot.attemptedAt);assert.equal(snapshot.resourceUpdatedAt.issues,null);
});
test('partial refresh preserves only failed resources and tracks source timestamps',async()=>{
 let phase=0;const fetcher=(async(url:any)=>{if(phase && String(url).includes('/issues?'))return json({},404);return json(String(url).includes('/actions/runs')?{workflow_runs:[{id:phase}]}:[{id:phase}]);}) as typeof fetch;
 const github=new GitHub(fetcher);const old=await github.snapshot(defaults[0]);phase=1;const updated=await github.snapshot(defaults[0],true);assert.equal(updated.issues[0].id,0);assert.equal(updated.pulls[0].id,1);assert.equal(updated.resourceUpdatedAt.issues,old.resourceUpdatedAt.issues);assert.equal(updated.errors.length,1);assert.equal(updated.errors[0].resource,'issues');assert.equal(updated.stale,true);
});
test('fake authenticated reads redact exact token in successful payloads and never expose upstream failures',async()=>{
 const token=`aecc-test-canary-${randomBytes(24).toString('hex')}`;let denied=false;const seen:string[]=[];
 const github=new GitHub((async(url:any,init:any)=>{seen.push(init.headers.Authorization);assert.equal(new URL(url).hostname,'api.github.com');assert.equal(init.redirect,'error');if(denied)return json({message:`upstream malicious echo ${token}`,debug:{token}},401);const items=[{id:1,title:`safe prefix ${token}`,nested:{[token]:`Bearer ${token}`}}];return json(String(url).includes('/actions/runs')?{workflow_runs:items}:items);}) as typeof fetch,token);
 const success=await github.snapshot(defaults[0]);assert.equal(seen.length,4);assert.ok(seen.every(value=>value===`Bearer ${token}`));assert.equal(success.errors.length,0);assert.ok(JSON.stringify(success).includes('[REDACTED]'));assert.ok(!JSON.stringify(success).includes(token));
 denied=true;const failure=await github.snapshot(defaults[0],true);assert.equal(failure.errors.length,4);assert.ok(failure.errors.every(error=>error.kind==='permission'));assert.ok(!JSON.stringify(failure).includes(token));assert.ok(!JSON.stringify(failure).includes('malicious echo'));
});
test('config edits cannot reuse or race old repository cache, and concurrent consumers cannot mutate each other',async()=>{
 let release:()=>void=()=>{};const gate=new Promise<void>(resolve=>{release=resolve});const calls:string[]=[];
 const github=new GitHub((async(url:any)=>{calls.push(String(url));if(String(url).includes('/maef/'))await gate;const items=[{repository:new URL(url).pathname.split('/')[3]}];return json(String(url).includes('/actions/runs')?{workflow_runs:items}:items);}) as typeof fetch);
 const before=github.snapshot(defaults[0]);const duplicate=github.snapshot(defaults[0]);const edited={...defaults[0],repository:'zwdjoin/uim'};const after=await github.snapshot(edited);assert.equal(after.repository,'zwdjoin/uim');assert.equal(after.issues[0].repository,'uim');release();const [old,oldDuplicate]=await Promise.all([before,duplicate]);old.issues[0].repository='mutated';assert.equal(oldDuplicate.issues[0].repository,'maef');assert.equal((await github.snapshot(edited)).issues[0].repository,'uim');assert.equal(calls.length,8);
 const mappingEdit={...edited,statusLabels:{blocked:'已阻塞'}};await github.snapshot(mappingEdit);assert.equal(calls.length,12);
});
test('pagination request budget, bounded cache eviction and failure cooldown are explicit',async()=>{
 let calls=0;const fetcher=(async(url:any)=>{calls++;return json(String(url).includes('actions/runs')?{workflow_runs:[]}:[]);}) as typeof fetch;const github=new GitHub(fetcher,undefined,60_000,2,1000,2);
 await github.snapshot(defaults[0]);await github.snapshot(defaults[0]);assert.equal(calls,4);await github.snapshot(defaults[1]);await github.snapshot(defaults[2]);assert.equal(calls,12);await github.snapshot(defaults[0]);assert.equal(calls,16); // oldest entry evicted at size 2
 let failedCalls=0;const failed=new GitHub((async()=>{failedCalls++;return json({},429,{'retry-after':'60'});}) as typeof fetch);const first=await failed.snapshot(defaults[0]);const retry=await failed.snapshot(defaults[0],true);assert.equal(failedCalls,4);assert.equal(retry.attemptedAt,first.attemptedAt);assert.ok(Date.parse(retry.retryAt!)>=Date.now()+59_000);assert.equal(retry.stale,true);
 let pageCalls=0;const paginated=new GitHub((async(url:any)=>{pageCalls++;return json(String(url).includes('actions/runs')?{workflow_runs:[]}:[],200,{link:'<https://malicious.invalid>; rel="next"'});}) as typeof fetch,undefined,60_000,2);const limited=await paginated.snapshot(defaults[0]);assert.equal(pageCalls,8);assert.equal(limited.errors.length,4);assert.ok(limited.errors.every(error=>error.kind==='truncated'));
});
test('API rejects DNS rebinding Host without Origin and accepts only explicitly configured external host',async()=>{
 const {request}=await import('node:http');
 async function call(port:number,host:string,origin?:string):Promise<number>{return new Promise((resolve,reject)=>{const req=request({host:'127.0.0.1',port,path:'/api/projects',headers:{host,...(origin?{origin}:{})}},res=>{res.resume();resolve(res.statusCode!);});req.on('error',reject);req.end();});}
 const dir=await mkdtemp(join(tmpdir(),'aecc-'));const registry=new Registry(join(dir,'registry.json'));const server=createApp({authorizationIdentity:allowTestAuthorization(),registry}).listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const port=(server.address() as any).port;
 try{assert.equal(await call(port,'attacker.example'),403);assert.equal(await call(port,'attacker.example','http://attacker.example'),403);assert.equal(await call(port,'localhost:'+port),200);assert.equal(await call(port,'127.0.0.1:'+port),200);assert.equal(await call(port,'localhost.evil.example'),403);}finally{server.close();}
 const external=createApp({authorizationIdentity:allowTestAuthorization(),registry,allowedHosts:['preview.example'],allowedOrigins:['https://preview.example']}).listen(0,'127.0.0.1');await new Promise<void>(resolve=>external.once('listening',resolve));const externalPort=(external.address() as any).port;
 try{assert.equal(await call(externalPort,'preview.example','http://preview.example'),200);assert.equal(await call(externalPort,'preview.example','https://preview.example'),200);assert.equal(await call(externalPort,'localhost'),403);assert.equal(await call(externalPort,'preview.example','https://attacker.example'),403);}finally{external.close();await rm(dir,{recursive:true,force:true});}
});
test('HTTP snapshots keep fake server credential out of responses for successful reads and permission errors',async()=>{
 const token=`aecc-test-canary-${randomBytes(24).toString('hex')}`;let permissionDenied=false;const authorization:string[]=[];
 const github=new GitHub((async(url:any,init:any)=>{authorization.push(init.headers.Authorization);if(permissionDenied)return json({message:`denied ${token}`,headers:{authorization:`Bearer ${token}`}},403);const records=[{id:1,title:token,body:`echo ${token}`}];return json(String(url).includes('/actions/runs')?{workflow_runs:records}:records);}) as typeof fetch,token);
 const dir=await mkdtemp(join(tmpdir(),'aecc-'));const server=createApp({authorizationIdentity:allowTestAuthorization(),registry:new Registry(join(dir,'registry.json')),github}).listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const root=`http://127.0.0.1:${(server.address() as any).port}`;
 try{const first=await fetch(root+'/api/projects/maef/snapshot');assert.equal(first.status,200);const raw=await first.text();assert.ok(!raw.includes(token));assert.ok(raw.includes('[REDACTED]'));assert.equal(authorization.length,4);assert.ok(authorization.every(value=>value===`Bearer ${token}`));permissionDenied=true;const second=await fetch(root+'/api/projects/uim/snapshot');assert.equal(second.status,200);const denied=await second.text();assert.ok(!denied.includes(token));const snapshot=JSON.parse(denied);assert.equal(snapshot.fetchedAt,null);assert.equal(snapshot.errors.length,4);assert.ok(snapshot.errors.every((error:any)=>error.kind==='permission'));}finally{server.close();await rm(dir,{recursive:true,force:true});}
});

test('workspace status API is read-only and uses the server-bound workspace identity only',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-workspace-status-'));const repo=join(dir,'repo');await mkdir(repo);execFileSync('/usr/bin/git',['init','-b','main',repo]);execFileSync('/usr/bin/git',['-C',repo,'config','user.email','test@example.invalid']);execFileSync('/usr/bin/git',['-C',repo,'config','user.name','Test']);await writeFile(join(repo,'README.md'),'workspace');execFileSync('/usr/bin/git',['-C',repo,'add','README.md']);execFileSync('/usr/bin/git',['-C',repo,'remote','add','origin','https://github.com/zwdjoin/aecc.git']);execFileSync('/usr/bin/git',['-C',repo,'commit','-m','init']);
 const registry=new Registry(join(dir,'projects.json'));const bindings=new WorkspaceBindings(join(dir,'workspaces.json'));await bindings.bind('aecc','zwdjoin/aecc',repo,[dir]);const server=createApp({authorizationIdentity:allowTestAuthorization(),registry,bindings}).listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const root=`http://127.0.0.1:${(server.address() as any).port}`;
 try{const response=await fetch(root+'/api/projects/aecc/workspace-status');assert.equal(response.status,200);const result=await response.json() as any;assert.equal(result.status,'available');assert.equal(result.identity.worktreePath,repo);assert.equal(result.identity.branch,'main');assert.equal(result.identity.originRepository,'zwdjoin/aecc');assert.equal(result.identity.dirty,false);assert.equal((await fetch(root+'/api/projects/missing/workspace-status')).status,404);const repeated=await (await fetch(root+'/api/projects/aecc/workspace-status')).json() as any;assert.deepEqual(repeated.identity,result.identity);assert.equal(repeated.status,result.status);}finally{server.close();await rm(dir,{recursive:true,force:true});}
});
test('workspace status API reports missing and repository-mismatched bindings honestly',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-workspace-unbound-'));const bindings=new WorkspaceBindings(join(dir,'workspaces.json'));await bindings.bind('aecc','other/repo',dir,[dir]);const server=createApp({authorizationIdentity:allowTestAuthorization(),registry:new Registry(join(dir,'projects.json')),bindings}).listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const root=`http://127.0.0.1:${(server.address() as any).port}`;
 try{assert.equal((await (await fetch(root+'/api/projects/uim/workspace-status')).json() as any).status,'not_configured');assert.equal((await (await fetch(root+'/api/projects/aecc/workspace-status')).json() as any).status,'binding_mismatch');}finally{server.close();await rm(dir,{recursive:true,force:true});}
});

test('workspace status API reports a real Git origin mismatch instead of available',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-workspace-origin-'));const repo=join(dir,'repo');await mkdir(repo);execFileSync('/usr/bin/git',['init','-b','main',repo]);execFileSync('/usr/bin/git',['-C',repo,'remote','add','origin','git@github.com:someone/else.git']);
 const bindings=new WorkspaceBindings(join(dir,'workspaces.json'));await bindings.bind('aecc','zwdjoin/aecc',repo,[dir]);const server=createApp({authorizationIdentity:allowTestAuthorization(),registry:new Registry(join(dir,'projects.json')),bindings}).listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const root=`http://127.0.0.1:${(server.address() as any).port}`;
 try{const result=await (await fetch(root+'/api/projects/aecc/workspace-status')).json() as any;assert.equal(result.status,'repository_mismatch');assert.equal(result.identity,null);}finally{server.close();await rm(dir,{recursive:true,force:true});}
});
test('workspace status API recognizes an explicitly registered linked Worktree identity',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-workspace-linked-'));const main=join(dir,'main');const linked=join(dir,'linked');await mkdir(main);execFileSync('/usr/bin/git',['init','-b','main',main]);execFileSync('/usr/bin/git',['-C',main,'config','user.email','test@example.invalid']);execFileSync('/usr/bin/git',['-C',main,'config','user.name','Test']);await writeFile(join(main,'README.md'),'workspace');execFileSync('/usr/bin/git',['-C',main,'add','README.md']);execFileSync('/usr/bin/git',['-C',main,'commit','-m','init']);execFileSync('/usr/bin/git',['-C',main,'remote','add','origin','git@github.com:zwdjoin/aecc.git']);execFileSync('/usr/bin/git',['-C',main,'branch','feature/workspace']);execFileSync('/usr/bin/git',['-C',main,'worktree','add',linked,'feature/workspace']);
 const bindings=new WorkspaceBindings(join(dir,'workspaces.json'));await bindings.bind('aecc','zwdjoin/aecc',linked,[dir],join(main,'.git'));const server=createApp({authorizationIdentity:allowTestAuthorization(),registry:new Registry(join(dir,'projects.json')),bindings}).listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const root=`http://127.0.0.1:${(server.address() as any).port}`;
 try{const result=await (await fetch(root+'/api/projects/aecc/workspace-status')).json() as any;assert.equal(result.status,'available');assert.equal(result.identity.branch,'feature/workspace');assert.equal(result.identity.commonDirectory,join(main,'.git'));assert.equal(result.identity.originRepository,'zwdjoin/aecc');}finally{server.close();await rm(dir,{recursive:true,force:true});}
});
