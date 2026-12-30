import {randomBytes} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
// Generated only for this execution. Never print or persist the canary credential.
const canary=randomBytes(32).toString('hex');
const build=spawnSync('npm',['run','build'],{encoding:'utf8',env:{...process.env,GITHUB_TOKEN:canary},maxBuffer:10*1024*1024});
const logs=String(build.stdout??'')+String(build.stderr??'');
if(logs.includes(canary))throw Error('Credential canary found in build output');
if(build.status!==0){
  const redacted = logs.split(/\\r?\\n/)
    .filter(line => /error TS\\d+|error:|Found \\d+ errors?|failed|cannot|not assignable|rollup|vite/i.test(line))
    .map(line => line.replace(/(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/g, '[REDACTED]'));
  if(redacted.length)process.stderr.write(redacted.slice(-60).join('\\n')+'\\n');
  throw Error('Build failed; relevant redacted diagnostics are shown above');
}
async function walk(dir){for(const e of await readdir(dir,{withFileTypes:true})){const p=join(dir,e.name);if(e.isDirectory())await walk(p);else if((await readFile(p)).includes(Buffer.from(canary)))throw Error('Credential canary found in build artifact');}}
await walk('dist');
const tracked=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
const credentialPattern=new RegExp('(?:gh'+'[pousr]_[A-Za-z0-9]{30,}|github'+'_pat_[A-Za-z0-9_]{40,})');
for(const p of tracked){const data=await readFile(p,'utf8');if(data.includes(canary)||credentialPattern.test(data))throw Error('Potential credential found in tracked file; inspect locally without printing it');}
const history=execFileSync('git',['log','--all','-p','--format='],{encoding:'utf8',maxBuffer:30*1024*1024});
if(history.includes(canary)||credentialPattern.test(history))throw Error('Potential credential in Git history; inspect locally without printing it');
console.log('PASS: generated credential absent from build logs/artifacts/tracked files/history; no recognized GitHub credential patterns in tracked files/history.');
