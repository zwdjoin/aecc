import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, access, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const supervisor = fileURLToPath(new URL('./codex-supervisor.mjs', import.meta.url));

test('supervisor stops the execution group before an unrenewed lease expires', {timeout: 15000}, async () => {
  const dir = await mkdtemp(join(tmpdir(),'aecc-supervisor-'));
  const marker = join(dir,'late-write');
  const child = fork(supervisor, [], {detached:true,execArgv:[],stdio:['pipe','pipe','pipe','ipc']});
  child.stdout!.resume(); child.stderr!.resume(); child.stdin!.end();
  try {
    child.send({type:'start',executable:process.execPath,args:['-e',
      'process.on("SIGTERM", () => {}); setTimeout(() => require("node:fs").writeFileSync(process.argv[1], "late"), 4000)',marker],
      deadline:Date.now()+2500});
    await once(child,'close');
    await new Promise(resolve => setTimeout(resolve,3000));
    await assert.rejects(access(marker));
  } finally {
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      try { process.kill(-child.pid,'SIGKILL'); } catch { /* already stopped */ }
    }
    await rm(dir,{recursive:true,force:true});
  }
});

test('supervisor stops the execution group when the owner disconnects', {timeout: 10000}, async () => {
  const child = fork(supervisor, [], {detached:true,execArgv:[],stdio:['pipe','pipe','pipe','ipc']});
  child.stdout!.resume(); child.stderr!.resume(); child.stdin!.end();
  try {
    child.send({type:'start',executable:'/bin/sleep',args:['30'],deadline:Date.now()+30000});
    await new Promise(resolve => setTimeout(resolve,300));
    const exited = once(child,'exit');
    child.disconnect();
    await exited;
    assert.notEqual(child.exitCode,0);
  } finally {
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      try { process.kill(-child.pid,'SIGKILL'); } catch { /* already stopped */ }
    }
  }
});

test('supervisor accepts a renewed deadline beyond the original expiry', {timeout: 10000}, async () => {
  const child = fork(supervisor, [], {detached:true,execArgv:[],stdio:['pipe','pipe','pipe','ipc']});
  child.stdout!.resume(); child.stderr!.resume(); child.stdin!.end();
  try {
    const exited = once(child,'exit');
    child.send({type:'start',executable:'/bin/sleep',args:['3'],deadline:Date.now()+2500});
    await new Promise(resolve => setTimeout(resolve,500));
    child.send({type:'renew',deadline:Date.now()+6000});
    const [code,signal] = await exited;
    assert.equal(code,0);
    assert.equal(signal,null);
  } finally {
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      try { process.kill(-child.pid,'SIGKILL'); } catch { /* already stopped */ }
    }
  }
});
