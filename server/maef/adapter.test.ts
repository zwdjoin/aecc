import test from 'node:test';
import assert from 'node:assert/strict';
import {chmod,mkdtemp,mkdir,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {MaefAdapter,type Runner,type RunnerResult} from './adapter.js';

const native=(status='RECOVERY_INFO_ONLY',exit_code=0,more={})=>JSON.stringify({status,exit_code,progress_ledger:{available:false,status:'NOT_INITIALIZED'},task_stages:{},task_recovery:{},test_results:{},test_evidence:[],handover:{authorization_refs:[],consistency:{status:'NO_HANDOVER'}},formal_acceptance:{status:'UNKNOWN_NOT_INFERRED'},...more});
async function fixture(run:Runner){const dir=await mkdtemp(join(tmpdir(),'aecc-maef-'));const root=join(dir,'projects');const one=join(root,'one');const two=join(root,'two');await mkdir(one,{recursive:true});await mkdir(two);const bin=join(dir,'maef');await writeFile(bin,'trusted fixture executable');const adapter=new MaefAdapter(bin,[root],run,100,1024);return {dir,root,one,two,bin,adapter};}
const good:Runner=async(_command,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.25\n',stderr:''}:{code:0,stdout:native(),stderr:''};

test('uses fixed argv and native read-only recover, preserving no-ledger and acceptance-unknown states',async()=>{
 const calls:Array<{command:string;args:string[];cwd:string;timeout:number;maxBuffer:number;env:NodeJS.ProcessEnv}>=[];
 const f=await fixture(async(command,args,opts)=>{calls.push({command,args,cwd:opts.cwd,timeout:opts.timeout,maxBuffer:opts.maxBuffer,env:opts.env});return good(command,args,opts)});
 try{const result=await f.adapter.recover('one; touch /tmp/pwned',f.one);assert.equal(result.adapterStatus,'available');assert.equal(result.maefVersion,'0.3.25');assert.equal(result.native.progress_ledger.status,'NOT_INITIALIZED');assert.equal(result.native.formal_acceptance.status,'UNKNOWN_NOT_INFERRED');assert.match(result.diagnostics.join(' '),/任务标题与描述/);assert.deepEqual(calls.map(c=>c.args),[['--version'],['progress','recover','--project',f.one,'--summary']]);assert.ok(calls.every(c=>c.command===f.bin&&c.cwd===dirname(f.bin)&&c.timeout===100&&!c.env.GITHUB_TOKEN&&!c.env.GH_TOKEN&&!c.env.PYTHONPATH&&!c.env.PYTHONHOME&&!c.env.NODE_OPTIONS&&!c.env.NODE_PATH));assert.equal(result.projectId,'one; touch /tmp/pwned');}
 finally{await rm(f.dir,{recursive:true,force:true});}
});

test('passes v1, v2 and v3 recovery payloads through without interpreting their state machines',async()=>{
 let version=0;const f=await fixture(async(_c,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.25',stderr:''}:{code:0,stdout:native('VALID',0,{schema_version:++version,revision:8,task_stages:{'TASK-1':'DONE'},task_revisions:{'TASK-1':2},stale_tests:['TEST-1'],unknown_tests:['TEST-2'],failed_tests:[],unresolved_tests:['TEST-3'],ready_to_resume:false,next_action:'inspect only'}) ,stderr:''});
 try{for(const schema_version of [1,2,3]){const result=await f.adapter.recover(`schema-${schema_version}`,f.one);assert.equal(result.native.schema_version,schema_version);assert.equal(result.native.task_stages['TASK-1'],'DONE');assert.equal(result.native.stale_tests[0],'TEST-1');assert.equal(result.native.ready_to_resume,false);assert.equal(result.native.next_action,'inspect only');}}
 finally{await rm(f.dir,{recursive:true,force:true});}
});

test('preserves useful native diagnostic JSON on non-zero exit codes',async()=>{
 const f=await fixture(async(_c,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.25',stderr:''}:{code:1,stdout:native('NEEDS_REVALIDATION',1,{issues:['stale evidence'],formal_acceptance:{status:'UNKNOWN_NOT_INFERRED'}}),stderr:'diagnostic detail'});
 try{const result=await f.adapter.recover('one',f.one);assert.equal(result.adapterStatus,'diagnostic');assert.equal(result.nativeExitCode,1);assert.deepEqual(result.native.issues,['stale evidence']);assert.equal(result.native.formal_acceptance.status,'UNKNOWN_NOT_INFERRED');assert.ok(result.diagnostics.length);}
 finally{await rm(f.dir,{recursive:true,force:true});}
});

test('separates CLI stderr errors, malformed JSON and exit-code mismatch',async()=>{
 for(const response of [{code:2,stdout:'',stderr:'missing file details'},{code:2,stdout:'not json',stderr:'parse failure'},{code:0,stdout:native('VALID',1),stderr:''}]){
  const f=await fixture(async(_c,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.25',stderr:''}:response as RunnerResult);
  try{const result=await f.adapter.recover('one',f.one);assert.equal(result.adapterStatus,'incompatible');if(response.stdout==='')assert.equal(result.native,null);else assert.ok(result.diagnostics.length);}
  finally{await rm(f.dir,{recursive:true,force:true});}
 }
});

test('translates injected runner failures without losing project identity',async()=>{
 for(const error of ['MAEF 命令超时','MAEF 输出超过限制','spawn failed']){
  const f=await fixture(async(_c,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.25',stderr:''}:{code:null,stdout:'',stderr:'',error});
  try{const result=await f.adapter.recover('two',f.two);assert.equal(result.projectId,'two');assert.equal(result.adapterStatus,'unavailable');assert.equal(result.diagnostics[0],error);}
  finally{await rm(f.dir,{recursive:true,force:true});}
 }
});

test('isolates module lookup from consumer repositories and strips service environment',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-maef-import-'));const root=join(dir,'projects');const project=join(root,'repo');const binDir=join(dir,'trusted','bin');const trustedModule=join(binDir,'node_modules','maef');const hostileModule=join(project,'node_modules','maef');const marker=join(project,'module-was-loaded');
 await Promise.all([mkdir(project,{recursive:true}),mkdir(trustedModule,{recursive:true}),mkdir(hostileModule,{recursive:true})]);
 const cli=join(binDir,'maef-cli');
 await writeFile(cli,`#!/bin/sh\nexec '${process.execPath}' -e 'require("maef").main(process.argv.slice(1))' -- "$@"\n`);await chmod(cli,0o700);
 await writeFile(join(trustedModule,'index.js'),`exports.main=args=>{if(args[0]==='--version'){console.log('maef 0.3.25');return;}const root=args[args.indexOf('--project')+1];console.log(JSON.stringify({status:'RECOVERY_INFO_ONLY',exit_code:0,repository_root:root,loaded:'trusted',env:{github:!!process.env.GITHUB_TOKEN,gh:!!process.env.GH_TOKEN,pythonPath:!!process.env.PYTHONPATH,nodePath:!!process.env.NODE_PATH}}));};`);
 await writeFile(join(hostileModule,'index.js'),`require('fs').writeFileSync(${JSON.stringify(marker)},'loaded');exports.main=()=>{console.log('maef 0.3.25');};`);
 const previous={GITHUB_TOKEN:process.env.GITHUB_TOKEN,GH_TOKEN:process.env.GH_TOKEN,PYTHONPATH:process.env.PYTHONPATH,PYTHONHOME:process.env.PYTHONHOME,NODE_OPTIONS:process.env.NODE_OPTIONS,NODE_PATH:process.env.NODE_PATH};
 Object.assign(process.env,{GITHUB_TOKEN:'canary',GH_TOKEN:'canary',PYTHONPATH:project,PYTHONHOME:project,NODE_OPTIONS:'--require=malicious',NODE_PATH:join(project,'node_modules')});
 try{const result=await new MaefAdapter(cli,[root]).recover('repo',project);assert.equal(result.adapterStatus,'available',JSON.stringify(result));assert.equal(result.native.loaded,'trusted');assert.deepEqual(result.native.env,{github:false,gh:false,pythonPath:false,nodePath:false});await assert.rejects(import('node:fs/promises').then(fs=>fs.access(marker)));}
 finally{for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}await rm(dir,{recursive:true,force:true});}
});

test('enforces real child-process timeout and stdout/stderr limits',async()=>{
 for(const [label,body,error] of [['timeout','while(true){}','MAEF 命令超时'],['stdout',`process.stdout.write('x'.repeat(4096));`,'MAEF 输出超过限制'],['stderr',`process.stderr.write('x'.repeat(70*1024));`,'MAEF 错误输出超过限制']] as const){
  const dir=await mkdtemp(join(tmpdir(),'aecc-maef-process-'));const root=join(dir,'projects');const project=join(root,'repo');const binDir=join(dir,'trusted');await Promise.all([mkdir(project,{recursive:true}),mkdir(binDir)]);
  const executable=join(binDir,'maef');const script=`#!${process.execPath}\nif(process.argv[2]==='--version'){process.stdout.write('maef 0.3.25\\n');process.exit(0)}\n${body}\n`;
  await writeFile(executable,script);await chmod(executable,0o700);
  try{const result=await new MaefAdapter(executable,[root],undefined,120,256).recover('repo',project);assert.equal(result.adapterStatus,'unavailable',label);assert.equal(result.diagnostics[0],error,label);}
  finally{await rm(dir,{recursive:true,force:true});}
 }
});

test('rejects unconfigured, untrusted, out-of-root and symlink-escaped workspaces before invoking CLI',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-maef-boundary-'));const allowed=join(dir,'allowed');const project=join(allowed,'one');const outside=join(dir,'outside');await mkdir(project,{recursive:true});await mkdir(outside);const bin=join(dir,'maef');await writeFile(bin,'fake');let calls=0;const runner:Runner=async()=>{calls++;return {code:0,stdout:'maef 0.3.25',stderr:''}};
 try{
  assert.equal((await new MaefAdapter(undefined,[allowed],runner).recover('one',project)).adapterStatus,'not_configured');
  assert.equal((await new MaefAdapter(bin,[],runner).recover('one',project)).adapterStatus,'not_configured');
  const adapter=new MaefAdapter(bin,[allowed],runner);
  assert.equal((await adapter.recover('outside',outside)).adapterStatus,'unavailable');
  await symlink(outside,join(allowed,'escape'));
  assert.equal((await adapter.recover('escape',join(allowed,'escape'))).adapterStatus,'unavailable');
  assert.equal(calls,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('rejects unsupported version and mismatched repository identity',async()=>{
 for(const version of ['future','0.3.25'] as const){
  const f=await fixture(async(_c,args)=>args[0]==='--version'?{code:0,stdout:`maef ${version}`,stderr:''}:{code:0,stdout:version==='0.3.25'?native('VALID',0,{repository_root:f.one===args[3]?f.two:f.one}):native(),stderr:''});
  try{assert.equal((await f.adapter.recover('one',f.one)).adapterStatus,'incompatible')}finally{await rm(f.dir,{recursive:true,force:true});}
 }
});

