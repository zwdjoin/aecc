import test from 'node:test';
import assert from 'node:assert/strict';
import {realpath,chmod,mkdtemp,mkdir,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {MaefAdapter,type Runner,type RunnerResult} from './adapter.js';

const native=(status='RECOVERY_INFO_ONLY',exit_code=0,more={})=>JSON.stringify({status,exit_code,progress_ledger:{available:false,status:'NOT_INITIALIZED'},task_stages:{},task_recovery:{},test_results:{},test_evidence:[],handover:{authorization_refs:[],consistency:{status:'NO_HANDOVER'}},formal_acceptance:{status:'UNKNOWN_NOT_INFERRED'},...more});
const tasksNative=(status='OK',exit_code=0,more={})=>JSON.stringify({query_schema_version:1,status,exit_code,ledger_schema_version:3,ledger_revision:9,tasks:[{task_id:'TASK-1',title:'real task',description:{value:null,state:'NOT_PROVIDED_BY_LEDGER_SCHEMA'},stage:'VERIFYING',dependencies:['TASK-0'],change_references:[{change_id:'CHG-1'}],required_test_ids:['TEST-1'],test_evidence:[{test_id:'TEST-1',applicability_status:'CURRENT'}]}],pagination:{offset:0,limit:10,total:1,returned:1,next_offset:null},diagnostics:[],...more});
async function fixture(run:Runner){const dir=await realpath(await mkdtemp(join(tmpdir(),'aecc-maef-')));const root=join(dir,'projects');const one=join(root,'one');const two=join(root,'two');await mkdir(one,{recursive:true});await mkdir(two);const bin=join(dir,'maef');await writeFile(bin,'trusted fixture executable');const adapter=new MaefAdapter(bin,[root],run,100,1024);return {dir,root,one,two,bin,adapter};}
const good:Runner=async(_command,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.28\n',stderr:''}:{code:0,stdout:native(),stderr:''};

test('uses fixed argv and native read-only recover, preserving no-ledger and acceptance-unknown states',async()=>{
 const calls:Array<{command:string;args:string[];cwd:string;timeout:number;maxBuffer:number;env:NodeJS.ProcessEnv}>=[];
 const f=await fixture(async(command,args,opts)=>{calls.push({command,args,cwd:opts.cwd,timeout:opts.timeout,maxBuffer:opts.maxBuffer,env:opts.env});return good(command,args,opts)});
 try{const result=await f.adapter.recover('one; touch /tmp/pwned',f.one);assert.equal(result.adapterStatus,'available');assert.equal(result.maefVersion,'0.3.28');assert.equal(result.native.progress_ledger.status,'NOT_INITIALIZED');assert.equal(result.native.formal_acceptance.status,'UNKNOWN_NOT_INFERRED');assert.match(result.diagnostics.join(' '),/任务标题与描述/);assert.deepEqual(calls.map(c=>c.args),[['--version'],['progress','recover','--project',f.one,'--summary']]);assert.ok(calls.every(c=>c.command===f.bin&&c.cwd===dirname(f.bin)&&c.timeout===100&&!c.env.GITHUB_TOKEN&&!c.env.GH_TOKEN&&!c.env.PYTHONPATH&&!c.env.PYTHONHOME&&!c.env.NODE_OPTIONS&&!c.env.NODE_PATH));assert.equal(result.projectId,'one; touch /tmp/pwned');}
 finally{await rm(f.dir,{recursive:true,force:true});}
});

test('passes v1, v2 and v3 recovery payloads through without interpreting their state machines',async()=>{
 let version=0;const f=await fixture(async(_c,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.28',stderr:''}:{code:0,stdout:native('VALID',0,{schema_version:++version,revision:8,task_stages:{'TASK-1':'DONE'},task_revisions:{'TASK-1':2},stale_tests:['TEST-1'],unknown_tests:['TEST-2'],failed_tests:[],unresolved_tests:['TEST-3'],ready_to_resume:false,next_action:'inspect only'}) ,stderr:''});
 try{for(const schema_version of [1,2,3]){const result=await f.adapter.recover(`schema-${schema_version}`,f.one);assert.equal(result.native.schema_version,schema_version);assert.equal(result.native.task_stages['TASK-1'],'DONE');assert.equal(result.native.stale_tests[0],'TEST-1');assert.equal(result.native.ready_to_resume,false);assert.equal(result.native.next_action,'inspect only');}}
 finally{await rm(f.dir,{recursive:true,force:true});}
});

test('preserves useful native diagnostic JSON on non-zero exit codes',async()=>{
 const f=await fixture(async(_c,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.28',stderr:''}:{code:1,stdout:native('NEEDS_REVALIDATION',1,{issues:['stale evidence'],formal_acceptance:{status:'UNKNOWN_NOT_INFERRED'}}),stderr:'diagnostic detail'});
 try{const result=await f.adapter.recover('one',f.one);assert.equal(result.adapterStatus,'diagnostic');assert.equal(result.nativeExitCode,1);assert.deepEqual(result.native.issues,['stale evidence']);assert.equal(result.native.formal_acceptance.status,'UNKNOWN_NOT_INFERRED');assert.ok(result.diagnostics.length);}
 finally{await rm(f.dir,{recursive:true,force:true});}
});

test('separates CLI stderr errors, malformed JSON and exit-code mismatch',async()=>{
 for(const response of [{code:2,stdout:'',stderr:'missing file details'},{code:2,stdout:'not json',stderr:'parse failure'},{code:0,stdout:native('VALID',1),stderr:''}]){
  const f=await fixture(async(_c,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.28',stderr:''}:response as RunnerResult);
  try{const result=await f.adapter.recover('one',f.one);assert.equal(result.adapterStatus,'incompatible');if(response.stdout==='')assert.equal(result.native,null);else assert.ok(result.diagnostics.length);}
  finally{await rm(f.dir,{recursive:true,force:true});}
 }
});

test('translates injected runner failures without losing project identity',async()=>{
 for(const error of ['MAEF 命令超时','MAEF 输出超过限制','spawn failed']){
  const f=await fixture(async(_c,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.28',stderr:''}:{code:null,stdout:'',stderr:'',error});
  try{const result=await f.adapter.recover('two',f.two);assert.equal(result.projectId,'two');assert.equal(result.adapterStatus,'unavailable');assert.equal(result.diagnostics[0],error);}
  finally{await rm(f.dir,{recursive:true,force:true});}
 }
});

test('isolates module lookup from consumer repositories and strips service environment',async()=>{
 const dir=await realpath(await mkdtemp(join(tmpdir(),'aecc-maef-import-')));const root=join(dir,'projects');const project=join(root,'repo');const binDir=join(dir,'trusted','bin');const trustedModule=join(binDir,'node_modules','maef');const hostileModule=join(project,'node_modules','maef');const marker=join(project,'module-was-loaded');
 await Promise.all([mkdir(project,{recursive:true}),mkdir(trustedModule,{recursive:true}),mkdir(hostileModule,{recursive:true})]);
 const cli=join(binDir,'maef-cli');
 await writeFile(cli,`#!/bin/sh\nexec '${process.execPath}' -e 'require("maef").main(process.argv.slice(1))' -- "$@"\n`);await chmod(cli,0o700);
 await writeFile(join(trustedModule,'index.js'),`exports.main=args=>{if(args[0]==='--version'){console.log('maef 0.3.28');return;}const root=args[args.indexOf('--project')+1];console.log(JSON.stringify({status:'RECOVERY_INFO_ONLY',exit_code:0,repository_root:root,loaded:'trusted',env:{github:!!process.env.GITHUB_TOKEN,gh:!!process.env.GH_TOKEN,pythonPath:!!process.env.PYTHONPATH,nodePath:!!process.env.NODE_PATH}}));};`);
 await writeFile(join(hostileModule,'index.js'),`require('fs').writeFileSync(${JSON.stringify(marker)},'loaded');exports.main=()=>{console.log('maef 0.3.28');};`);
 const previous={GITHUB_TOKEN:process.env.GITHUB_TOKEN,GH_TOKEN:process.env.GH_TOKEN,PYTHONPATH:process.env.PYTHONPATH,PYTHONHOME:process.env.PYTHONHOME,NODE_OPTIONS:process.env.NODE_OPTIONS,NODE_PATH:process.env.NODE_PATH};
 Object.assign(process.env,{GITHUB_TOKEN:'canary',GH_TOKEN:'canary',PYTHONPATH:project,PYTHONHOME:project,NODE_OPTIONS:'--require=malicious',NODE_PATH:join(project,'node_modules')});
 try{const result=await new MaefAdapter(cli,[root]).recover('repo',project);assert.equal(result.adapterStatus,'available',JSON.stringify(result));assert.equal(result.native.loaded,'trusted');assert.deepEqual(result.native.env,{github:false,gh:false,pythonPath:false,nodePath:false});await assert.rejects(import('node:fs/promises').then(fs=>fs.access(marker)));}
 finally{for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}await rm(dir,{recursive:true,force:true});}
});

test('enforces real child-process timeout and stdout/stderr limits',async()=>{
 for(const [label,body,error] of [['timeout','while(true){}','MAEF 命令超时'],['stdout',`process.stdout.write('x'.repeat(4096));`,'MAEF 输出超过限制'],['stderr',`process.stderr.write('x'.repeat(70*1024));`,'MAEF 错误输出超过限制']] as const){
  const dir=await realpath(await mkdtemp(join(tmpdir(),'aecc-maef-process-')));const root=join(dir,'projects');const project=join(root,'repo');const binDir=join(dir,'trusted');await Promise.all([mkdir(project,{recursive:true}),mkdir(binDir)]);
  const executable=join(binDir,'maef');const script=`#!${process.execPath}\nif(process.argv[2]==='--version'){process.stdout.write('maef 0.3.28\\n');process.exit(0)}\n${body}\n`;
  await writeFile(executable,script);await chmod(executable,0o700);
  try{const result=await new MaefAdapter(executable,[root],undefined,1500,256).recover('repo',project);assert.equal(result.adapterStatus,'unavailable',label);assert.equal(result.diagnostics[0],error,label);}
  finally{await rm(dir,{recursive:true,force:true});}
 }
});

test('rejects unconfigured, untrusted, out-of-root and symlink-escaped workspaces before invoking CLI',async()=>{
 const dir=await realpath(await mkdtemp(join(tmpdir(),'aecc-maef-boundary-')));const allowed=join(dir,'allowed');const project=join(allowed,'one');const outside=join(dir,'outside');await mkdir(project,{recursive:true});await mkdir(outside);const bin=join(dir,'maef');await writeFile(bin,'fake');let calls=0;const runner:Runner=async()=>{calls++;return {code:0,stdout:'maef 0.3.28',stderr:''}};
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
 for(const version of ['future','0.3.28'] as const){
  const f=await fixture(async(_c,args)=>args[0]==='--version'?{code:0,stdout:`maef ${version}`,stderr:''}:{code:0,stdout:version==='0.3.28'?native('VALID',0,{repository_root:f.one===args[3]?f.two:f.one}):native(),stderr:''});
  try{assert.equal((await f.adapter.recover('one',f.one)).adapterStatus,'incompatible')}finally{await rm(f.dir,{recursive:true,force:true});}
 }
});

test('structured task query preserves current task fields, evidence and bounded pagination argv',async()=>{
 const calls:string[][]=[];const f=await fixture(async(_command,args)=>{if(args[0]==='--version')return {code:0,stdout:'maef 0.3.28',stderr:''};calls.push(args);return {code:0,stdout:tasksNative(),stderr:''}});
 try{const result=await f.adapter.tasks('one',f.one,{limit:10,offset:20,evidenceLimit:7,maxBytes:4096});assert.equal(result.adapterStatus,'available');assert.equal(result.querySchemaVersion,1);assert.equal(result.native.ledger_schema_version,3);assert.equal(result.native.tasks[0].title,'real task');assert.deepEqual(result.native.tasks[0].dependencies,['TASK-0']);assert.equal(result.native.tasks[0].test_evidence[0].applicability_status,'CURRENT');assert.deepEqual(calls[0],['progress','tasks','--project',f.one,'--format','json','--limit','10','--offset','20','--evidence-limit','7','--max-bytes','4096']);}
 finally{await rm(f.dir,{recursive:true,force:true});}
});

test('supports the explicitly validated MAEF 0.5.14 read-only Task and Recovery contracts',async()=>{
 const f=await fixture(async(_command,args)=>{
  if(args[0]==='--version')return {code:0,stdout:'maef 0.5.14\n',stderr:''};
  if(args[0]==='progress'&&args[1]==='tasks')return {code:0,stdout:tasksNative('OK',0,{repository_root:f.one}),stderr:''};
  return {code:1,stdout:native('NEEDS_REVALIDATION',1,{repository_root:f.one}),stderr:'historical evidence requires revalidation'};
 });
 try{
  const tasks=await f.adapter.tasks('aecc',f.one,{taskId:'TASK-1'});
  assert.equal(tasks.adapterStatus,'available');assert.equal(tasks.maefVersion,'0.5.14');assert.equal(tasks.querySchemaVersion,1);assert.equal(tasks.native.repository_root,f.one);
  const recovery=await f.adapter.recover('aecc',f.one);
  assert.equal(recovery.adapterStatus,'diagnostic');assert.equal(recovery.maefVersion,'0.5.14');assert.equal(recovery.native.status,'NEEDS_REVALIDATION');
 }finally{await rm(f.dir,{recursive:true,force:true});}
});

test('keeps unvalidated MAEF releases and suffixed versions fail-closed for Task and Recovery',async()=>{
 for(const version of ['0.5.13','0.5.15','0.172.0-alpha.2','0.5.14-alpha.1','0.5.14garbage']){
  const f=await fixture(async(_command,args)=>args[0]==='--version'?{code:0,stdout:`maef ${version}\n`,stderr:''}:{code:0,stdout:tasksNative(),stderr:''});
  try{
   assert.equal((await f.adapter.tasks('aecc',f.one)).adapterStatus,'incompatible',`Task accepted ${version}`);
   assert.equal((await f.adapter.recover('aecc',f.one)).adapterStatus,'incompatible',`Recovery accepted ${version}`);
  }finally{await rm(f.dir,{recursive:true,force:true});}
 }
});

test('valid task diagnostic JSON with nonzero exit remains diagnostic and retains tasks',async()=>{
 const f=await fixture(async(_command,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.28',stderr:''}:{code:1,stdout:tasksNative('OK_WITH_VALIDATION_ISSUES',1,{diagnostics:['historical evidence warning']}),stderr:'MAEF warning'});
 try{const result=await f.adapter.tasks('one',f.one);assert.equal(result.adapterStatus,'diagnostic');assert.equal(result.nativeExitCode,1);assert.equal(result.native.tasks[0].title,'real task');assert.match(result.diagnostics.join(' '),/原生诊断/);}
 finally{await rm(f.dir,{recursive:true,force:true});}
});

test('task query distinguishes empty, no-ledger, invalid contract, unsupported schema and truncation status',async()=>{
 for(const payload of [tasksNative('EMPTY',1,{tasks:[]}),tasksNative('NO_LEDGER',1,{tasks:[],ledger_schema_version:null}),tasksNative('OUTPUT_LIMIT',1,{tasks:[],required_bytes:9000}),tasksNative('INVALID',2,{tasks:[],diagnostics:['bad ledger']}),tasksNative('OK',0,{query_schema_version:2})]){
  const f=await fixture(async(_command,args)=>args[0]==='--version'?{code:0,stdout:'maef 0.3.28',stderr:''}:{code:payload.includes('"query_schema_version":2')?0:payload.includes('"status":"INVALID"')?2:1,stdout:payload,stderr:''});
  try{const result=await f.adapter.tasks('one',f.one);assert.ok(['diagnostic','incompatible'].includes(result.adapterStatus));if(payload.includes('OUTPUT_LIMIT'))assert.equal(result.native.status,'OUTPUT_LIMIT');if(payload.includes('"query_schema_version":2'))assert.equal(result.adapterStatus,'incompatible');}
  finally{await rm(f.dir,{recursive:true,force:true});}
 }
});

test('task query rejects out-of-contract bounds without invoking CLI',async()=>{
 let calls=0;const f=await fixture(async()=>{calls++;return {code:0,stdout:'',stderr:''}});
 try{for(const options of [{limit:101},{taskId:'TASK-1;echo-bad'}]){const result=await f.adapter.tasks('one',f.one,options);assert.equal(result.adapterStatus,'incompatible');}assert.equal(calls,0);}
 finally{await rm(f.dir,{recursive:true,force:true});}
});

test('task query reports missing CLI, unsupported versions, malformed JSON and runner limits',async()=>{
 const cases:Array<{version:RunnerResult;query:RunnerResult;expected:string}>=[
  {version:{code:127,stdout:'',stderr:'missing'},query:{code:null,stdout:'',stderr:''},expected:'unavailable'},
  {version:{code:0,stdout:'maef 0.3.29',stderr:''},query:{code:0,stdout:tasksNative(),stderr:''},expected:'incompatible'},
  {version:{code:0,stdout:'maef 0.3.28',stderr:''},query:{code:0,stdout:'not json',stderr:''},expected:'incompatible'},
  {version:{code:0,stdout:'maef 0.3.28',stderr:''},query:{code:null,stdout:'',stderr:'',error:'MAEF 输出超过限制'},expected:'unavailable'},
 ];
 for(const item of cases){const f=await fixture(async(_command,args)=>args[0]==='--version'?item.version:item.query);try{const result=await f.adapter.tasks('one',f.one);assert.equal(result.adapterStatus,item.expected);}finally{await rm(f.dir,{recursive:true,force:true});}}
});

