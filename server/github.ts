import type { Project } from './registry.js';
export interface SourceError { resource:string; kind:string; message:string }
export interface Snapshot { projectId:string; repository:string; fetchedAt:string|null; attemptedAt:string; resourceUpdatedAt:Record<string,string|null>; expiresAt:string; retryAt?:string; source:'github'; issues:any[]; pulls:any[]; runs:any[]; milestones:any[]; errors:SourceError[]; stale:boolean }
export type Fetcher = typeof fetch;
const descriptions:Record<string,string>={permission:'GitHub 权限不足或仓库不可访问',rate_limit:'GitHub 请求限流',network:'GitHub 网络请求失败',timeout:'GitHub 请求超时',upstream:'GitHub 服务返回异常',truncated:'分页超过安全上限，数据不完整',invalid:'GitHub 数据格式异常'};
class SourceFailure extends Error { constructor(public kind:string,public retryAt?:number){super(kind)} }
export class GitHub {
 private cache=new Map<string,Snapshot>();
 private pending=new Map<string,Promise<Snapshot>>();
 private retryAfter=new Map<string,number>();
 constructor(private fetcher:Fetcher=fetch,private token=process.env.GITHUB_TOKEN,private ttl=60_000,private maxPages=50,private timeoutMs=15_000,private maxCache=100,private failureCooldownMs=30_000){}
 private redact(value:any):any {
 if(typeof value==='string')return this.token?value.split(this.token).join('[REDACTED]'):value;
 if(Array.isArray(value))return value.map(item=>this.redact(item));
 if(value && typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[this.redact(key),this.redact(item)]));
 return value;
 }
 private async resource(repository:string,path:string,key?:string):Promise<any[]> {
 let result:any[]=[];
 for(let page=1;page<=this.maxPages;page++){
 const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),this.timeoutMs);
 try {
 const response=await this.fetcher(`https://api.github.com/repos/${repository}/${path}${path.includes('?')?'&':'?'}per_page=100&page=${page}`,{headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(this.token?{Authorization:`Bearer ${this.token}`}:{})},signal:controller.signal,redirect:'error'});
 if(!response.ok) {
 const limited=response.status===429 || response.status===403 && (response.headers.get('x-ratelimit-remaining')==='0' || response.headers.has('retry-after'));
 const retryHeader=response.headers.get('retry-after');const retryDelay=retryHeader && /^\d+$/.test(retryHeader)?Date.now()+Number(retryHeader)*1000:retryHeader?Date.parse(retryHeader):0;
 const reset=Number(response.headers.get('x-ratelimit-reset'))*1000;
 throw new SourceFailure(limited?'rate_limit':[401,403,404].includes(response.status)?'permission':'upstream',limited?Math.max(Date.now(),Number.isFinite(retryDelay)?Number(retryDelay):0,Number.isFinite(reset)?reset:0):undefined);
 }
 let body:any; try {body=await response.json();}catch{throw new SourceFailure(controller.signal.aborted?'timeout':'invalid');}
 const items=key?body[key]:body; if(!Array.isArray(items))throw new SourceFailure('invalid'); result.push(...this.redact(items));
 if(!response.headers.get('link')?.includes('rel="next"')) return result;
 } catch(error) { if(error instanceof SourceFailure)throw error;throw new SourceFailure(controller.signal.aborted?'timeout':'network'); }
 finally {clearTimeout(timer);}
 }
 throw new SourceFailure('truncated');
 }
 async snapshot(project:Project,refresh=false):Promise<Snapshot>{
 const key=JSON.stringify(project); const old=this.cache.get(key);
 if(old && ((!refresh && Date.parse(old.expiresAt)>Date.now()) || (this.retryAfter.get(key)??0)>Date.now()))return structuredClone(old);
 const running=this.pending.get(key); if(running)return structuredClone(await running);
 const task=(async()=>{
 const errors:SourceError[]=[]; let upstreamRetryAt=0; const resourceUpdatedAt:Record<string,string|null>={}; const values=await Promise.all([['issues','issues?state=all'],['pulls','pulls?state=all'],['runs','actions/runs'],['milestones','milestones?state=all']].map(async([name,path])=>{
 try{const data=await this.resource(project.repository,path,name==='runs'?'workflow_runs':undefined);resourceUpdatedAt[name]=new Date().toISOString();return data;}catch(e){if(e instanceof SourceFailure && e.retryAt)upstreamRetryAt=Math.max(upstreamRetryAt,e.retryAt);resourceUpdatedAt[name]=old?.resourceUpdatedAt[name]??null;const kind=e instanceof SourceFailure?e.kind:'upstream';errors.push({resource:name,kind,message:descriptions[kind]});return old?.[name as 'issues'|'pulls'|'runs'|'milestones']??[];}
 }));
 const now=new Date(); const snapshot:Snapshot={projectId:project.id,repository:project.repository,fetchedAt:errors.length?(old?.fetchedAt??null):now.toISOString(),attemptedAt:now.toISOString(),resourceUpdatedAt,expiresAt:errors.length?now.toISOString():new Date(now.getTime()+this.ttl).toISOString(),source:'github',issues:values[0].filter(x=>!x.pull_request),pulls:values[1],runs:values[2],milestones:values[3],errors,stale:errors.length>0};
 if(errors.length){const retryAt=Math.max(now.getTime()+this.failureCooldownMs,upstreamRetryAt);this.retryAfter.set(key,retryAt);snapshot.retryAt=new Date(retryAt).toISOString();}else this.retryAfter.delete(key);
 this.cache.delete(key);this.cache.set(key,snapshot);
 while(this.cache.size>this.maxCache){const oldest=this.cache.keys().next().value!;this.cache.delete(oldest);this.retryAfter.delete(oldest);}
 return structuredClone(snapshot);
 })(); this.pending.set(key,task);try{return await task;}finally{this.pending.delete(key);}
 }
}
