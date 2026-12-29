import express from 'express';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Registry, InputError, type ProjectRegistry } from './registry.js';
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
import { createPlanningApi, type PlanningApiDependencies, type PlanningApiIdentity, type PlanningSystemAuthorization } from './planning-api.js';
import { parseAuthenticatedPrincipal, type AuthenticatedPrincipal } from './principal-contract.js';
import type { PlanningPermission } from './planning-application.js';
import { inspectGitWorktree } from './git-worktree-identity.js';
import type { LocalProjectBootstrap } from './local-bootstrap.js';
export type AppAuthorizationIdentity = PlanningApiIdentity & {
 authorizeProjects(principal: AuthenticatedPrincipal, projectIds: readonly string[], permissions: readonly PlanningPermission[]): readonly string[];
} & Partial<PlanningSystemAuthorization>;

function hasBatchProjectAuthorization(identity: PlanningApiIdentity | undefined): identity is AppAuthorizationIdentity {
 return !!identity && typeof (identity as Partial<AppAuthorizationIdentity>).authorizeProjects === 'function';
}
export interface AppAuthorizationRoute {
 method: 'GET' | 'POST' | 'PUT';
 path: string;
 permissions: readonly PlanningPermission[];
 decision: 'project-membership+exact-grant' | 'system-policy';
 scope: 'each-project' | 'path-project' | 'query-project' | 'body-projects' | 'agent-projects' | 'delegation-project' | 'system';
}

/** Every non-Planning /api route is listed here and passed through the guard below. */
export const APP_AUTHORIZATION_ROUTES: readonly AppAuthorizationRoute[] = Object.freeze([
 { method: 'GET', path: '/api/projects', decision: 'project-membership+exact-grant', permissions: ['project:read'], scope: 'each-project' },
 { method: 'POST', path: '/api/projects', decision: 'system-policy', permissions: ['project:create'], scope: 'system' },
 { method: 'PUT', path: '/api/projects/:id', decision: 'project-membership+exact-grant', permissions: ['project:write'], scope: 'path-project' },
 { method: 'GET', path: '/api/projects/:id/workspace-status', decision: 'project-membership+exact-grant', permissions: ['workspace:read'], scope: 'path-project' },
 { method: 'GET', path: '/api/projects/:id/maef-recovery', decision: 'project-membership+exact-grant', permissions: ['maef:read'], scope: 'path-project' },
 { method: 'GET', path: '/api/projects/:id/maef-tasks', decision: 'project-membership+exact-grant', permissions: ['maef:read'], scope: 'path-project' },
 { method: 'GET', path: '/api/projects/:id/snapshot', decision: 'project-membership+exact-grant', permissions: ['project:read'], scope: 'path-project' },
 { method: 'GET', path: '/api/agents', decision: 'project-membership+exact-grant', permissions: ['agent:read'], scope: 'each-project' },
 { method: 'POST', path: '/api/agents', decision: 'project-membership+exact-grant', permissions: ['agent:create', 'agent:delegate'], scope: 'body-projects' },
 { method: 'PUT', path: '/api/agents/:id', decision: 'project-membership+exact-grant', permissions: ['agent:write'], scope: 'agent-projects' },
 { method: 'GET', path: '/api/delegations', decision: 'project-membership+exact-grant', permissions: ['delegation:read'], scope: 'query-project' },
 { method: 'POST', path: '/api/delegations/preview', decision: 'project-membership+exact-grant', permissions: ['delegation:create'], scope: 'body-projects' },
 { method: 'POST', path: '/api/delegations/:id/confirm', decision: 'project-membership+exact-grant', permissions: ['delegation:execute'], scope: 'delegation-project' },
 { method: 'GET', path: '/api/resources', decision: 'project-membership+exact-grant', permissions: ['resource:read'], scope: 'query-project' }
]);

