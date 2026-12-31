import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { WorkspaceLifecycleRepository } from './workspace-lifecycle.js';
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
test('no-MAEF CLI inspects controlled real Worktrees without changing dirty files, index, binding or leases', async () => {
 const f=fixture();
 try {
  f.env.AECC_WORKSPACE_ROOTS=f.directory;
  const absent=spawnSync('/bin/sh',['-c','command -v maef'],{env:f.env}); assert.ok(absent.status===1||absent.status===127); assert.equal(absent.stdout.toString().trim(),'');
  const repo=join(f.directory,'repo'); mkdirSync(repo);
  const git=(...args:string[])=>execFileSync('/usr/bin/git',['-C',repo,...args],{env:f.env,encoding:'utf8'}).trim();
  git('init','-b','main'); git('remote','add','origin','https://github.com/owner/workspace-fixture.git');
  writeFileSync(join(repo,'file.txt'),'original\n'); git('add','file.txt'); git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-m','Fixture');
  const project=await success(f,['project','create','Workspace fixture','owner/workspace-fixture']); const common=['--project',project.id];
  const inspect=(value:unknown)=>['workspace','inspect',...common,'--input',f.input(value)];
  const clean=await success(f,inspect({path:repo})); assert.equal(clean.identity.dirty,false); assert.equal(clean.physicalFencing,'not_verified'); assert.equal(clean.bindingPersisted,false);
  writeFileSync(join(repo,'file.txt'),'valuable dirty work\n'); writeFileSync(join(repo,'untracked.txt'),'keep me');
  const index=readFileSync(join(repo,'.git','index'));
  const dirty=await success(f,inspect({path:repo})); assert.equal(dirty.identity.dirty,true); assert.equal(dirty.identity.untracked,true);
  assert.deepEqual(readFileSync(join(repo,'.git','index')),index); assert.equal(readFileSync(join(repo,'file.txt'),'utf8'),'valuable dirty work\n');
  const linked=join(f.directory,'linked'); git('worktree','add','-b','fixture-linked',linked);
  assert.equal((await success(f,inspect({path:linked,expectedCommonDirectory:join(repo,'.git')}))).identity.commonDirectory,join(repo,'.git'));
  assert.equal((await cli(f,inspect({path:repo,expectedCommonDirectory:process.cwd()}))).code,4);
  assert.notEqual((await cli(f,inspect({path:repo,expectedCommonDirectory:f.directory}))).code,0);
  const alias=join(f.directory,'alias'); symlinkSync(repo,alias); assert.notEqual((await cli(f,inspect({path:alias}))).code,0);
  assert.equal((await cli(f,inspect({path:process.cwd()}))).code,4);
  assert.equal((await cli(f,inspect({path:repo,allowedRoot:f.directory}))).code,2);
  const canary=join(f.directory,'filter-executed');
  writeFileSync(join(repo,'.gitattributes'),'file.txt filter=untrusted\n');
  git('config','filter.untrusted.clean',`touch '${canary}'; cat`);
  assert.equal((await cli(f,inspect({path:repo}))).code,4);
  assert.equal(existsSync(canary),false);
  git('config','--unset','filter.untrusted.clean');

  const other=await success(f,['project','create','Wrong repo','owner/other-workspace']); assert.equal((await cli(f,['workspace','inspect','--project',other.id,'--input',f.input({path:repo})])).code,4);
  assert.equal((await success(f,['workspace','list',...common])).total,0);
  assert.equal((await cli(f,['workspace','show','missing',...common])).code,5);
  const fixtureDb=new CoreDatabase(join(f.data,'core.sqlite'));
  let storedId:string;
  try {
    const repository=fixtureDb.read(db=>db.prepare('SELECT repository_id AS id FROM core_project_repositories WHERE project_id=?').get(project.id) as {id:string});
    storedId=new WorkspaceLifecycleRepository(fixtureDb).create({projectId:project.id,repositoryId:repository.id,rootRef:'fixture-opaque-reference'}).id;
  } finally {fixtureDb.close();}
  assert.equal((await success(f,['workspace','show',storedId!,...common])).rootRef,'fixture-opaque-reference');
  assert.equal((await success(f,['workspace','list',...common])).total,1);
  assert.equal((await success(f,['workspace','leases',storedId!,...common])).leases.length,0);

  const db=new CoreDatabase(join(f.data,'core.sqlite'));
  try { db.transaction(db=>db.prepare("UPDATE policy_grants SET status='revoked',revoked_at=?,revoked_by=?,revocation_reason='test',version=version+1 WHERE project_id=? AND permission='workspace:read'").run(new Date().toISOString(),localProcessPrincipal().id,project.id)); } finally {db.close();}
  const denied=await cli(f,inspect({path:'/nonexistent-before-fs-check'})); assert.equal(denied.code,4); assert.doesNotMatch(denied.stderr,/ENOENT/);
  assert.equal(readFileSync(join(repo,'untracked.txt'),'utf8'),'keep me');
 } finally {f.close();}
});
