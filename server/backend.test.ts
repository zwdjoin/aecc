import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Registry, defaults } from './registry.js';
import { GitHub } from './github.js';
import { createApp } from './app.js';
const json=(body:any,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(body),{status,headers});
test('registry persistence, validation, concurrent duplicate isolation',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-'));try{const registry=new Registry(join(dir,'projects.json'));assert.equal((await registry.list()).length,4);
 const outcomes=await Promise.allSettled([registry.save({name:'New',repository:'org/repo'}),registry.save({name:'Duplicate',repository:'ORG/REPO'})]);assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal((await registry.list()).length,5);
 await assert.rejects(registry.save({name:'Bad',repository:'../../etc'}));await assert.rejects(registry.save({name:'x',repository:'a/b'},'missing'));
 }finally{await rm(dir,{recursive:true,force:true});}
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
 const dir=await mkdtemp(join(tmpdir(),'aecc-'));const app=createApp({registry:new Registry(join(dir,'projects.json')),github:new GitHub((async()=>json([])) as typeof fetch)});const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));const address=server.address() as any;const root=`http://127.0.0.1:${address.port}`;
 try{assert.equal((await fetch(root+'/api/projects/missing/snapshot')).status,404);assert.equal((await fetch(root+'/api/projects',{method:'POST',headers:{origin:'https://evil.test','content-type':'application/json'},body:'{}'})).status,403);assert.equal((await (await fetch(root+'/api/projects')).json()).length,4);assert.equal((await fetch(root+'/api/projects',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Demo',repository:'org/demo'})})).status,201);}finally{server.close();await rm(dir,{recursive:true,force:true});}
});
test('body consumption timeout and first failed read never claims successful fetch',async()=>{
 const fetcher=(async(_url:any,init:any)=>({ok:true,headers:new Headers(),json:()=>new Promise((_resolve,reject)=>init.signal.addEventListener('abort',()=>reject(Error('body aborted'))))})) as typeof fetch;
 const snapshot=await new GitHub(fetcher,undefined,10,1,10).snapshot(defaults[0]);assert.equal(snapshot.errors[0].kind,'timeout');assert.equal(snapshot.fetchedAt,null);assert.ok(snapshot.attemptedAt);assert.equal(snapshot.resourceUpdatedAt.issues,null);
});
test('partial refresh preserves only failed resources and tracks source timestamps',async()=>{
 let phase=0;const fetcher=(async(url:any)=>{if(phase && String(url).includes('/issues?'))return json({},404);return json(String(url).includes('/actions/runs')?{workflow_runs:[{id:phase}]}:[{id:phase}]);}) as typeof fetch;
 const github=new GitHub(fetcher);const old=await github.snapshot(defaults[0]);phase=1;const updated=await github.snapshot(defaults[0],true);assert.equal(updated.issues[0].id,0);assert.equal(updated.pulls[0].id,1);assert.equal(updated.resourceUpdatedAt.issues,old.resourceUpdatedAt.issues);assert.equal(updated.errors.length,1);assert.equal(updated.errors[0].resource,'issues');assert.equal(updated.stale,true);
});