function routePathMatches(template: string, path: string): boolean {
 const expression = template.split('/').map(part => part.startsWith(':') ? '[^/]+' : part.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')).join('/');
 return new RegExp(`^${expression}$`).test(path);
}

export function createApp(options:{registry?:ProjectRegistry;github?:GitHub;dist?:string;allowedHosts?:string[];allowedOrigins?:string[];bindings?:WorkspaceBindings;maef?:MaefAdapter;codex?:CodexAdapter;codexCli?:CodexCliAdapter;delegation?:DelegationManager;planningApi?:PlanningApiDependencies;authorizationIdentity?:AppAuthorizationIdentity;localBootstrap?:LocalProjectBootstrap}={}){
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
 const planningIdentity=options.planningApi?.identity;
 const apiIdentity:AppAuthorizationIdentity|undefined=options.authorizationIdentity??
  (hasBatchProjectAuthorization(planningIdentity)?planningIdentity:undefined);
 async function requestPrincipal(req:express.Request,res:express.Response):Promise<AuthenticatedPrincipal|null>{
  if(!apiIdentity){res.status(401).json({error:'需要可信用户身份'});return null;}
  const principal=parseAuthenticatedPrincipal(await apiIdentity.resolvePrincipal(req));
  if(!principal){res.status(401).json({error:'需要可信用户身份'});return null;}
  res.locals.authenticatedPrincipal=principal;return principal;
 }
 async function projectDecision(principal:AuthenticatedPrincipal,projectId:string,permissions:readonly PlanningPermission[]):Promise<boolean>{
  if(!apiIdentity?.authorizeMany)return false;
  const allowed=new Set(await apiIdentity.authorizeMany(principal,projectId,permissions));
  return permissions.every(permission=>allowed.has(permission));
 }
 async function projectSetDecision(principal:AuthenticatedPrincipal,projectIds:readonly string[],permissions:readonly PlanningPermission[]):Promise<readonly string[]>{
  if(!apiIdentity?.authorizeProjects)return [];
  const known=new Set(projectIds);
  return [...new Set(await apiIdentity.authorizeProjects(principal,projectIds,permissions))].filter(projectId=>known.has(projectId));
 }
 app.use('/api',async(req,res,next)=>{
  if(req.path.startsWith('/v1/')){next();return;}
  const fullPath=`/api${req.path}`;
  const policy=APP_AUTHORIZATION_ROUTES.find(item=>item.method===req.method&&routePathMatches(item.path,fullPath));
  if(!policy){next();return;}
  try{
   const principal=await requestPrincipal(req,res);if(!principal)return;
   if(policy.scope==='system'){
    if(!apiIdentity?.authorizeSystem||!await apiIdentity.authorizeSystem(principal,policy.permissions[0])){res.status(403).json({error:'系统级授权拒绝'});return;}
    res.locals.authorizationSnapshot={principal,permissions:policy.permissions};next();return;
   }
   const projects=await registry.list();
   if(policy.scope==='each-project'){
    const allowed=[...await projectSetDecision(principal,projects.map(project=>project.id),policy.permissions)];
    const requested=typeof req.query.project_id==='string'?req.query.project_id:undefined;
    if(requested&&!projects.some(project=>project.id===requested)){res.status(404).json({error:'项目不存在'});return;}
    if(requested&&!allowed.includes(requested)){res.status(403).json({error:'项目权限不足'});return;}
    res.locals.authorizedProjectIds=allowed;res.locals.authorizationSnapshot={principal,projectIds:allowed,permissions:policy.permissions};next();return;
   }
   let projectIds:string[]=[];let extraByProject=new Map<string,PlanningPermission[]>();
   if(policy.scope==='path-project'){
    const id=decodeURIComponent(fullPath.split('/')[3]??'');projectIds=[id];
    const project=projects.find(item=>item.id===id);if(!project){res.status(404).json({error:'项目不存在'});return;}
    if(req.method==='PUT'&&req.body&&typeof req.body==='object'&&req.body.repository!==undefined&&req.body.repository!==project.repository){extraByProject.set(id,['project:repository:bind']);}
   }else if(policy.scope==='query-project'){
    const id=req.query.project_id;if(typeof id!=='string'||!id){res.status(400).json({error:'必须指定 project_id'});return;}projectIds=[id];
   }else if(policy.scope==='body-projects'){
    if(fullPath==='/api/delegations/preview'){
     const id=req.body?.projectId??req.body?.project_id;if(typeof id!=='string'||!id){res.status(400).json({error:'委派项目范围无效'});return;}projectIds=[id];
    }else{
     const bindings=req.body?.bindings;if(!Array.isArray(bindings)||!bindings.length||bindings.some((binding:unknown)=>!binding||typeof binding!=='object'||typeof (binding as any).projectId!=='string')){res.status(400).json({error:'Agent 必须绑定至少一个项目'});return;}
     projectIds=[...new Set<string>(bindings.map((binding:any)=>binding.projectId))];
    }
   }else if(policy.scope==='agent-projects'){
    const id=decodeURIComponent(fullPath.split('/')[3]??'');const existing=(await agents.list()).find(agent=>agent.id===id);
    if(!existing){res.status(404).json({error:'项目不存在'});return;}
    const requested=req.body?.bindings;
    const malformedRequested=requested!==undefined&&(!Array.isArray(requested)||requested.some((binding:unknown)=>!binding||typeof binding!=='object'||typeof (binding as any).projectId!=='string'));
    const newIds=malformedRequested?[]:Array.isArray(requested)?requested.map((binding:any)=>binding.projectId):existing.bindings.map(binding=>binding.projectId);
    projectIds=[...new Set([...existing.bindings.map(binding=>binding.projectId),...newIds])];
    for(const newId of newIds)if(!existing.bindings.some(binding=>binding.projectId===newId))extraByProject.set(newId,['agent:delegate']);
   }else{
    const id=decodeURIComponent(fullPath.split('/')[3]??'');const run=(await delegation.list()).find(item=>item.id===id);
    if(!run){res.status(404).json({error:'项目不存在'});return;}projectIds=[run.projectId];
   }
   for(const id of projectIds)if(!projects.some(project=>project.id===id)){res.status(404).json({error:'项目不存在'});return;}
   for(const id of projectIds){const permissions=[...policy.permissions,...(extraByProject.get(id)??[])];if(!await projectDecision(principal,id,permissions)){res.status(404).json({error:'项目不存在'});return;}}
   if(policy.scope==='agent-projects'&&req.body?.bindings!==undefined&&(!Array.isArray(req.body.bindings)||req.body.bindings.some((binding:unknown)=>!binding||typeof binding!=='object'||typeof (binding as any).projectId!=='string'))){res.status(400).json({error:'Agent 项目范围无效'});return;}
   res.locals.authorizedProjectIds=projectIds;res.locals.authorizationSnapshot={principal,projectIds,permissions:policy.permissions};next();
  }catch(error){next(error);}
 });
 app.get('/api/bootstrap/status',(_req,res)=>{const status=options.localBootstrap?.status()??{initialized:false,providerAvailable:false,projectId:null};res.json({initialized:status.initialized,providerAvailable:status.providerAvailable});});
 app.post('/api/bootstrap/initialize',async(req,res)=>{
  if(!options.localBootstrap){res.status(503).json({error:'可信宿主身份服务未配置'});return;}
  if(options.localBootstrap.status().initialized){res.status(409).json({error:'AECC 已初始化'});return;}
  try{const result=await options.localBootstrap.initialize(req,req.body);res.status(201).json({project:result.project,principal:result.principal,credential:result.credential});}
  catch(error){const message=error instanceof Error?error.message:'初始化失败';const conflict=/already initialized|Existing Projects/.test(message);res.status(conflict?409:403).json({error:message});}
 });
 if(options.planningApi)app.use('/api/v1/projects',createPlanningApi(options.planningApi));
 app.get('/api/projects',async(_req,res,next)=>{try{const allowed=new Set<string>(res.locals.authorizedProjectIds??[]);res.json((await registry.list()).filter(project=>allowed.has(project.id)));}catch(e){next(e);}});
 app.get('/api/agents',async(req,res,next)=>{try{
  const allowed=new Set<string>(res.locals.authorizedProjectIds??[]);const filter=typeof req.query.project_id==='string'?req.query.project_id:undefined;
  const records=await executionRecords();codex.sync(records);
  const agents=await Promise.all(records.filter(agent=>agent.bindings.some(binding=>allowed.has(binding.projectId))&&(!filter||agent.bindings.some(binding=>binding.projectId===filter))).map(async agent=>({...agent,bindings:agent.bindings.filter(binding=>allowed.has(binding.projectId)&&(!filter||binding.projectId===filter)),runtime:await runtimeFor(agent)})));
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
 app.post('/api/projects',async(req,res)=>{try{if(!options.localBootstrap){res.status(503).json({error:'项目创建服务未配置'});return;}const principal=res.locals.authenticatedPrincipal as AuthenticatedPrincipal;const project=await options.localBootstrap.createProject(principal,req.body);res.status(201).json(project);}catch(error){res.status(403).json({error:error instanceof Error?error.message:'项目创建被拒绝'});}});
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
