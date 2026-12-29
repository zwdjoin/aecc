import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { createApp } from './app.js';
import { allowTestAuthorization } from './test-authorization.js';
import { AgentRegistry } from './agent-registry.js';
import { Registry } from './registry.js';
import { CodexCliAdapter } from './codex-cli.js';
import { initialRuntime, type CodexAdapter } from './codex-adapter.js';
test('resource HTTP integration only reads Codex sources and keeps history readable after collection failure',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-resource-api-'));const priorData=process.env.AECC_DATA_DIR,priorIds=process.env.AECC_CODEX_SESSION_IDS,priorCliFiles=process.env.AECC_CODEX_CLI_FILES,priorCodexUrl=process.env.AECC_CODEX_URL;process.env.AECC_DATA_DIR=dir;process.env.AECC_CODEX_SESSION_IDS='authorized';delete process.env.AECC_CODEX_URL;
 const registry=new Registry(join(dir,'projects.json'));const agents=new AgentRegistry(join(dir,'agents.json'));const input={name:'other',platform:'other',sessionReference:'authorized',capabilities:[],bindings:[{projectId:'aecc',maefTaskIds:['TASK']} ]};await agents.save(input,await registry.list());await agents.save({...input,name:'Codex',platform:'codex'},await registry.list());
 const path=join(dir,'snapshot.json');const now=new Date().toISOString();await writeFile(path,JSON.stringify({schemaVersion:1,source:'codex-cli-json',dataKind:'real',sessionId:'authorized',cliVersion:'0.166.0',event:'turn.completed',observedAt:now,startedAt:now,endedAt:now,usage:{input_tokens:10,output_tokens:2,cached_input_tokens:0}}));
 process.env.AECC_CODEX_CLI_FILES=JSON.stringify({authorized:path});const app=createApp({authorizationIdentity:allowTestAuthorization(),registry,codexCli:new CodexCliAdapter({authorized:path},['authorized'])});const server=app.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${(server.address() as any).port}`;
 try{const read=async()=>{const r=await fetch(base+'/api/resources?project_id=aecc');assert.equal(r.status,200);return r.json() as Promise<any>};const first=await read();assert.equal(first.summary.totalTokens,12);assert.equal(first.sessions[0].agentIds.length,1);assert.equal((await read()).history.length,first.history.length);
 app.locals.collectResources=async()=>{app.locals.resourceCollectionDiagnostic='history_limit_reached';throw Error('not exposed')};const fallback=await read();assert.equal(fallback.summary.totalTokens,12);assert.equal(fallback.summary.coverage,'partial');assert.ok(fallback.diagnostics.includes('history_limit_reached'));
 assert.equal((await fetch(base+'/api/resources?project_id=missing')).status,404);assert.equal((await fetch(base+'/api/resources?project_id=aecc&from=invalid')).status,400);assert.equal((await fetch(base+'/api/resources?project_id=aecc',{method:'POST'})).status,404);
 const agentsResponse=await fetch(base+'/api/agents');assert.equal(agentsResponse.status,200);const platforms=(await agentsResponse.json() as any).platforms;const codex=platforms.find((platform:any)=>platform.id==='codex');const cli=codex.capabilitySnapshots.find((snapshot:any)=>snapshot.transport==='codex-cli-json'&&snapshot.protocolVersion==='0.166.0');assert.equal(cli.capabilities.start.state,'supported');assert.equal(cli.capabilities.tokenUsage.state,'supported');assert.equal(cli.capabilities.resume.state,'unsupported');assert.equal(cli.capabilities.result.state,'unknown');const appServer=codex.capabilitySnapshots.find((snapshot:any)=>snapshot.transport==='codex-app-server');assert.ok(Object.values(appServer.capabilities).every((capability:any)=>capability.state==='not_configured'));
 }finally{await new Promise<void>(r=>server.close(()=>r()));if(priorData===undefined)delete process.env.AECC_DATA_DIR;else process.env.AECC_DATA_DIR=priorData;if(priorIds===undefined)delete process.env.AECC_CODEX_SESSION_IDS;else process.env.AECC_CODEX_SESSION_IDS=priorIds;if(priorCliFiles===undefined)delete process.env.AECC_CODEX_CLI_FILES;else process.env.AECC_CODEX_CLI_FILES=priorCliFiles;if(priorCodexUrl===undefined)delete process.env.AECC_CODEX_URL;else process.env.AECC_CODEX_URL=priorCodexUrl;await rm(dir,{recursive:true,force:true})}
});

test('agents API exposes 0.172 alpha metadata probe without claiming turn support',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-provider-capability-api-'));
 const priorData=process.env.AECC_DATA_DIR,priorIds=process.env.AECC_CODEX_SESSION_IDS,priorCliFiles=process.env.AECC_CODEX_CLI_FILES,priorCodexUrl=process.env.AECC_CODEX_URL;
 process.env.AECC_DATA_DIR=dir;process.env.AECC_CODEX_SESSION_IDS='alpha-session';process.env.AECC_CODEX_CLI_FILES='{}';process.env.AECC_CODEX_URL='ws://configured-for-test.invalid';
 const registry=new Registry(join(dir,'projects.json'));const agents=new AgentRegistry(join(dir,'agents.json'));
 await agents.save({name:'Codex alpha',platform:'codex',sessionReference:'alpha-session',capabilities:[],bindings:[{projectId:'aecc',maefTaskIds:[]}]},await registry.list());
 const codex={sync:()=>undefined,runtime:()=>({...initialRuntime(),source:'codex-app-server',protocolVersion:'0.172.0-alpha.2',compatibility:'unverified_version'})} as unknown as CodexAdapter;
 const app=createApp({authorizationIdentity:allowTestAuthorization(),registry,codex,codexCli:new CodexCliAdapter({},['alpha-session'])});const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const response=await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/agents`);assert.equal(response.status,200);
  const platforms=(await response.json() as any).platforms;const codexPlatform=platforms.find((platform:any)=>platform.id==='codex');
  const snapshot=codexPlatform.capabilitySnapshots.find((item:any)=>item.transport==='codex-app-server'&&item.protocolVersion==='0.172.0-alpha.2');
  assert.ok(snapshot);assert.equal(snapshot.capabilities.probe.state,'supported');
  for(const operation of ['start','attach','events','cancel','result','reconcile','resume','tokenUsage'])assert.equal(snapshot.capabilities[operation].state,'unknown',operation);
 }finally{
  await new Promise<void>(r=>server.close(()=>r()));
  if(priorData===undefined)delete process.env.AECC_DATA_DIR;else process.env.AECC_DATA_DIR=priorData;
  if(priorIds===undefined)delete process.env.AECC_CODEX_SESSION_IDS;else process.env.AECC_CODEX_SESSION_IDS=priorIds;
  if(priorCliFiles===undefined)delete process.env.AECC_CODEX_CLI_FILES;else process.env.AECC_CODEX_CLI_FILES=priorCliFiles;
  if(priorCodexUrl===undefined)delete process.env.AECC_CODEX_URL;else process.env.AECC_CODEX_URL=priorCodexUrl;
  await rm(dir,{recursive:true,force:true});
 }
});
