// Explicit operator-run integration driver. These controls are never part of the AECC HTTP API.
import { spawn } from 'node:child_process';
import { mkdtemp,mkdir,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { CodexAdapter } from '../server/codex-adapter.js';
import { AgentRegistry } from '../server/agent-registry.js';
import { Registry } from '../server/registry.js';
import { createApp } from '../server/app.js';
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const root=await mkdtemp(join(tmpdir(),'aecc-codex-e2e-'));await mkdir(join(root,'home'));await mkdir(join(root,'work'));await mkdir(join(root,'data'));
const reservation=createServer().listen(0,'127.0.0.1');await once(reservation,'listening');const port=(reservation.address() as any).port;await new Promise<void>(r=>reservation.close(()=>r()));
const env={...process.env,CODEX_HOME:join(root,'home')};for(const key of Object.keys(env))if((key.startsWith('OPENAI_')||key.startsWith('CODEX_'))&&key!=='CODEX_HOME')delete (env as any)[key];
const child=spawn(process.env.AECC_CODEX_BIN??'/opt/homebrew/bin/codex',['app-server','--listen',`ws://127.0.0.1:${port}`],{cwd:join(root,'work'),env,stdio:['ignore','ignore','ignore']});
let ws:WebSocket|undefined;let adapter:CodexAdapter|undefined;let server:ReturnType<ReturnType<typeof createApp>['listen']>|undefined;let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
try{
 for(let i=0;i<40;i++){try{const candidate=new WebSocket(`ws://127.0.0.1:${port}`);await new Promise<void>((resolve,reject)=>{candidate.addEventListener('open',()=>resolve(),{once:true});candidate.addEventListener('error',()=>reject(Error('not ready')),{once:true})});ws=candidate;break}catch{await delay(250)}}
 assert.ok(ws,'App Server readiness');const pending=new Map<number,(m:any)=>void>();let seq=0;
 ws.addEventListener('message',e=>{const m=JSON.parse(String(e.data));if(m.id&&pending.has(m.id)){pending.get(m.id)!(m);pending.delete(m.id)}});
 async function rpc(method:string,params:any){const id=++seq;const result=new Promise<any>((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error(`timeout: ${method}`))},20000);pending.set(id,m=>{clearTimeout(timer);if(m.error)reject(Error(`RPC ${method} code=${m.error.code}`));else resolve(m.result)})});ws!.send(JSON.stringify({id,method,params}));return result;}
 await rpc('initialize',{clientInfo:{name:'aecc_local_smoke',version:'0.4.0'}});ws.send(JSON.stringify({method:'initialized'}));
 const started=await rpc('thread/start',{});const id=started.thread.id;assert.equal(id,started.thread.sessionId);
 process.env.AECC_DATA_DIR=join(root,'data');const projects=new Registry(join(root,'data','projects.json'));const agent=await new AgentRegistry(join(root,'data','agents.json')).save({name:'Local real Codex',platform:'codex',sessionReference:id,capabilities:['monitor'],bindings:[{projectId:'aecc',maefTaskIds:['TASK-AGENT-RUN-MONITORING']}]},await projects.list());
 adapter=new CodexAdapter({url:`ws://127.0.0.1:${port}`,sessionIds:[id],pollMs:500});
 server=createApp({registry:projects,codex:adapter}).listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${(server.address() as any).port}`;
 async function waitFor(check:(r:any)=>boolean){let last;for(let i=0;i<40;i++){const body:any=await (await fetch(`${base}/api/agents`)).json();const r=body.agents.find((a:any)=>a.id===agent.id)?.runtime;last=r;if(r&&check(r))return r;await delay(250)}throw Error('Runtime observation timeout '+JSON.stringify(last));}
 await waitFor(r=>r.status==='idle');
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});const page=await browser.newPage();await page.goto(`${base}/agents`);await page.getByText('原生会话状态：idle',{exact:false}).waitFor();
 const turn=await rpc('turn/start',{threadId:id,input:[{type:'text',text:'Reply only AECC_OK. Do not use tools, access files or delegate.'}],approvalPolicy:'never',sandboxPolicy:{type:'readOnly'}});
 const active=await waitFor(r=>r.status==='active');await page.getByRole('button',{name:'刷新',exact:true}).click();await page.getByText('原生会话状态：active',{exact:false}).waitFor();
 await rpc('turn/interrupt',{threadId:id,turnId:turn.turn.id});const ended=await waitFor(r=>r.status==='idle'&&r.turnStatus==='interrupted');await page.getByRole('button',{name:'刷新',exact:true}).click();await page.getByText('中断（interrupted）',{exact:false}).waitFor();assert.ok(ended.sourceAt);assert.ok(ended.observedAt);assert.equal(ended.tokenUsage,null);
 const controls=await fetch(`${base}/api/agents/${agent.id}/turn/interrupt`,{method:'POST',headers:{'content-type':'application/json'},body:'{}'});assert.equal(controls.status,404);
 const screenshot=process.env.AECC_SMOKE_SCREENSHOT;if(screenshot)await page.screenshot({path:screenshot,fullPage:true});
 console.log(JSON.stringify({dataKind:'real',cliVersion:ended.protocolVersion,sessionIdMatches:true,statuses:['idle',active.nativeStatus,ended.nativeStatus],turnStatus:ended.turnStatus,sourceAt:ended.sourceAt,observedAt:ended.observedAt,tokenUsage:ended.tokenUsage,modelCompletion:'not_verified',pageVerified:true,controlRouteStatus:controls.status}));
}finally{
 await browser?.close();adapter?.stop();ws?.close();if(server)await new Promise<void>(r=>server!.close(()=>r()));child.kill('SIGTERM');await Promise.race([once(child,'exit'),delay(3000)]);if(child.exitCode===null)child.kill('SIGKILL');await rm(root,{recursive:true,force:true});
}
