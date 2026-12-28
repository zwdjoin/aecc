import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { CoreDatabase, ProjectRepository, RepositoryRepository } from './core-database.js';
import { PlanningRepository } from './planning-repository.js';
import { WorkspaceLifecycleRepository } from './workspace-lifecycle.js';

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-workspace-lifecycle-'));
  const core = new CoreDatabase(join(directory, 'core.sqlite'));
  const project = new ProjectRepository(core).create('Workspace project');
  const repositories = new RepositoryRepository(core);
  const repository = repositories.create('github', 'https://github.com/example/project');
  repositories.link(project.id, repository.id, 'source', 'main');
  const workspaces = new WorkspaceLifecycleRepository(core);
  const workspace = workspaces.create({ projectId: project.id, repositoryId: repository.id, rootRef: 'workspace-opaque-1' });
  return { directory, core, project, repository, workspaces, workspace };
}

test('Workspace lifecycle migration enforces project/repository scope and immutable history', async () => {
  const f = await fixture();
  try {
    assert.throws(() => f.workspaces.create({ projectId: f.project.id, repositoryId: 'unlinked-repository', rootRef: 'bad' }), /not linked/);
    const secondProject = new ProjectRepository(f.core).create('Second project');
    assert.throws(() => f.core.transaction(db => db.prepare(`INSERT INTO runtime_workspaces
      (id, project_id, repository_id, repository_purpose, root_ref, workspace_kind, lifecycle_status, generation, aggregate_version, created_at, updated_at)
      VALUES ('cross-project', ?, ?, 'source', 'cross-project-root', 'git_worktree', 'requested', 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`)
      .run(secondProject.id, f.repository.id)), /FOREIGN KEY/);
    assert.throws(() => f.core.transaction(db => db.prepare('UPDATE runtime_workspace_events SET event_type = ? WHERE project_id = ?')
      .run('rewritten', f.project.id)), /immutable/);
    assert.deepEqual(f.core.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally { f.core.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Task link advances Workspace history atomically with its immutable association', async () => {
  const f = await fixture();
  try {
    const task = new PlanningRepository(f.core).createTask(f.project.id, {
      title: 'Workspace linked Task', description: 'Test Workspace history', workType: 'engineering', priority: 'normal',
      scope: { schema_version: 1 }, definitionOfDone: { schema_version: 1 }, acceptanceCriteria: { schema_version: 1 }
    });
    f.workspaces.linkTask({ projectId: f.project.id, workspaceId: f.workspace.id, taskId: task.id, purpose: 'development' });
    const current = f.workspaces.get(f.project.id, f.workspace.id);
    assert.equal(current?.version, f.workspace.version + 1);
    const events = f.core.read(db => db.prepare(`SELECT event_type AS type, aggregate_version AS version
      FROM runtime_workspace_events WHERE project_id = ? AND workspace_id = ? ORDER BY aggregate_version`)
      .all(f.project.id, f.workspace.id) as Array<{ type: string; version: number }>);
    assert.deepEqual(events.map(item => [item.type, item.version]), [['WorkspaceRequested', 1], ['WorkspaceTaskLinked', 2]]);
  } finally { f.core.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Workspace lease generation fences stale writers and serializes concurrent write acquisition', async () => {
  const f = await fixture();
  try {
    const ready = f.workspaces.transition(f.project.id, f.workspace.id, f.workspace.version, 'provisioning');
    const provisioned = f.workspaces.transition(f.project.id, ready.id, ready.version, 'ready');
    const first = f.workspaces.acquireLease({ projectId: f.project.id, workspaceId: provisioned.id, ownerKind: 'runtime', ownerId: 'runtime-a',
      mode: 'write', idempotencyKey: 'lease-a', expectedWorkspaceVersion: provisioned.version, ttlMs: 60_000 });
    assert.equal(first.workspace.generation, 1);
    const context = { projectId: f.project.id, workspaceId: first.workspace.id, leaseId: first.lease.id, ownerKind: 'runtime' as const,
      ownerId: 'runtime-a', generation: first.lease.generation, leaseVersion: first.lease.version };
    assert.equal(f.workspaces.requireCurrentWriteLease(context, db => (db.prepare('SELECT 1 AS value').get() as { value: number }).value), 1);

    const secondWorkspace = f.workspaces.create({ projectId: f.project.id, repositoryId: f.repository.id, rootRef: 'workspace-opaque-2' });
    const secondProvisioning = f.workspaces.transition(f.project.id, secondWorkspace.id, secondWorkspace.version, 'provisioning');
    const secondReady = f.workspaces.transition(f.project.id, secondProvisioning.id, secondProvisioning.version, 'ready');
    const gatePath = join(f.directory, 'lease-race-gate');
    const probe = `import { existsSync } from 'node:fs';
import { CoreDatabase } from './server/core-database.ts';
import { WorkspaceLifecycleRepository } from './server/workspace-lifecycle.ts';
const [path, projectId, workspaceId, expected, gate, ownerId] = process.argv.slice(1);
while (!existsSync(gate)) await new Promise(resolve => setTimeout(resolve, 2));
const core = new CoreDatabase(path);
try { new WorkspaceLifecycleRepository(core).acquireLease({ projectId, workspaceId, ownerKind: 'runtime', ownerId, mode: 'write', idempotencyKey: ownerId, expectedWorkspaceVersion: Number(expected), ttlMs: 60000 }); console.log('acquired'); }
catch (error) { console.log('rejected:' + error.code); }
finally { core.close(); }`;
    const children = ['runtime-b', 'runtime-c'].map(ownerId => spawn(process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', probe, join(f.directory, 'core.sqlite'), f.project.id, secondReady.id,
        String(secondReady.version), gatePath, ownerId], { cwd: process.cwd() }));
    const results = children.map(child => new Promise<string>((resolve, reject) => {
      let output = '';
      let errorOutput = '';
      child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
      child.stderr.setEncoding('utf8').on('data', chunk => { errorOutput += chunk; });
      child.once('error', reject);
      child.once('close', code => code === 0 ? resolve(output.trim()) : reject(new Error(errorOutput)));
    }));
    await writeFile(gatePath, 'go');
    const raceResults = await Promise.all(results);
    assert.equal(raceResults.filter(result => result === 'acquired').length, 1);
    assert.equal(raceResults.filter(result => result.startsWith('rejected:')).length, 1);

    const renewed = f.workspaces.renewLease({ ...context, expectedWorkspaceVersion: first.workspace.version, ttlMs: 60_000 });
    assert.equal(renewed.version, 2);
    assert.throws(() => f.workspaces.requireCurrentWriteLease(context, () => true), /fencing/);
    const nextContext = { ...context, leaseVersion: renewed.version };
    const released = f.workspaces.releaseLease({ ...nextContext, expectedWorkspaceVersion: first.workspace.version + 1 });
    assert.equal(released.status, 'released');
    assert.throws(() => f.workspaces.requireCurrentWriteLease(nextContext, () => true), /fencing/);
    const reacquired = f.workspaces.acquireLease({ projectId: f.project.id, workspaceId: released.workspaceId, ownerKind: 'runtime', ownerId: 'runtime-a',
      mode: 'write', idempotencyKey: 'lease-a-next-generation', expectedWorkspaceVersion: first.workspace.version + 2, ttlMs: 60_000 });
    assert.equal(reacquired.workspace.generation, first.workspace.generation + 1);
    assert.throws(() => f.workspaces.requireCurrentWriteLease(nextContext, () => true), /fencing/);
    assert.deepEqual(f.core.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally { f.core.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('expired Workspace lease enters recovery instead of being silently reclaimed', async () => {
  const f = await fixture();
  try {
    const provisioning = f.workspaces.transition(f.project.id, f.workspace.id, f.workspace.version, 'provisioning');
    const ready = f.workspaces.transition(f.project.id, provisioning.id, provisioning.version, 'ready');
    const acquired = f.workspaces.acquireLease({ projectId: f.project.id, workspaceId: ready.id, ownerKind: 'agent', ownerId: 'agent-1',
      mode: 'write', idempotencyKey: 'expiring-lease', expectedWorkspaceVersion: ready.version, ttlMs: 1000,
      now: '2026-12-28T10:00:00.000Z' });
    assert.throws(() => f.workspaces.acquireLease({ projectId: f.project.id, workspaceId: ready.id, ownerKind: 'agent', ownerId: 'agent-2',
      mode: 'write', idempotencyKey: 'second-lease', expectedWorkspaceVersion: acquired.workspace.version, ttlMs: 5000,
      now: '2026-12-28T10:00:02.000Z' }), /conflicting or unresolved/);
    const recovery = f.workspaces.markExpiredLeaseForRecovery({ projectId: f.project.id, workspaceId: ready.id, leaseId: acquired.lease.id,
      now: '2026-12-28T10:00:02.000Z' });
    assert.equal(recovery.status, 'recovery_required');
    assert.equal(f.workspaces.listLeases(f.project.id, ready.id)[0]?.status, 'recovery_required');
    assert.throws(() => f.workspaces.transition(f.project.id, ready.id, recovery.version, 'ready'), /Illegal Workspace transition/);
    const backupPath = join(f.directory, 'workspace-recovery.sqlite');
    await f.core.backup(backupPath);
    const restored = new CoreDatabase(backupPath);
    try {
      const restoredWorkspaces = new WorkspaceLifecycleRepository(restored);
      assert.equal(restoredWorkspaces.get(f.project.id, ready.id)?.generation, acquired.workspace.generation);
      assert.equal(restoredWorkspaces.listLeases(f.project.id, ready.id)[0]?.status, 'recovery_required');
      assert.deepEqual(restored.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally { restored.close(); }

    const quarantined = f.workspaces.create({ projectId: f.project.id, repositoryId: f.repository.id, rootRef: 'workspace-quarantined' });
    const qProvisioning = f.workspaces.transition(f.project.id, quarantined.id, quarantined.version, 'provisioning');
    const qReady = f.workspaces.transition(f.project.id, qProvisioning.id, qProvisioning.version, 'ready');
    const qLease = f.workspaces.acquireLease({ projectId: f.project.id, workspaceId: qReady.id, ownerKind: 'runtime', ownerId: 'runtime-q',
      mode: 'write', idempotencyKey: 'quarantined-lease', expectedWorkspaceVersion: qReady.version, ttlMs: 1000,
      now: '2026-12-28T10:00:00.000Z' });
    const qState = f.workspaces.transition(f.project.id, qLease.workspace.id, qLease.workspace.version, 'quarantined', 'manual_review');
    assert.throws(() => f.workspaces.markExpiredLeaseForRecovery({ projectId: f.project.id, workspaceId: qState.id,
      leaseId: qLease.lease.id, now: '2026-12-28T10:00:02.000Z' }), /cannot change Workspace from quarantined/);
    assert.equal(f.workspaces.get(f.project.id, qState.id)?.status, 'quarantined');
  } finally { f.core.close(); await rm(f.directory, { recursive: true, force: true }); }
});
