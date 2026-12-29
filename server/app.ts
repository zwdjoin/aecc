import express from 'express';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Registry, InputError } from './registry.js';
import { GitHub } from './github.js';
import { WorkspaceBindings } from './registry.js';
import { MaefAdapter } from './maef/adapter.js';
import { AgentRegistry } from './agent-registry.js';
import { CodexCliAdapter } from './codex-cli.js';
import { DelegationManager } from './delegation.js';
import { verifyContainment } from './execution-policy.js';
import { ResourceStore } from './resources.js';
import { CodexAdapter } from './codex-adapter.js';
import { codexCapabilitySnapshot, type ProviderTransport } from './provider-capabilities.js';
import { createPlanningApi, type PlanningApiDependencies } from './planning-api.js';
import { inspectGitWorktree } from './git-worktree-identity.js';
export function createApp(options:{registry?:Registry;github?:GitHub;dist?:string;allowedHosts?:string[];allowedOrigins?:string[];bindings?:WorkspaceBindings;maef?:MaefAdapter;codex?:CodexAdapter;codexCli?:CodexCliAdapter;delegation?:DelegationManager;planningApi?:PlanningApiDependencies}={}){
 const app=express(); const dataDir=resolve(process.env.AECC_DATA_DIR??'.data');const registry=options.registry??new Registry(resolve(dataDir,'projects.json'));const agents=new AgentRegistry(resolve(dataDir,'agents.json'));const bindings=options.bindings??new WorkspaceBindings(resolve(dataDir,'workspaces.json'));const github=options.github??new GitHub();const maef=options.maef??new MaefAdapter();
 const codex=options.codex??new CodexAdapter({url:process.env.AECC_CODEX_URL,sessionIds:(process.env.AECC_CODEX_SESSION_IDS??'').split(',').filter(Boolean)});app.locals.codex=codex;
 const cliFiles=JSON.parse(process.env.AECC_CODEX_CLI_FILES??'{}');if(!cliFiles||Array.isArray(cliFiles)||typeof cliFiles!=='object'||Object.values(cliFiles).some(p=>typeof p!=='string'))throw Error('Invalid CLI snapshot configuration');const codexCli=options.codexCli??new CodexCliAdapter(cliFiles,(process.env.AECC_CODEX_SESSION_IDS??'').split(',').filter(Boolean));
 const resources=new ResourceStore(resolve(dataDir,'resources.json'));
 const configuredWorkspaces=JSON.parse(process.env.AECC_DELEGATION_WORKSPACES??'{}');
 const delegation=options.delegation??new DelegationManager({dataDir,registry,agents,maef,executor:process.env.AECC_DELEGATION_EXECUTOR,workspaces:configuredWorkspaces,codexHome:process.env.AECC_DELEGATION_CODEX_HOME,proxyUrl:process.env.AECC_DELEGATION_PROXY,containmentCheck:process.env.AECC_DELEGATION_EXECUTOR?root=>verifyContainment(process.env.AECC_DELEGATION_EXECUTOR!,root):undefined,onSnapshot:async(run,snapshot)=>{
  const agent=(await agents.list()).find(a=>a.id===run.agentId);if(!agent)throw Error('Registered execution Agent unavailable');
  const owned=(await delegation.list()).some(r=>r.agentId===agent.id&&r.sessionId===agent.sessionReference&&r.authorizedAt);
  if(agent.sessionReference&&agent.sessionReference!==snapshot.sessionId&&!owned)throw Error('Session reassociation refused');
  await agents.save({...agent,sessionReference:snapshot.sessionId},await registry.list(),agent.id);
  await app.locals.collectResources();
 }});app.locals.delegation=delegation;
 async function executionRecords(){const runs=await delegation.list();const records=await agents.list();return records.map(a=>{const run=runs.filter(r=>r.agentId===a.id&&r.sessionId===a.sessionReference&&r.authorizedAt).at(-1);return run?{...a,bindings:[{projectId:run.projectId,maefTaskIds:run.targetType==='maef'&&run.targetId?[run.targetId]:[]}]}:a;});}
 async function runtimeFor(a:any){const run=(await delegation.list()).find(r=>r.sessionId===a.sessionReference&&r.agentId===a.id&&r.authorizedAt);if(run&&run.sessionId)return await new CodexCliAdapter({[run.sessionId]:delegation.snapshotPath(run.id)},[run.sessionId]).runtime(a);return await codexCli.runtime(a)??codex.runtime(a);}
 async function collectResources(){const records=await executionRecords();codex.sync(records);const approved=new Set((process.env.AECC_CODEX_SESSION_IDS??'').split(',').filter(Boolean));for(const run of await delegation.list())if(run.authorizedAt&&run.sessionId)approved.add(run.sessionId);const eligible=records.filter(a=>a.platform==='codex'&&a.sessionReference&&approved.has(a.sessionReference)&&a.bindings.length);const runtimes=new Map();for(const a of eligible)if(!runtimes.has(a.sessionReference))runtimes.set(a.sessionReference,await runtimeFor(a));await resources.ingest(eligible,runtimes);}
 app.locals.collectResources=async()=>{try{await collectResources();app.locals.resourceCollectionDiagnostic=null;}catch(e){app.locals.resourceCollectionDiagnostic=e instanceof Error&&e.message==='resource_history_limit_reached'?'history_limit_reached':'collection_failed';throw e;}};
 const allowedHosts=new Set(options.allowedHosts??(process.env.AECC_ALLOWED_HOSTS??'localhost,127.0.0.1,[::1]').split(',').map(host=>host.trim().toLowerCase()).filter(Boolean));
 const allowedOrigins=new Set(options.allowedOrigins??(process.env.AECC_ALLOWED_ORIGINS??'').split(',').map(origin=>origin.trim()).filter(Boolean));
 app.disable('x-powered-by');
 app.use((_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');next();});
 app.use('/api',(req,res,next)=>{
 // Validate Host even without Origin: browsers can otherwise reach loopback through DNS rebinding.
 let hostname:string;try{const host=req.get('host');if(!host || /[\s/@?#]/.test(host))throw new Error();hostname=new URL(`http://${host}`).hostname.toLowerCase();}catch{res.status(403).json({error:'无效请求主机'});return;}
 if(!allowedHosts.has(hostname)){res.status(403).json({error:'请求主机未获允许'});return;}
 // Cross-site reads and config writes must not expose a local authenticated proxy.
 const origin=req.headers.origin; const expected=`${req.protocol}://${req.get('host')}`;
 if((origin && origin!==expected && !allowedOrigins.has(origin)) || req.headers['sec-fetch-site']==='cross-site') {res.status(403).json({error:'不允许跨来源访问'});return;}
 next();
 });
 app.use('/api/v1',(_req,res,next)=>{const requestId=randomUUID();res.locals.requestId=requestId;res.setHeader('X-Request-Id',requestId);next();});
 app.use(express.json({limit:'32kb'}));
 if(options.planningApi)app.use('/api/v1/projects',createPlanningApi(options.planningApi));
 app.get('/api/projects',async(_req,res,next)=>{try{res.json(await registry.list());}catch(e){next(e);}});
 app.get('/api/agents',async(req,res,next)=>{try{
  const projects=await registry.list();const filter=typeof req.query.project_id==='string'?req.query.project_id:undefined;
  if(filter&&!projects.some(project=>project.id===filter)){res.status(404).json({error:'项目不存在'});return;}
  const records=await executionRecords();codex.sync(records);
  const agents=await Promise.all(records.filter(agent=>!filter||agent.bindings.some(binding=>binding.projectId===filter)).map(async agent=>({...agent,bindings:agent.bindings.filter(binding=>!filter||binding.projectId===filter),runtime:await runtimeFor(agent)})));
  const snapshotsFor=(transport:ProviderTransport,configured:boolean)=>{
   const versions=[...new Set(agents.filter(agent=>agent.platform==='codex'&&agent.runtime?.source===transport).map(agent=>agent.runtime?.protocolVersion).filter((version):version is string=>typeof version==='string'&&version.length>0))];
   return (versions.length?versions:[null]).map(protocolVersion=>codexCapabilitySnapshot({transport,configured,protocolVersion}));
  };
  const appServerConfigured=!!process.env.AECC_CODEX_URL,cliConfigured=Object.keys(cliFiles).length>0;
  res.json({agents,queriedAt:new Date().toISOString(),platforms:[
   {id:'codex',label:'Codex',status:appServerConfigured||cliConfigured?'configured':'not_configured',runtimeStatus:'allowlisted_only',details:'能力按传输方式和精确版本报告；未配置、未支持和未知分别显示，不将历史或模拟结果推广到未验证版本。',capabilitySnapshots:[...snapshotsFor('codex-app-server',appServerConfigured),...snapshotsFor('codex-cli-json',cliConfigured)]},
   {id:'claude-code',label:'Claude Code',status:'not_verified',runtimeStatus:'unavailable',details:'未发现并验证可由此 AECC 服务调用的只读运行状态接口。'},
   {id:'self-hosted',label:'自托管 Agent',status:'not_configured',runtimeStatus:'unavailable',details:'没有配置经授权的本地只读监控源。'},
   {id:'other',label:'其他平台',status:'not_configured',runtimeStatus:'unavailable',details:'未配置并验证平台接口。'}
  ]});
 }catch(e){next(e);}});
 app.use('/api/delegations',(req,res,next)=>{const peer=req.socket.remoteAddress;if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(peer??'')||req.headers.origin&&req.headers.origin!==`${req.protocol}://${req.get('host')}`){res.status(403).json({error:'委派仅允许可信本机同源访问'});return;}next();});
 app.get('/api/delegations',async(req,res,next)=>{try{const scope=req.query.project_id;if(scope!==undefined&&typeof scope!=='string')throw new InputError('项目筛选无效');const projects=await registry.list();if(scope&&!projects.some(p=>p.id===scope)){res.status(404).json({error:'项目不存在'});return;}res.json({runs:await delegation.list(scope as string|undefined),configuration:delegation.configuration(),projects:projects.filter(p=>!scope||p.id===scope),agents:(await agents.list()).filter(a=>!scope||a.bindings.some(b=>b.projectId===scope)).map(a=>({...a,bindings:a.bindings.filter(b=>!scope||b.projectId===scope)}))});}catch(e){next(e);}});
 app.post('/api/delegations/preview',async(req,res,next)=>{try{res.status(201).json(await delegation.preview(req.body));}catch(e){next(e);}});
 app.post('/api/delegations/:id/confirm',async(req,res,next)=>{try{res.json(await delegation.confirm(req.params.id,req.body));}catch(e){next(e);}});
 app.get('/api/resources',async(req,res,next)=>{try{const filters:Record<string,string|undefined>={};for(const k of ['project_id','agent_id','session_id','source','data_kind','from','to']){const v=req.query[k];if(v!==undefined&&(typeof v!=='string'||v.length>200))throw new InputError('资源筛选参数无效');filters[k]=v as string|undefined;}if(Object.keys(req.query).some(k=>!Object.hasOwn(filters,k)))throw new InputError('资源筛选参数无效');if(filters.project_id&&!(await registry.list()).some(p=>p.id===filters.project_id)){res.status(404).json({error:'项目不存在'});return;}try{await app.locals.collectResources();}catch{}const result=await resources.query(filters);if(app.locals.resourceCollectionDiagnostic){result.diagnostics.push(app.locals.resourceCollectionDiagnostic);result.summary.coverage='partial';}res.json(result);}catch(e){next(e);}});
 app.post('/api/agents',async(req,res,next)=>{try{res.status(201).json(await agents.save(req.body,await registry.list()));}catch(e){next(e);}});
 app.put('/api/agents/:id',async(req,res,next)=>{try{const scope=typeof req.query.project_id==='string'?req.query.project_id:undefined;const saved=await agents.save(req.body,await registry.list(),req.params.id,scope);res.json({...saved,bindings:saved.bindings.filter(b=>!scope||b.projectId===scope)});}catch(e){next(e);}});
 app.post('/api/projects',async(req,res,next)=>{try{res.status(201).json(await registry.save(req.body));}catch(e){next(e);}});
 app.put('/api/projects/:id',async(req,res,next)=>{try{res.json(await registry.save(req.body,req.params.id));}catch(e){next(e);}});
 app.get('/api/projects/:id/workspace-status',async(req,res,next)=>{try{const p=(await registry.list()).find(x=>x.id===req.params.id);if(!p){res.status(404).json({error:'项目不存在'});return;}const binding=await bindings.get(p.id);const fetchedAt=new Date().toISOString();if(!binding){res.json({status:'not_configured',projectId:p.id,repository:p.repository,workspace:null,fetchedAt,identity:null,diagnostic:'尚未配置带有仓库身份的 Workspace 绑定'});return;}if(binding.repository.toLowerCase()!==p.repository.toLowerCase()){res.json({status:'binding_mismatch',projectId:p.id,repository:p.repository,boundRepository:binding.repository,workspace:binding.root,fetchedAt,identity:null,diagnostic:'Workspace 绑定的仓库身份与当前项目配置不匹配'});return;}try{const identity=await inspectGitWorktree({path:binding.root,allowedRoot:binding.root,...(binding.expectedCommonDirectory?{expectedCommonDirectory:binding.expectedCommonDirectory}:{})});if(identity.originRepository!==p.repository.toLowerCase()){res.json({status:'repository_mismatch',projectId:p.id,repository:p.repository,workspace:identity.worktreePath,fetchedAt,identity:null,diagnostic:'Workspace 的 GitHub origin 与当前项目仓库不匹配或不可验证'});return;}res.json({status:'available',projectId:p.id,repository:p.repository,workspace:identity.worktreePath,fetchedAt,identity});}catch{res.json({status:'unavailable',projectId:p.id,repository:p.repository,workspace:binding.root,fetchedAt,identity:null,diagnostic:'无法验证已登记 Workspace 的 Git 身份或目录状态'});}}catch(e){next(e);}});
 app.get('/api/projects/:id/maef-recovery',async(req,res,next)=>{try{const p=(await registry.list()).find(x=>x.id===req.params.id);if(!p){res.status(404).json({error:'项目不存在'});return;}const binding=await bindings.get(p.id);if(!binding){res.json({adapterStatus:'not_configured',projectId:p.id,repository:p.repository,workspace:null,fetchedAt:new Date().toISOString(),maefVersion:null,nativeExitCode:null,native:null,diagnostics:['尚未配置带有仓库身份的 MAEF 工作目录绑定']});return;}if(binding.repository.toLowerCase()!==p.repository.toLowerCase()){res.json({adapterStatus:'binding_mismatch',projectId:p.id,repository:p.repository,boundRepository:binding.repository,workspace:binding.root,fetchedAt:new Date().toISOString(),maefVersion:null,nativeExitCode:null,native:null,diagnostics:['MAEF 工作目录绑定的仓库身份与当前项目配置不匹配']});return;}res.json({...await maef.recover(p.id,binding.root),repository:p.repository});}catch(e){next(e);}});
 app.get('/api/projects/:id/maef-tasks',async(req,res,next)=>{try{const p=(await registry.list()).find(x=>x.id===req.params.id);if(!p){res.status(404).json({error:'项目不存在'});return;}const binding=await bindings.get(p.id);if(!binding){res.json({adapterStatus:'not_configured',projectId:p.id,repository:p.repository,workspace:null,fetchedAt:new Date().toISOString(),maefVersion:null,nativeExitCode:null,native:null,querySchemaVersion:null,options:{},diagnostics:['尚未配置带有仓库身份的 MAEF 工作目录绑定']});return;}if(binding.repository.toLowerCase()!==p.repository.toLowerCase()){res.json({adapterStatus:'binding_mismatch',projectId:p.id,repository:p.repository,boundRepository:binding.repository,workspace:binding.root,fetchedAt:new Date().toISOString(),maefVersion:null,nativeExitCode:null,native:null,querySchemaVersion:null,options:{},diagnostics:['MAEF 工作目录绑定的仓库身份与当前项目配置不匹配']});return;}
  const integer=(name:string,fallback:number)=>{const value=req.query[name];if(value===undefined)return fallback;if(typeof value!=='string'||!/^-?\d+$/.test(value))throw new InputError(`无效查询参数：${name}`);return Number(value)};
  const taskId=req.query.task_id;if(taskId!==undefined&&typeof taskId!=='string')throw new InputError('无效查询参数：task_id');
  const result=await maef.tasks(p.id,binding.root,{taskId:taskId as string|undefined,limit:integer('limit',50),offset:integer('offset',0),evidenceLimit:integer('evidence_limit',50),maxBytes:integer('max_bytes',1024*1024)});res.json({...result,repository:p.repository});
 }catch(e){next(e);}});
 app.get('/api/projects/:id/snapshot',async(req,res,next)=>{try{const p=(await registry.list()).find(x=>x.id===req.params.id);if(!p){res.status(404).json({error:'项目不存在'});return;}res.json(await github.snapshot(p,req.query.refresh==='1'));}catch(e){next(e);}});
 app.use('/api',(_req,res)=>{if(_req.path.startsWith('/v1/')){res.status(404).json({error:{code:'NOT_FOUND',message:'Endpoint not found',requestId:String(res.locals.requestId??'')}});return;}res.status(404).json({error:'接口不存在'});});
 app.use(express.static(options.dist??resolve('dist')));
 app.get('/{*path}',(_req,res)=>{res.sendFile(resolve(options.dist??'dist','index.html'));});
 app.use((error:any,req:express.Request,res:express.Response,_next:express.NextFunction)=>{
  if(req.path.startsWith('/api/v1/')){const malformed=error.type==='entity.parse.failed';res.status(malformed?400:500).json({error:{code:malformed?'INVALID_INPUT':'INTERNAL_ERROR',message:malformed?'Malformed JSON request':'Request failed',requestId:String(res.locals.requestId??'')}});return;}
  res.status(error instanceof InputError || error.type==='entity.parse.failed'?400:500).json({error:error instanceof InputError?error.message:'请求处理失败'});
 });
 return app;
}
