import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { DomainEventRepository } from './domain-events.js';
import { ExecutionRunRepository, type ExecutionPlanInput } from './execution-runs.js';
import { PlanningRepository } from './planning-repository.js';

const context = { actor: { type: 'principal' as const, id: 'run-owner' }, correlationId: 'run-tests' };
const taskInput = { title: 'Versioned execution task', description: 'Task under a fixed plan.', workType: 'engineering' as const, priority: 'normal' as const,
  scope: { schema_version: 1 as const, statement: 'Do bounded work.' }, definitionOfDone: { schema_version: 1 as const },
  acceptanceCriteria: { schema_version: 1 as const, criteria: [] } };
async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-run-management-'));
  const db = new CoreDatabase(join(directory, 'core.sqlite'));
  const projects = new ProjectRepository(db);
  projects.create('Run project', 'project-run'); projects.create('Other project', 'project-other');
  const planning = new PlanningRepository(db);
  const task = planning.createTask('project-run', taskInput, context);
  const otherTask = planning.createTask('project-other', taskInput, { ...context, correlationId: 'other-task' });
  return { directory, db, projects, planning, task, otherTask, repository: new ExecutionRunRepository(db), events: new DomainEventRepository(db) };
}
function planInput(taskId: string, taskVersionId: string, extra: Partial<ExecutionPlanInput> = {}): ExecutionPlanInput {
  return { taskId, taskVersionId, sourceBaseSha: 'a'.repeat(40), providerRef: null, profileRef: null, runtimeRef: null,
    workspaceRef: null, permissions: { schema_version: 1, scopes: [] }, budget: { schema_version: 1, limits: {} },
    context: { schema_version: 1, refs: [] }, idempotencyKey: 'plan-once', ...extra };
}

