import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CoreDatabase, ProjectRepository, RepositoryRepository } from './core-database.js';
import { PlanningRepository } from './planning-repository.js';
import { ExecutionRunRepository } from './execution-runs.js';
import { WorkspaceExecutionLease } from './workspace-execution.js';
import { WorkspaceLifecycleRepository } from './workspace-lifecycle.js';
import type { GitWorktreeIdentity } from './git-worktree-identity.js';

test('execution lease binds the physical identity, run and attempt and fences a competing owner', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aecc-lease-execution-'));
  const core = new CoreDatabase(join(dir, 'core.sqlite'));
  try {
    const project = new ProjectRepository(core).create('Lease fixture');
    const repos = new RepositoryRepository(core);
    const repo = repos.create('github', 'owner/fixture');
    repos.link(project.id, repo.id, 'source', 'main');
    const task = new PlanningRepository(core).createTask(project.id, {title:'Task',description:'Fixture',workType:'engineering',priority:'normal',
      scope:{schema_version:1},definitionOfDone:{schema_version:1},acceptanceCriteria:{schema_version:1}});
    const context = {actor:{type:'principal' as const,id:'tester'},correlationId:'fixture'};
    const runs = new ExecutionRunRepository(core);
    const plan = runs.createPlan(project.id,{taskId:task.id,taskVersionId:task.currentVersionId,sourceBaseSha:'a'.repeat(40),
      providerRef:'codex',workspaceRef:'fixture',permissions:{schema_version:1,mode:'read-only'},
      budget:{schema_version:1,timeoutMs:60000},context:{schema_version:1},idempotencyKey:'plan'},context);
    const run = runs.createRun(project.id,plan.id,'run',context);
    const otherPlan = runs.createPlan(project.id,{taskId:task.id,taskVersionId:task.currentVersionId,sourceBaseSha:'a'.repeat(40),
      providerRef:'codex',workspaceRef:'fixture',permissions:{schema_version:1,mode:'read-only'},
      budget:{schema_version:1,timeoutMs:60000},context:{schema_version:1},idempotencyKey:'plan-other'},context);
    const other = runs.createRun(project.id,otherPlan.id,'run-other',context);
    const gitDirectory = join(dir,'git'); await mkdir(gitDirectory);
    const identity = {worktreePath:dir,gitDirectory} as GitWorktreeIdentity;
    assert.throws(() => core.transaction(() => {
      WorkspaceExecutionLease.acquire(core,project.id,'owner/fixture',run.id,identity);
      throw Error('rollback preparation');
    }),/rollback preparation/);
    assert.equal(new WorkspaceLifecycleRepository(core).list(project.id).total,0);
    const lease = await WorkspaceExecutionLease.acquire(core,project.id,'owner/fixture',run.id,identity);
    assert.throws(() => WorkspaceExecutionLease.acquire(core,project.id,'owner/fixture',other.id,identity),/conflicting or unresolved lease/);
    const prepared = runs.prepareRun(project.id,run.id,1,{baseSha:'a'.repeat(40),context:{schema_version:1}},'prepare',context);
    const attempt = runs.startAttempt(project.id,run.id,prepared.aggregateVersion,'attempt',context);
    lease.bindAttempt(attempt.id);
    const replacement = join(dir,'replacement'); await mkdir(replacement);
    assert.throws(() => WorkspaceExecutionLease.acquire(core,project.id,'owner/fixture',other.id,
      {...identity,gitDirectory:replacement}),/physical identity changed/);
    lease.renew();
    const binding = lease.binding;
    assert.equal(core.read(db => (db.prepare('SELECT count(*) AS n FROM runtime_workspace_attempt_links WHERE attempt_id=?').get(attempt.id) as {n:number}).n),1);
    lease.release();
    const lifecycle = new WorkspaceLifecycleRepository(core);
    assert.equal(lifecycle.listLeases(project.id,binding.workspaceId)[0]?.status,'released');
    assert.throws(() => lease.renew(),/fencing|inactive|changed/);
    const newLease = await WorkspaceExecutionLease.acquire(core,project.id,'owner/fixture',other.id,identity);
    assert.ok(newLease.binding.generation > binding.generation);
    newLease.release();
  } finally { core.close(); await rm(dir,{recursive:true,force:true}); }
});
