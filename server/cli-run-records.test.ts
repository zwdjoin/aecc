import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CoreDatabase } from './core-database.js';
import { localProcessPrincipal } from './local-cli-core.js';

const json = (extra: Record<string, unknown> = {}) => ({ schema_version: 1, ...extra });
function fixture() {
  const directory = mkdtempSync(join(process.cwd(), '.aecc-planning-test-'));
  const data = join(directory, 'data');
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/maef/i.test(key) && !['AECC_API_URL', 'AECC_TRUSTED_API_ORIGIN', 'AECC_WORKSPACE_ROOTS'].includes(key)));
  env.AECC_DATA_DIR = data;
  env.PATH = `${dirname(process.execPath)}:/usr/bin:/bin`;
  let inputNo = 0;
  return { directory, data, env,
    input(value: unknown) { const path = join(directory, `input-${inputNo++}.json`); writeFileSync(path, JSON.stringify(value), {mode: 0o600}); return path; },
    close() { rmSync(directory, {recursive: true, force: true}); }
  };
}
async function cli(f: ReturnType<typeof fixture>, args: string[]) {
  return new Promise<{code: number | null; stdout: string; stderr: string}>((resolve, reject) => {
    const child = spawn(process.execPath, ['bin/aecc.js', ...args, '--json'], {cwd: process.cwd(), env: f.env});
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => stdout += chunk); child.stderr.on('data', chunk => stderr += chunk);
    child.once('error', reject); child.once('close', code => resolve({code, stdout, stderr}));
  });
}
async function success(f: ReturnType<typeof fixture>, args: string[]) {
  const result = await cli(f, args);
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout);
}
test('no-MAEF CLI creates immutable-plan Run records, cancels before dispatch and preserves history across restarts', async () => {
 const f = fixture();
 try {
  const absent = spawnSync('/bin/sh', ['-c','command -v maef'],{env:f.env}); assert.ok(absent.status===1||absent.status===127); assert.equal(absent.stdout.toString().trim(),'');
  const project=await success(f,['project','create','Run fixture','owner/run-fixture']); const common=['--project',project.id];
  const task=await success(f,['task','create',...common,'--input',f.input({title:'Run record only',description:'No Provider execution',workType:'engineering',priority:'normal',scope:json(),definitionOfDone:json(),acceptanceCriteria:json()})]);
  const plan=await success(f,['plan','create',...common,'--input',f.input({taskId:task.id,taskVersionId:task.currentVersionId,permissions:json(),budget:json(),context:json(),idempotencyKey:'plan-1'})]);
  const input=f.input({planId:plan.id,idempotencyKey:'run-1'});
  const run=await success(f,['run','create',...common,'--input',input]); assert.equal(run.status,'created'); assert.equal(run.attemptCount,0);
  assert.deepEqual(await success(f,['run','create',...common,'--input',input]),run);
  const cancelInput=f.input({expectedVersion:run.aggregateVersion,reason:'Human stops before any dispatch',idempotencyKey:'cancel-1'});
  const cancel=['run','cancel',run.id,...common,'--input',cancelInput]; assert.equal((await cli(f,cancel)).code,2);
  const cancelled=await success(f,[...cancel,'--confirm']); assert.equal(cancelled.status,'cancelled');
  assert.deepEqual(await success(f,[...cancel,'--confirm']),cancelled);
  assert.equal((await success(f,['run','show',run.id,...common])).status,'cancelled');
  assert.equal((await success(f,['run','attempts',run.id,...common])).total,0);
  const transitions=await success(f,['run','transitions',run.id,...common]); assert.equal(transitions.total,1); assert.equal(transitions.items[0].actorId,localProcessPrincipal().id);
  assert.equal((await cli(f,['attempt','events',run.id,'missing',...common])).code,5);
  assert.notEqual((await cli(f,['run','cancel',run.id,...common,'--confirm','--input',f.input({expectedVersion:cancelled.aggregateVersion,reason:'Cannot change terminal record',idempotencyKey:'cancel-2'})])).code,0);
  assert.equal((await cli(f,['run','prepare',run.id,...common,'--input',f.input({})])).code,2);
  const other=await success(f,['project','create','Other','owner/run-other']);
  assert.notEqual((await cli(f,['run','create','--project',other.id,'--input',input])).code,0);
  assert.equal((await cli(f,['run','transitions',run.id,'--project',other.id])).code,5);
  const otherPlan=await success(f,['plan','create',...common,'--input',f.input({taskId:task.id,taskVersionId:task.currentVersionId,permissions:json(),budget:json(),context:json(),idempotencyKey:'plan-unknown-fixture'})]);
  const unknown=await success(f,['run','create',...common,'--input',f.input({planId:otherPlan.id,idempotencyKey:'unknown-fixture'})]);
  const stateFixture=new CoreDatabase(join(f.data,'core.sqlite'));
  try { stateFixture.transaction(db=>db.prepare("UPDATE execution_runs SET status='unknown' WHERE id=?").run(unknown.id)); } finally {stateFixture.close();}
  assert.notEqual((await cli(f,['run','cancel',unknown.id,...common,'--confirm','--input',f.input({expectedVersion:unknown.aggregateVersion,reason:'Unknown outcome cannot be blindly cancelled',idempotencyKey:'unknown-cancel'})])).code,0);
  assert.equal((await success(f,['run','show',unknown.id,...common])).status,'unknown');
  const db=new CoreDatabase(join(f.data,'core.sqlite'));
  try { db.transaction(db=>db.prepare("UPDATE policy_grants SET status='revoked', revoked_at=?, revoked_by=?,revocation_reason='test',version=version+1 WHERE permission='run:write'").run(new Date().toISOString(),localProcessPrincipal().id)); } finally {db.close();}
  assert.equal((await cli(f,[...cancel,'--confirm'])).code,4);
  const executionInput=f.input({expectedVersion:1,prompt:'Must not execute',timeoutMs:1000});
  assert.equal((await cli(f,['run','execute',run.id,...common,'--input',executionInput])).code,2);
  assert.equal((await cli(f,['run','execute',run.id,...common,'--confirm','--input',executionInput])).code,4);
  assert.equal((await cli(f,['run','reconcile',run.id,...common,'--confirm','--input',f.input({expectedVersion:1,processStopped:true})])).code,4);
  assert.equal((await success(f,['workspace','list',...common])).total,0);

  assert.equal((await success(f,['run','show',run.id,...common])).status,'cancelled');
 } finally {f.close();}
});