test('ExecutionPlan pins the exact TaskVersion and is immutable, canonical and idempotent', async () => {
  const f = await fixture();
  try {
    const input = planInput(f.task.id, f.task.currentVersionId);
    const plan = f.repository.createPlan('project-run', input, context);
    assert.deepEqual(f.repository.createPlan('project-run', input, context), plan);
    assert.equal(plan.taskVersionId, f.task.currentVersionId);
    assert.equal(plan.taskVersionHash, f.task.contentHash);
    assert.equal(plan.snapshot.execution.providerCapability, 'unknown');
    assert.throws(() => f.repository.createPlan('project-run', planInput(f.task.id, f.task.currentVersionId,
      { idempotencyKey: 'plan-once', providerRef: 'other-provider' }), context), /Idempotency/);
    assert.throws(() => f.db.transaction(db => db.prepare('UPDATE execution_plans SET content_hash=? WHERE id=?').run('b'.repeat(64), plan.id)), /immutable/);
    assert.equal(f.repository.listPlans('project-run').total, 1);
    assert.equal(f.repository.listPlans('project-other').total, 0);
    assert.equal(f.events.listAggregate('project-run', 'ExecutionPlan', plan.id).total, 1);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Run creation, preparation and pre-dispatch cancellation are idempotent, CAS-fenced and event atomic', async () => {
  const f = await fixture();
  try {
    const plan = f.repository.createPlan('project-run', planInput(f.task.id, f.task.currentVersionId), context);
    const run = f.repository.createRun('project-run', plan.id, 'run-create-1', context);
    assert.deepEqual(f.repository.createRun('project-run', plan.id, ' run-create-1 ', context), run);
    assert.equal(run.status, 'created'); assert.equal(run.aggregateVersion, 1);
    const prepared = f.repository.prepareRun('project-run', run.id, 1, { baseSha: 'c'.repeat(40),
      context: { schema_version: 1, artifactRefs: ['source-tree'] } }, 'run-prepare-1', context);
    assert.equal(prepared.status, 'prepared'); assert.equal(prepared.aggregateVersion, 2);
    assert.equal(prepared.transitions[0].payload.baseSha, 'c'.repeat(40));
    assert.equal(f.repository.prepareRun('project-run', run.id, 1, { baseSha: 'c'.repeat(40),
      context: { schema_version: 1, artifactRefs: ['source-tree'] } }, ' run-prepare-1 ', context).aggregateVersion, 2);
    const cancelled = f.repository.cancelRun('project-run', run.id, 2, 'User cancelled before dispatch.', 'run-cancel-1', context);
    assert.equal(cancelled.status, 'cancelled'); assert.equal(cancelled.aggregateVersion, 3);
    assert.equal(cancelled.transitions.length, 2);
    assert.deepEqual(f.repository.cancelRun('project-run', run.id, 2, 'User cancelled before dispatch.', ' run-cancel-1 ', context), cancelled);
    assert.equal(f.events.listAggregate('project-run', 'Run', run.id).total, 3);
    assert.equal(f.events.listAggregate('project-run', 'ExecutionPlan', plan.id).total, 1);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('concurrent Run preparation has one CAS winner and failed Domain Events roll back state', async () => {
  const f = await fixture();
  try {
    const plan = f.repository.createPlan('project-run', planInput(f.task.id, f.task.currentVersionId), context);
    f.db.transaction(db => db.exec(`CREATE TRIGGER reject_run_event BEFORE INSERT ON integration_domain_events
      WHEN NEW.aggregate_type='Run' AND NEW.event_type='RunCreated' BEGIN SELECT RAISE(ABORT, 'injected run event failure'); END`));
    assert.throws(() => f.repository.createRun('project-run', plan.id, 'run-create-fail', context), /Domain Event append failed/);
    assert.equal(f.repository.listRuns('project-run').total, 0);
    f.db.transaction(db => db.exec('DROP TRIGGER reject_run_event'));
    const run = f.repository.createRun('project-run', plan.id, 'run-create-1', context);
    const results = await Promise.allSettled([
      Promise.resolve().then(() => f.repository.prepareRun('project-run', run.id, 1, { baseSha: 'd'.repeat(40), context: { schema_version: 1 } }, 'prepare-a',
        { ...context, correlationId: 'prepare-a' })),
      Promise.resolve().then(() => f.repository.prepareRun('project-run', run.id, 1, { baseSha: 'd'.repeat(40), context: { schema_version: 1 } }, 'prepare-b',
        { ...context, correlationId: 'prepare-b' }))
    ]);
    assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
    assert.equal(f.repository.getRun('project-run', run.id)?.aggregateVersion, 2);
    assert.deepEqual(f.db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('ExecutionPlan rejects cross-project TaskVersion references and backup restore keeps Run history', async () => {
  const f = await fixture();
  const backupPath = join(f.directory, 'run-backup.sqlite');
  try {
    assert.throws(() => f.repository.createPlan('project-run', planInput(f.otherTask.id, f.otherTask.currentVersionId), context), /Task Version not found/);
    const plan = f.repository.createPlan('project-run', planInput(f.task.id, f.task.currentVersionId), context);
    const run = f.repository.createRun('project-run', plan.id, 'run-create-1', context);
    f.repository.prepareRun('project-run', run.id, 1, { baseSha: 'e'.repeat(40), context: { schema_version: 1 } }, 'prepare-1', context);
    await f.db.backup(backupPath);
    const restored = new CoreDatabase(backupPath);
    try {
      assert.deepEqual(restored.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
      const repository = new ExecutionRunRepository(restored);
      assert.equal(repository.getPlan('project-run', plan.id)?.taskVersionId, f.task.currentVersionId);
      assert.equal(repository.getRun('project-run', run.id)?.status, 'prepared');
      assert.equal(repository.getRun('project-run', run.id)?.transitions.length, 1);
    } finally { restored.close(); }
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Run creation and preparation recheck live Task dependencies', async () => {
  const f = await fixture();
  try {
    const prerequisite = f.planning.createTask('project-run', taskInput, { ...context, correlationId: 'run-prerequisite' });
    f.planning.addTaskDependency('project-run', f.task.id, prerequisite.id, 'approved', 1, 'run-dependency', context);
    const plan = f.repository.createPlan('project-run', planInput(f.task.id, f.task.currentVersionId), context);
    assert.throws(() => f.repository.createRun('project-run', plan.id, 'run-blocked', context), /unsatisfied blocking dependencies/i);
    f.planning.changeTaskStatus('project-run', prerequisite.id, 1, 'approved', 'approved', context);
    const run = f.repository.createRun('project-run', plan.id, 'run-allowed', context);
    assert.equal(run.status, 'created');
    assert.equal(f.repository.prepareRun('project-run', run.id, 1, { baseSha: 'f'.repeat(40), context: { schema_version: 1 } },
      'prepare-live-check', context).status, 'prepared');
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});
