import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { realpath, stat } from 'node:fs/promises';
export interface Project { id: string; name: string; repository: string; statusLabels: Record<string,string>; priorityLabels: Record<string,string> }
export const defaults: Project[] = [['maef','MAEF'],['imu-analyzer','IMU Analyzer'],['uim','UIM'],['aecc','AECC']].map(([id,name])=>({id,name,repository:`zwdjoin/${id}`,statusLabels:{},priorityLabels:{}}));
export class InputError extends Error {}
const mapping = (v:unknown):Record<string,string> => {
 if (v === undefined) return {};
 if (!v || typeof v !== 'object' || Array.isArray(v)) throw new InputError('标签映射必须为对象');
 const entries = Object.entries(v); if(entries.length>100 || entries.some(([k,v])=>!k.trim() || k.length>100 || typeof v!=='string' || !v.trim() || v.length>100)) throw new InputError('标签映射无效');
 return Object.fromEntries(entries);
};
export function validate(input:any,id:string):Project {
 if(!input || typeof input.name!=='string' || !input.name.trim() || input.name.length>100 || typeof input.repository!=='string' || !/^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9_.-]+$/.test(input.repository) || input.repository.length>200) throw new InputError('请提供有效名称及 owner/repository');
 return {id,name:input.name.trim(),repository:input.repository,statusLabels:mapping(input.statusLabels),priorityLabels:mapping(input.priorityLabels)};
}
export class Registry {
 private queue:Promise<unknown> = Promise.resolve();
 constructor(private path:string){}
 async list():Promise<Project[]> { try { const data=JSON.parse(await readFile(this.path,'utf8')); if(!Array.isArray(data)) throw new Error('Invalid registry'); return data.map(p=>validate(p,p.id)); } catch(e:any) { if(e.code==='ENOENT') return structuredClone(defaults); throw e; } }
 save(input:unknown,id?:string):Promise<Project> {
 const run=async()=>{ const projects=await this.list(); if(id && !projects.some(p=>p.id===id)) throw new InputError('项目不存在'); const p=validate(input,id??randomUUID()); if(projects.some(x=>x.id!==p.id && x.repository.toLowerCase()===p.repository.toLowerCase())) throw new InputError('仓库已注册'); const next=id?projects.map(x=>x.id===id?p:x):[...projects,p]; await mkdir(dirname(this.path),{recursive:true}); await writeFile(this.path+'.tmp',JSON.stringify(next,null,2),{mode:0o600}); await rename(this.path+'.tmp',this.path); return p; };
 const result=this.queue.then(run); this.queue=result.catch(()=>{}); return result;
 }
}
export interface WorkspaceBinding { projectId:string; root:string }
export class WorkspaceBindings {
 private readonly bindings:Map<string,string>;
 constructor(private path:string){
  const raw=process.env.AECC_WORKSPACES??'';
  this.bindings=new Map(raw.split(',').filter(Boolean).map(pair=>{const split=pair.indexOf('=');return split>0?[pair.slice(0,split),resolve(pair.slice(split+1))] as const:[] as unknown as readonly [string,string]}));
 }
 async get(projectId:string):Promise<string|undefined>{let fileValue:string|undefined;try{const data=JSON.parse(await readFile(this.path,'utf8'));if(data && typeof data==='object'&&!Array.isArray(data)&&typeof data[projectId]==='string')fileValue=resolve(data[projectId]);}catch{}return fileValue??this.bindings.get(projectId);}
 async bind(projectId:string,root:string,allowedRoots:string[]):Promise<void>{const real=await realpath(root);if(!(await stat(real)).isDirectory())throw new InputError('工作目录不是目录');const roots=allowedRoots.map(value=>resolve(value));if(!roots.some(value=>real===value||real.startsWith(value+sep)))throw new InputError('工作目录超出允许根路径');const data:any={};try{Object.assign(data,JSON.parse(await readFile(this.path,'utf8')))}catch{}data[projectId]=real;await mkdir(dirname(this.path),{recursive:true,mode:0o700});const tmp=this.path+'.tmp';await writeFile(tmp,JSON.stringify(data,null,2),{mode:0o600});await rename(tmp,this.path);}
}