test('local execution rejects escaped and mismatched workspaces before invoking the executable', async () => {
 const f=fixture();
 try {
  const {existsSync}=await import('node:fs');
  const main=join(f.directory,'repo'), workspace=join(f.directory,'linked');
  mkdirSync(main);
  const git=(...args:string[])=>execFileSync('/usr/bin/git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git('init','-b','main',main);
  writeFileSync(join(main,'file.txt'),'fixture');
  git('-C',main,'add','file.txt');
  git('-C',main,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-m','fixture');
  git('-C',main,'remote','add','origin','https://github.com/owner/wrong.git');
  git('-C',main,'worktree','add','-b','fixture',workspace);
  const marker=join(f.directory,'invoked'), executable=join(f.directory,'sentinel');
  writeFileSync(executable,`#!/bin/sh\ntouch '${marker}'\nexit 99\n`,{mode:0o700});
  const project=await success(f,['project','create','Scoped execution','owner/expected']);
  const common=['--project',project.id], v=json();
  const task=await success(f,['task','create',...common,'--input',f.input({title:'Scope check',description:'No execution allowed',workType:'engineering',priority:'normal',scope:v,definitionOfDone:v,acceptanceCriteria:v})]);
  const plan=await success(f,['plan','create',...common,'--input',f.input({taskId:task.id,taskVersionId:task.currentVersionId,sourceBaseSha:git('-C',workspace,'rev-parse','HEAD'),providerRef:'codex',workspaceRef:'fixture',permissions:json({mode:'read-only'}),budget:json({timeoutMs:1000}),context:v,idempotencyKey:'scope-plan'})]);
  const run=await success(f,['run','create',...common,'--input',f.input({planId:plan.id,idempotencyKey:'scope-run'})]);
  f.env.AECC_CODEX_EXECUTABLE=executable;
  f.env.AECC_WORKSPACE_ROOT=main;
  f.env.AECC_CODEX_WORKSPACES=JSON.stringify({fixture:workspace});
  const execute=['run','execute',run.id,...common,'--confirm','--input',f.input({expectedVersion:1,prompt:'Read only',timeoutMs:1000})];
  const escaped=await cli(f,execute);
  assert.notEqual(escaped.code,0); assert.match(escaped.stderr,/escapes configured root/); assert.equal(existsSync(marker),false);
  f.env.AECC_WORKSPACE_ROOT=f.directory;
  const mismatch=await cli(f,execute);
  assert.notEqual(mismatch.code,0); assert.match(mismatch.stderr,/repository or branch mismatch/); assert.equal(existsSync(marker),false);
  const unchanged=await success(f,['run','show',run.id,...common]);
  assert.equal(unchanged.status,'created'); assert.equal(unchanged.attemptCount,0);
 } finally {f.close();}
});
