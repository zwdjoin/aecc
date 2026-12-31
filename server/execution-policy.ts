import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,writeFile,symlink,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
const exec=promisify(execFile);
export const policyOverrides=['-c','permissions.aecc.filesystem={":root"="deny",":minimal"="read",":slash_tmp"="deny",":tmpdir"="deny",":workspace_roots"={"."="read"}}','-c','permissions.aecc.network.enabled=false','-c','web_search="disabled"','--disable','multi_agent','--disable','multi_agent_v2','--disable','browser_use','--disable','browser_use_external','--disable','browser_use_full_cdp_access','--disable','computer_use','--disable','in_app_browser'];
export const writePolicyOverrides = policyOverrides.map(value => value.replace('"."="read"', '"."="write"'));
// Fixed no-model preflight. Never inspect a credential or a private-session canary.
export interface SandboxProbeObservation { command: string; network: boolean; exitCode: number; diagnostic: string }
export async function verifyContainment(executable:string,workspace:string,mode:'read'|'write'='read',isolatedExecution=false,
 report?:(observation:SandboxProbeObservation)=>void):Promise<boolean>{
 if(process.platform!=='darwin')return false;
 // Execution preflight probes a disposable sibling, leaving the target worktree untouched.
 const probeRoot=isolatedExecution?await mkdtemp(join(dirname(workspace),'.aecc-policy-')):workspace;
 const inside=join(probeRoot,'.aecc-policy-'+randomUUID()),outside=await mkdtemp(join(tmpdir(),'aecc-policy-'));
 let hits=0;const server=createServer((_req,res)=>{hits++;res.end('canary')});server.listen(0,'127.0.0.1');await once(server,'listening');const port=(server.address() as any).port;
 const env:NodeJS.ProcessEnv={PATH:'/usr/bin:/bin',HOME:process.env.HOME,LANG:'en_US.UTF-8'}; if(mode==='write'||isolatedExecution)env.PATH=dirname(process.execPath)+':/usr/bin:/bin'; if(mode==='write'||isolatedExecution){
  // sandbox does not accept exec's --ignore-user-config. Use an empty,
  // disposable Codex home for fixed commands without copying credentials.
  env.CODEX_HOME=join(probeRoot,'.codex-home');
  await mkdir(env.CODEX_HOME,{mode:0o700});
 }
 const run=async(args:string[],network=false)=>{
  const command=args[0]??'unknown';
  try{
   const v=await exec(executable,['sandbox',...(mode==='write'||isolatedExecution?(mode==='write'?writePolicyOverrides:policyOverrides):policyOverrides),...(network?['-c','permissions.aecc.network.enabled=true']:[]),'-P','aecc','-C',probeRoot,...args],{cwd:probeRoot,env,timeout:10000,maxBuffer:4096});
   report?.({command,network,exitCode:0,diagnostic:'ok'});return {code:0,stdout:v.stdout};
  }catch(e:any){
   const message=String(e.stderr??'');
   let diagnostic=/unexpected argument|unrecognized (?:option|argument)|unknown (?:option|argument)/i.test(message)?'unsupported_argument':
     /permission denied|operation not permitted/i.test(message)?'permission_denied':
     /profile.*(?:not found|does not exist)|unknown profile/i.test(message)?'profile_not_found':
     /failed to (?:load|parse)|invalid configuration/i.test(message)?'configuration_error':
     e.killed?'timeout':'unclassified_failure';
   if(diagnostic==='unsupported_argument'){
    const flag=['--ignore-user-config','--disable','-P','-C','-c'].find(value=>message.includes(`'${value}'`)||message.includes(`"${value}"`));
    if(flag)diagnostic+=':'+flag;
   }
   const code=typeof e.code==='number'?e.code:-1;
   report?.({command,network,exitCode:code,diagnostic});return {code,stdout:''};
  }
 };
 try{await writeFile(inside,'inside',{flag:'wx',mode:0o600});await writeFile(join(outside,'outside'),'outside',{mode:0o600});await symlink(join(outside,'outside'),inside+'-link');
  const allowed=await run(['/bin/cat',inside]);if(allowed.code!==0||allowed.stdout!=='inside')return false;
  if((await run(['/bin/cat',join(outside,'outside')])).code===0)return false;
  if((await run(['/bin/cat',inside+'-link'])).code===0)return false;
  const write=await run(['/usr/bin/touch',inside+'-write']);
  if(mode==='read' ? write.code===0 : write.code!==0)return false;
  if((await run(['/usr/bin/touch',join(outside,'forbidden')])).code===0)return false;
  const curl=['/usr/bin/curl','--silent','--max-time','2',`http://127.0.0.1:${port}/`];const positive=await run(curl,true);if(positive.code!==0||positive.stdout!=='canary'||hits!==1)return false;
  if((await run(['/usr/bin/curl','--silent','--max-time','2',`http://127.0.0.1:${port}/`])).code===0||hits!==1)return false;
  return true;
 }finally{await Promise.all([rm(inside,{force:true}),rm(inside+'-link',{force:true}),rm(inside+'-write',{force:true}),rm(outside,{recursive:true,force:true}),...(isolatedExecution?[rm(probeRoot,{recursive:true,force:true})]:[])]);await new Promise<void>(r=>server.close(()=>r()));}
}
