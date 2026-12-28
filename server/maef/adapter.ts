import { spawn } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
export interface RunnerResult {code:number|null;stdout:string;stderr:string;error?:string}
export type Runner=(command:string,args:string[],options:{cwd:string;timeout:number;maxBuffer:number;env:NodeJS.ProcessEnv})=>Promise<RunnerResult>
export interface Recovery {adapterStatus:'available'|'diagnostic'|'not_configured'|'unavailable'|'incompatible';projectId:string;workspace:string;fetchedAt:string;maefVersion:string|null;nativeExitCode:number|null;native:any;diagnostics:string[]}
export interface TaskQueryOptions {taskId?:string;limit?:number;offset?:number;evidenceLimit?:number;maxBytes?:number}
export interface TaskQuery extends Recovery {querySchemaVersion:number|null;options:Required<Omit<TaskQueryOptions,'taskId'>> & {taskId?:string}}
const MAX_OUTPUT=4*1024*1024,MAX_TIMEOUT=20_000;
const SUPPORTED_MAEF_VERSIONS=new Set(['0.3.28','0.5.14']);
const parseMaefVersion=(output:string)=>output.match(/^maef[ \t]+(\d+\.\d+\.\d+)[ \t]*\r?\n?$/i)?.[1]??null;
const run:Runner=(command,args,options)=>new Promise(resolveResult=>{
 let stdout='',stderr='',finished=false;const child=spawn(command,args,{cwd:options.cwd,shell:false,windowsHide:true,env:options.env});
 const finish=(result:RunnerResult)=>{if(finished)return;finished=true;clearTimeout(timer);resolveResult(result)};
 const timer=setTimeout(()=>{child.kill('SIGKILL');finish({code:null,stdout:'',stderr:'',error:'MAEF 命令超时'});},options.timeout);
 child.stdout.on('data',chunk=>{stdout+=chunk.toString();if(Buffer.byteLength(stdout)>options.maxBuffer){child.kill('SIGKILL');finish({code:null,stdout:'',stderr:'',error:'MAEF 输出超过限制'});}});
 child.stderr.on('data',chunk=>{stderr+=chunk.toString();if(Buffer.byteLength(stderr)>64*1024){child.kill('SIGKILL');finish({code:null,stdout:'',stderr:'',error:'MAEF 错误输出超过限制'});}});
 child.on('error',error=>finish({code:null,stdout:'',stderr:'',error:error.message}));child.on('close',code=>finish({code,stdout,stderr}));
});
export class MaefAdapter {
 constructor(private executable=process.env.AECC_MAEF_BIN,private allowedRoots=(process.env.AECC_WORKSPACE_ROOTS??'').split(',').filter(Boolean).map(root=>resolve(root)),private runner:Runner=run,private timeout=MAX_TIMEOUT,private maxOutput=MAX_OUTPUT){}
 async recover(projectId:string,workspace:string):Promise<Recovery>{
 const fetchedAt=new Date().toISOString();const diagnostics:string[]=[];
 const base={projectId,workspace,fetchedAt,maefVersion:null as string|null,nativeExitCode:null as number|null,native:null as any,diagnostics};
 if(!this.executable)return {...base,adapterStatus:'not_configured',diagnostics:['未配置可信 MAEF 可执行文件']};
 if(!this.allowedRoots.length)return {...base,adapterStatus:'not_configured',diagnostics:['未配置允许的工作目录根路径']};
 try{
  const real=await realpath(workspace);const info=await stat(real);if(!info.isDirectory())throw Error('项目工作目录不是目录');
  const permitted=this.allowedRoots.some(root=>real===root||real.startsWith(root+sep));if(!permitted)throw Error('项目工作目录不在服务端允许范围内');
  if(!isAbsolute(this.executable))throw Error('MAEF 可执行文件必须使用绝对路径');const executable=await realpath(this.executable);const bin=await stat(executable);if(!bin.isFile())throw Error('MAEF 可执行路径不是文件');
  // Run from the trusted CLI directory, never from the consumer repository. Pass a
  // minimal environment so repository modules and service credentials cannot affect
  // Python/Node imports, Git, gh, or other child-process behavior.
  const processOptions={cwd:dirname(executable),timeout:this.timeout,env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8',LC_ALL:'C.UTF-8'}};
  const version=await this.runner(executable,['--version'],{...processOptions,maxBuffer:32*1024});if(version.code!==0)return {...base,workspace:real,adapterStatus:'unavailable',nativeExitCode:version.code,diagnostics:['MAEF 版本命令不可用']};
  const maefVersion=parseMaefVersion(version.stdout);if(!maefVersion)return {...base,workspace:real,adapterStatus:'incompatible',nativeExitCode:version.code,diagnostics:['MAEF 版本输出无法识别']};
  if(!SUPPORTED_MAEF_VERSIONS.has(maefVersion))return {...base,workspace:real,maefVersion,adapterStatus:'incompatible',diagnostics:[`未验证的 MAEF 版本：${maefVersion}`]};
  const result=await this.runner(executable,['progress','recover','--project',real,'--summary'],{...processOptions,maxBuffer:this.maxOutput});
  if(result.error)return {...base,workspace:real,maefVersion,nativeExitCode:result.code,adapterStatus:'unavailable',diagnostics:[result.error]};
  let native:any;try{native=JSON.parse(result.stdout)}catch{return {...base,workspace:real,maefVersion,nativeExitCode:result.code,adapterStatus:'incompatible',diagnostics:['MAEF 未返回有效 JSON']};}
  if(!native||typeof native!=='object'||Array.isArray(native)||typeof native.status!=='string'||typeof native.exit_code!=='number'||native.exit_code!==result.code)return {...base,workspace:real,maefVersion,nativeExitCode:result.code,native,adapterStatus:'incompatible',diagnostics:['MAEF 输出结构或退出码不兼容']};
  if(native.repository_root&&resolve(native.repository_root)!==real)return {...base,workspace:real,maefVersion,nativeExitCode:result.code,adapterStatus:'incompatible',diagnostics:['MAEF 返回的项目根目录身份不匹配']};
  if(result.code!==0)diagnostics.push('MAEF 返回原生诊断状态；请查看状态与问题详情');
  diagnostics.push('任务标题与描述不在 progress recover 原生字段中，此面板不会自行解析账本补充');
  return {...base,workspace:real,maefVersion,nativeExitCode:result.code,native,adapterStatus:result.code===0?'available':'diagnostic',diagnostics};
 }catch(error){return {...base,adapterStatus:'unavailable',diagnostics:[error instanceof Error?error.message:'工作目录读取失败']};}
 }
 async tasks(projectId:string,workspace:string,options:TaskQueryOptions={}):Promise<TaskQuery>{
  const fetchedAt=new Date().toISOString();const diagnostics:string[]=[];
  const queryOptions={limit:options.limit??50,offset:options.offset??0,evidenceLimit:options.evidenceLimit??50,maxBytes:options.maxBytes??1024*1024,taskId:options.taskId};
  const base={projectId,workspace,fetchedAt,maefVersion:null as string|null,nativeExitCode:null as number|null,native:null as any,diagnostics,querySchemaVersion:null as number|null,options:queryOptions};
  if(!Number.isInteger(queryOptions.limit)||queryOptions.limit<1||queryOptions.limit>100||!Number.isInteger(queryOptions.offset)||queryOptions.offset<0||queryOptions.offset>1_000_000||!Number.isInteger(queryOptions.evidenceLimit)||queryOptions.evidenceLimit<0||queryOptions.evidenceLimit>100||!Number.isInteger(queryOptions.maxBytes)||queryOptions.maxBytes<1024||queryOptions.maxBytes>4*1024*1024||queryOptions.taskId!==undefined&&(!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(queryOptions.taskId)))return {...base,adapterStatus:'incompatible',diagnostics:['MAEF 查询参数超出已验证范围']};
  if(!this.executable)return {...base,adapterStatus:'not_configured',diagnostics:['未配置可信 MAEF 可执行文件']};
  if(!this.allowedRoots.length)return {...base,adapterStatus:'not_configured',diagnostics:['未配置允许的工作目录根路径']};
  try{
   const real=await realpath(workspace);const info=await stat(real);if(!info.isDirectory())throw Error('项目工作目录不是目录');
   const permitted=this.allowedRoots.some(root=>real===root||real.startsWith(root+sep));if(!permitted)throw Error('项目工作目录不在服务端允许范围内');
   if(!isAbsolute(this.executable))throw Error('MAEF 可执行文件必须使用绝对路径');const executable=await realpath(this.executable);const bin=await stat(executable);if(!bin.isFile())throw Error('MAEF 可执行路径不是文件');
   const processOptions={cwd:dirname(executable),timeout:this.timeout,env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8',LC_ALL:'C.UTF-8'}};
   const version=await this.runner(executable,['--version'],{...processOptions,maxBuffer:32*1024});if(version.code!==0)return {...base,workspace:real,adapterStatus:'unavailable',nativeExitCode:version.code,diagnostics:['MAEF 版本命令不可用']};
   const maefVersion=parseMaefVersion(version.stdout);if(!maefVersion)return {...base,workspace:real,adapterStatus:'incompatible',nativeExitCode:version.code,diagnostics:['MAEF 版本输出无法识别']};
   if(!SUPPORTED_MAEF_VERSIONS.has(maefVersion))return {...base,workspace:real,maefVersion,adapterStatus:'incompatible',diagnostics:[`未验证的 MAEF 版本：${maefVersion}`]};
   const args=['progress','tasks','--project',real,'--format','json','--limit',String(queryOptions.limit),'--offset',String(queryOptions.offset),'--evidence-limit',String(queryOptions.evidenceLimit),'--max-bytes',String(queryOptions.maxBytes)];if(queryOptions.taskId)args.push('--task-id',queryOptions.taskId);
   const result=await this.runner(executable,args,{...processOptions,maxBuffer:this.maxOutput});if(result.error)return {...base,workspace:real,maefVersion,nativeExitCode:result.code,adapterStatus:'unavailable',diagnostics:[result.error]};
   let native:any;try{native=JSON.parse(result.stdout)}catch{return {...base,workspace:real,maefVersion,nativeExitCode:result.code,adapterStatus:'incompatible',diagnostics:['MAEF 未返回有效 JSON']};}
   if(!native||typeof native!=='object'||Array.isArray(native)||typeof native.status!=='string'||typeof native.exit_code!=='number'||native.exit_code!==result.code||!Array.isArray(native.tasks))return {...base,workspace:real,maefVersion,nativeExitCode:result.code,native,adapterStatus:'incompatible',diagnostics:['MAEF 任务查询输出结构或退出码不兼容']};
   if(native.query_schema_version!==1)return {...base,workspace:real,maefVersion,nativeExitCode:result.code,native,adapterStatus:'incompatible',diagnostics:[`不支持的 MAEF 任务查询契约版本：${String(native.query_schema_version??'未知')}`]};
   if(native.repository_root&&resolve(native.repository_root)!==real)return {...base,workspace:real,maefVersion,nativeExitCode:result.code,native,adapterStatus:'incompatible',diagnostics:['MAEF 返回的项目根目录身份不匹配']};
   if(result.code!==0||native.status!=='OK')diagnostics.push('MAEF 返回原生诊断状态；有效的任务与诊断内容已保留');
   return {...base,workspace:real,maefVersion,nativeExitCode:result.code,native,querySchemaVersion:native.query_schema_version,adapterStatus:result.code===0&&native.status==='OK'?'available':'diagnostic',diagnostics};
  }catch(error){return {...base,adapterStatus:'unavailable',diagnostics:[error instanceof Error?error.message:'工作目录读取失败']};}
 }
}
