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
test('no-MAEF CLI dependency graph controls Task readiness with CAS, idempotency and scope', async () => {
 const f=fixture();
 try {
  const absent=spawnSync('/bin/sh',['-c','command -v maef'],{env:f.env});assert.ok(absent.status===1||absent.status===127);assert.equal(absent.stdout.toString().trim(),'');
  const project=await success(f,['project','create','Dependencies','owner/dependencies']);const common=['--project',project.id];
  const version={title:'Fixture task',description:'Dependency lifecycle only',workType:'engineering',priority:'normal',scope:json(),definitionOfDone:json(),acceptanceCriteria:json()};
  const make=()=>success(f,['task','create',...common,'--input',f.input(version)]);
  let prerequisite=await make();let dependent=await make();
  const addInput={prerequisiteTaskId:prerequisite.id,condition:'approved',expectedVersion:dependent.aggregateVersion,idempotencyKey:'dependency-1'};
  const add=['task','dependency-add',dependent.id,...common,'--input',f.input(addInput)];
  const dependency=await success(f,add);assert.equal(dependency.satisfied,false);assert.deepEqual(await success(f,add),dependency);
  const graph=await success(f,['task','dependencies',dependent.id,...common]);assert.equal(graph.dependencies.length,1);
  dependent=await success(f,['task','show',dependent.id,...common]);
  assert.notEqual((await cli(f,['task','dependency-add',dependent.id,...common,'--input',f.input({...addInput,condition:'ready'})])).code,0);
  assert.notEqual((await cli(f,['task','dependency-add',dependent.id,...common,'--input',f.input({prerequisiteTaskId:dependent.id,condition:'approved',expectedVersion:dependent.aggregateVersion,idempotencyKey:'self'})])).code,0);
  const approve=(task:{id:string;aggregateVersion:number})=>['task','status',task.id,...common,'--input',f.input({expectedVersion:task.aggregateVersion,status:'approved',reason:'Explicit fixture approval'})];
  assert.notEqual((await cli(f,approve(dependent))).code,0);
  assert.notEqual((await cli(f,['task','dependency-add',dependent.id,...common,'--input',f.input({...addInput,idempotencyKey:'stale'})])).code,0);
  assert.notEqual((await cli(f,['task','dependency-add',prerequisite.id,...common,'--input',f.input({prerequisiteTaskId:dependent.id,condition:'approved',expectedVersion:prerequisite.aggregateVersion,idempotencyKey:'cycle'})])).code,0);
  prerequisite=await success(f,approve(prerequisite)); dependent=await success(f,approve(dependent));
  assert.equal((await success(f,['task','dependencies',dependent.id,...common])).dependencies[0].satisfied,true);
  const remove=['task','dependency-remove',dependent.id,dependency.id,...common,'--input',f.input({expectedVersion:dependent.aggregateVersion,idempotencyKey:'remove-1'})];
  assert.equal((await cli(f,remove)).code,2);assert.equal((await success(f,[...remove,'--confirm'])).removed,true);assert.equal((await success(f,[...remove,'--confirm'])).removed,true);
  assert.equal((await success(f,['task','dependencies',dependent.id,...common])).dependencies.length,0);
  const other=await success(f,['project','create','Other','owner/dependency-other']);const foreign=await success(f,['task','create','--project',other.id,'--input',f.input(version)]);
  dependent=await success(f,['task','show',dependent.id,...common]);
  assert.notEqual((await cli(f,['task','dependency-add',dependent.id,...common,'--input',f.input({prerequisiteTaskId:foreign.id,condition:'ready',expectedVersion:dependent.aggregateVersion,idempotencyKey:'foreign'})])).code,0);
  const db=new CoreDatabase(join(f.data,'core.sqlite'));
  try {db.transaction(db=>db.prepare("UPDATE policy_grants SET status='revoked',revoked_at=?,revoked_by=?,revocation_reason='test',version=version+1 WHERE project_id=? AND permission='task:write'").run(new Date().toISOString(),localProcessPrincipal().id,project.id));}finally{db.close();}
  assert.equal((await cli(f,add)).code,4);assert.equal((await success(f,['task','dependencies',dependent.id,...common])).dependencies.length,0);
  assert.equal((await success(f,['run','list',...common])).total,0);
 }finally{f.close();}
});
