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
    assert.throws(() => f.repository.startAttempt('project-run', run.id, 3, 'attempt-after-run-cancel', context), /prepared before/i);
    assert.equal(f.events.listAggregate('project-run', 'Run', run.id).total, 3);
    assert.equal(f.events.listAggregate('project-run', 'ExecutionPlan', plan.id).total, 1);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Run Attempts preserve sequential execution history, result, failure, timeout and retry fencing', async () => {
  const f = await fixture();
  try {
    const plan = f.repository.createPlan('project-run', planInput(f.task.id, f.task.currentVersionId), context);
    const created = f.repository.createRun('project-run', plan.id, 'attempt-run-create', context);
    const prepared = f.repository.prepareRun('project-run', created.id, 1, { baseSha: 'a'.repeat(40), context: { schema_version: 1 } },
      'attempt-run-prepare', context);
    const first = f.repository.startAttempt('project-run', prepared.id, prepared.aggregateVersion, 'attempt-start-1', context);
    assert.equal(first.status, 'starting'); assert.equal(first.attemptNo, 1); assert.equal(first.aggregateVersion, 1);
    assert.deepEqual(f.repository.startAttempt('project-run', prepared.id, prepared.aggregateVersion, ' attempt-start-1 ', context), first);
    assert.throws(() => f.repository.startAttempt('project-run', prepared.id, first.aggregateVersion + 2, 'attempt-start-duplicate', context), /reconciled|active|unknown/i);
    const running = f.repository.observeAttempt('project-run', prepared.id, first.id, 1,
      { status: 'running', details: { schema_version: 1, source: 'runtime-observation' } }, 'attempt-running-1', context);
    assert.equal(running.status, 'running'); assert.equal(running.aggregateVersion, 2);
    assert.deepEqual(f.repository.observeAttempt('project-run', prepared.id, first.id, 1,
      { status: 'running', details: { schema_version: 1, source: 'runtime-observation' } }, ' attempt-running-1 ', context), running);
    assert.throws(() => f.repository.observeAttempt('project-run', prepared.id, first.id, 1,
      { status: 'failed', failure: { schema_version: 1, code: 'different-request' } }, 'attempt-running-1', context), /idempotency/i);
    const failed = f.repository.observeAttempt('project-run', prepared.id, first.id, 2,
      { status: 'failed', failure: { schema_version: 1, code: 'provider_error', message: 'Known terminal failure' },
        resourceUsage: { schema_version: 1, measures: [{ name: 'input_tokens', value: 8, unit: 'token' }] } },
      'attempt-failed-1', context);
    assert.equal(failed.status, 'failed'); assert.ok(failed.finishedAt); assert.equal(failed.result, null);
    assert.equal((f.repository.getRun('project-run', prepared.id)?.status), 'failed');
    assert.equal(f.repository.getRun('project-run', prepared.id)?.attemptCount, 1);
    const retry = f.repository.startAttempt('project-run', prepared.id, 5, 'attempt-start-2', context);
    assert.equal(retry.attemptNo, 2); assert.equal(retry.status, 'starting');
    const unknown = f.repository.observeAttempt('project-run', prepared.id, retry.id, 1,
      { status: 'unknown', details: { schema_version: 1, reason: 'runtime disconnected before final status' } }, 'attempt-unknown-2', context);
    assert.equal(unknown.status, 'unknown'); assert.equal(unknown.finishedAt, null);
    assert.throws(() => f.repository.startAttempt('project-run', prepared.id, 7, 'attempt-start-blocked', context), /reconciled|active or unknown/i);
    const resolved = f.repository.observeAttempt('project-run', prepared.id, retry.id, 2,
      { status: 'timed_out', failure: { schema_version: 1, code: 'timeout', stopped: true } }, 'attempt-timeout-2', context);
    assert.equal(resolved.status, 'timed_out'); assert.ok(resolved.finishedAt);
    const third = f.repository.startAttempt('project-run', prepared.id, 8, 'attempt-start-3', context);
    const succeeded = f.repository.observeAttempt('project-run', prepared.id, third.id, 1,
      { status: 'succeeded', result: { schema_version: 1, artifactRefs: ['result-1'] } }, 'attempt-success-3', context);
    assert.equal(succeeded.result?.schema_version, 1); assert.equal(succeeded.failure, null);
    const finalRun = f.repository.getRun('project-run', prepared.id)!;
    const attempts = f.repository.listAttempts('project-run', prepared.id)!.items;
    assert.equal(finalRun.status, 'succeeded'); assert.deepEqual(attempts.map(item => item.attemptNo), [1, 2, 3]);
    assert.equal(attempts[0].resourceUsage?.schema_version, 1);
    assert.equal(f.repository.listAttemptEvents('project-run', prepared.id, first.id)!.items.length, 3);
    assert.equal(f.repository.listRunTransitions('project-run', prepared.id, 0, 2)?.nextOffset, 2);
    assert.equal(f.repository.listAttempts('project-run', prepared.id, 1, 1)?.items[0].attemptNo, 2);
    assert.equal(f.events.listAggregate('project-run', 'Run', prepared.id).total, finalRun.aggregateVersion);
    assert.throws(() => f.repository.observeAttempt('project-run', prepared.id, third.id, 2,
      { status: 'failed', failure: { schema_version: 1 } }, 'attempt-after-terminal', context), /transition/i);
    assert.deepEqual(f.db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Run Attempt CAS and Domain Event failure roll back atomically and scope lookups to the Project', async () => {
  const f = await fixture();
  try {
    const plan = f.repository.createPlan('project-run', planInput(f.task.id, f.task.currentVersionId), context);
    const created = f.repository.createRun('project-run', plan.id, 'attempt-atomic-create', context);
    const prepared = f.repository.prepareRun('project-run', created.id, 1, { baseSha: 'b'.repeat(40), context: { schema_version: 1 } },
      'attempt-atomic-prepare', context);
    const starters = await Promise.allSettled([
      Promise.resolve().then(() => f.repository.startAttempt('project-run', prepared.id, prepared.aggregateVersion, 'attempt-start-a', context)),
      Promise.resolve().then(() => f.repository.startAttempt('project-run', prepared.id, prepared.aggregateVersion, 'attempt-start-b', context))
    ]);
    assert.equal(starters.filter(item => item.status === 'fulfilled').length, 1);
    const attempt = f.repository.listAttempts('project-run', prepared.id)!.items[0];
    assert.equal(f.repository.getRun('project-other', prepared.id), null);
    f.db.transaction(db => db.exec(`CREATE TRIGGER reject_attempt_event BEFORE INSERT ON integration_domain_events
      WHEN NEW.aggregate_type='Run' AND NEW.event_type='RunAttemptStatusChanged' BEGIN SELECT RAISE(ABORT, 'injected attempt event failure'); END`));
    assert.throws(() => f.repository.observeAttempt('project-run', prepared.id, attempt.id, 1,
      { status: 'running' }, 'attempt-atomic-running-fail', context), /Domain Event append failed/);
    assert.equal(f.repository.getRun('project-run', prepared.id)?.status, 'dispatch_requested');
    assert.equal(f.repository.getAttempt('project-run', prepared.id, attempt.id)?.aggregateVersion, 1);
    f.db.transaction(db => db.exec('DROP TRIGGER reject_attempt_event'));
    const results = await Promise.allSettled([
      Promise.resolve().then(() => f.repository.observeAttempt('project-run', prepared.id, attempt.id, 1,
        { status: 'running' }, 'attempt-race-a', { ...context, correlationId: 'attempt-race-a' })),
      Promise.resolve().then(() => f.repository.observeAttempt('project-run', prepared.id, attempt.id, 1,
        { status: 'failed', failure: { schema_version: 1, code: 'race' } }, 'attempt-race-b', { ...context, correlationId: 'attempt-race-b' }))
    ]);
    assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
    const final = f.repository.getRun('project-run', prepared.id)!;
    assert.equal(f.repository.listAttempts('project-run', prepared.id)!.items[0].aggregateVersion, 2);
    assert.equal(final.aggregateVersion, 4);
    assert.deepEqual(f.db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Run Attempt cancellation is a request until confirmed and terminal cancellation is retained', async () => {
  const f = await fixture();
  try {
    const plan = f.repository.createPlan('project-run', planInput(f.task.id, f.task.currentVersionId), context);
    const run = f.repository.createRun('project-run', plan.id, 'attempt-cancel-create', context);
    const prepared = f.repository.prepareRun('project-run', run.id, 1, { baseSha: 'c'.repeat(40), context: { schema_version: 1 } },
      'attempt-cancel-prepare', context);
    const attempt = f.repository.startAttempt('project-run', run.id, prepared.aggregateVersion, 'attempt-cancel-start', context);
    assert.throws(() => f.repository.observeAttempt('project-run', run.id, attempt.id, 1,
      { status: 'cancel_requested', details: { schema_version: 1, reason: '   ' } }, 'attempt-cancel-empty-reason', context), /Cancellation reason/i);
    const requested = f.repository.observeAttempt('project-run', run.id, attempt.id, 1,
      { status: 'cancel_requested', details: { schema_version: 1, reason: 'Operator requested cancellation' } }, 'attempt-cancel-request', context);
    assert.equal(requested.status, 'cancel_requested'); assert.equal(requested.finishedAt, null);
    assert.equal(f.repository.getRun('project-run', run.id)?.status, 'cancel_requested');
    const confirmed = f.repository.observeAttempt('project-run', run.id, attempt.id, 2,
      { status: 'cancelled' }, 'attempt-cancel-confirm', context);
    assert.equal(confirmed.status, 'cancelled'); assert.ok(confirmed.finishedAt);
    assert.equal(f.repository.getRun('project-run', run.id)?.status, 'cancelled');
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Run Attempt migration CHECK and composite foreign keys reject malformed, cross-Run history', async () => {
  const f = await fixture();
  try {
    const firstPlan = f.repository.createPlan('project-run', planInput(f.task.id, f.task.currentVersionId, { idempotencyKey: 'constraint-plan-a' }), context);
    const secondPlan = f.repository.createPlan('project-run', planInput(f.task.id, f.task.currentVersionId, { idempotencyKey: 'constraint-plan-b' }), context);
    const firstRun = f.repository.createRun('project-run', firstPlan.id, 'constraint-run-a', context);
    const secondRun = f.repository.createRun('project-run', secondPlan.id, 'constraint-run-b', context);
    const firstPrepared = f.repository.prepareRun('project-run', firstRun.id, 1, { baseSha: 'd'.repeat(40), context: { schema_version: 1 } },
      'constraint-prepare-a', context);
    const attempt = f.repository.startAttempt('project-run', firstRun.id, firstPrepared.aggregateVersion, 'constraint-start-a', context);
    const now = new Date().toISOString();
    assert.throws(() => f.db.transaction(db => db.prepare(`INSERT INTO execution_run_attempts(id, project_id, run_id, attempt_no, status,
      aggregate_version, result_json, failure_json, resource_usage_json, created_at, updated_at, finished_at)
      VALUES ('invalid-status', 'project-run', ?, 2, 'succeeded', 1, NULL, NULL, NULL, ?, ?, ?)`)
      .run(firstRun.id, now, now, now)), /CHECK constraint/);
    assert.throws(() => f.db.transaction(db => db.prepare(`INSERT INTO execution_run_attempt_events(id, project_id, run_id, attempt_id,
      aggregate_version, from_status, to_status, actor_id, payload_json, created_at)
      VALUES ('cross-run-event', 'project-run', ?, ?, 2, 'starting', 'running', 'actor', '{"schema_version":1}', ?)`)
      .run(secondRun.id, attempt.id, now)), /FOREIGN KEY constraint/);
    assert.deepEqual(f.db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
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
    const attempt = f.repository.startAttempt('project-run', run.id, 2, 'backup-attempt-start', context);
    f.repository.observeAttempt('project-run', run.id, attempt.id, 1,
      { status: 'failed', failure: { schema_version: 1, code: 'backup-fixture' } }, 'backup-attempt-fail', context);
    await f.db.backup(backupPath);
    const restored = new CoreDatabase(backupPath);
    try {
      assert.deepEqual(restored.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
      const repository = new ExecutionRunRepository(restored);
      assert.equal(repository.getPlan('project-run', plan.id)?.taskVersionId, f.task.currentVersionId);
      assert.equal(repository.getRun('project-run', run.id)?.status, 'failed');
      assert.equal(repository.getRun('project-run', run.id)?.transitions.length, 3);
      const attempts = repository.listAttempts('project-run', run.id)!.items;
      assert.equal(attempts[0].status, 'failed');
      assert.equal(repository.listAttemptEvents('project-run', run.id, attempts[0].id)?.items.length, 2);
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
    f.planning.changeTaskStatus('project-run', prerequisite.id, 2, 'awaiting_decision', 'review', context);
    f.planning.changeTaskStatus('project-run', prerequisite.id, 3, 'blocked', 'blocked', context);
    assert.throws(() => f.repository.startAttempt('project-run', run.id, 2, 'blocked-start', context), /unsatisfied blocking dependencies/i);
    assert.equal(f.repository.listAttempts('project-run',run.id)?.total,0);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});
