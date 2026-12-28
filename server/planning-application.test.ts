import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { GoalService, GoalTreeService, PlanningError, RequirementService, TaskService, VisionService, type PlanningAuthorization } from './planning-application.js';
import { PlanningRepository, type GoalVersionInput, type JsonObject } from './planning-repository.js';

const json = (value: Record<string, unknown> = {}): JsonObject => ({ schema_version: 1, ...value });
const goalVersion = (title: string): GoalVersionInput => ({ title, description: `${title} description`,
  acceptance: json({ criteria: [{ id: 'AC-1', text: 'Completion is evidenced' }] }), assumptions: json({ items: [] }),
  entryCriteria: json({ items: [] }), exitCriteria: json({ items: [] }), plannedWindow: json({ scheduled: false }) });
const taskVersion = (title: string, goalId: string) => ({ title, description: `${title} description`, workType: 'engineering' as const,
  priority: 'normal' as const, scope: json(), definitionOfDone: json({ items: ['verified'] }), acceptanceCriteria: json(),
  goalLinks: [{ goalId, relation: 'supports' as const }] });
const context = { principalId: 'test-principal', projectId: 'project-a' };

class TestAuthorization implements PlanningAuthorization {
  constructor(private readonly denied: Set<string> = new Set()) {}
  assertAllowed(ctx: typeof context, permission: string): void {
    if (this.denied.has(permission) || ctx.projectId !== context.projectId) throw new PlanningError('FORBIDDEN', 403, 'denied');
  }
}

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-planning-app-'));
  const core = new CoreDatabase(join(directory, 'planning.sqlite'));
  const projects = new ProjectRepository(core);
  projects.create('Project A', context.projectId);
  projects.create('Project B', 'project-b');
  const planning = new PlanningRepository(core);
  const authorization = new TestAuthorization();
  return { directory, core, projects, planning, authorization,
    visions: new VisionService(projects, planning, authorization),
    goals: new GoalService(projects, planning, authorization),
    tree: new GoalTreeService(projects, planning, authorization),
    tasks: new TaskService(projects, planning, authorization),
    requirements: new RequirementService(projects, planning, authorization) };
}

test('Vision service scopes projects, preserves versions, and makes archive retries idempotent', async () => {
  const f = await fixture();
  try {
    const vision = f.visions.create(context, { content: json({ statement: 'Initial' }) });
    assert.equal(f.visions.revise(context, vision.id, 1, json({ statement: 'Revised' })).versionNo, 2);
    assert.equal(f.visions.versions(context, vision.id).length, 2);
    assert.throws(() => f.visions.get(context, 'missing'), (error: unknown) => error instanceof PlanningError && error.status === 404);
    const foreign = f.planning.createVision('project-b', json({ statement: 'Private' }));
    assert.throws(() => f.visions.get(context, foreign.id), (error: unknown) => error instanceof PlanningError && error.status === 404);
    assert.throws(() => f.visions.revise(context, vision.id, 1, json({ statement: 'stale' })),
      (error: unknown) => error instanceof PlanningError && error.code === 'CONFLICT');

    const archived = f.visions.archive(context, vision.id, 2);
    assert.equal(archived.status, 'archived');
    assert.equal(f.visions.archive(context, vision.id, 1).aggregateVersion, archived.aggregateVersion);
    const main = f.visions.create(context, { content: json({ statement: 'Main' }), status: 'approved_main' });
    assert.throws(() => f.visions.archive(context, main.id, main.aggregateVersion),
      (error: unknown) => error instanceof PlanningError && error.status === 409);
  } finally { f.core.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Goal progress aggregates persisted Task state and dependency blockers across its subtree without accepting the Goal', async () => {
  const f = await fixture();
  try {
    const root = f.goals.create(context, { kind: 'strategic', version: goalVersion('Root') });
    const child = f.goals.create(context, { kind: 'capability', parentGoalId: root.id, version: goalVersion('Child') });
    const prerequisite = f.tasks.create(context, { ...taskVersion('Root task', root.id),
      goalLinks: [{ goalId: root.id, relation: 'supports' }, { goalId: root.id, relation: 'informs' }] });
    const dependent = f.tasks.create(context, taskVersion('Child task', child.id));
    const cancelledDependent = f.tasks.create(context, taskVersion('Cancelled child task', child.id));
    const completedDependent = f.tasks.create(context, taskVersion('Completed child task', child.id));
    const uncertainTask = f.tasks.create(context, taskVersion('Reconciliation child task', child.id));
    f.tasks.addDependency(context, dependent.id, { prerequisiteTaskId: prerequisite.id, condition: 'ready',
      expectedVersion: dependent.aggregateVersion, idempotencyKey: 'goal-progress-blocker' });
    f.tasks.addDependency(context, cancelledDependent.id, { prerequisiteTaskId: prerequisite.id, condition: 'ready',
      expectedVersion: cancelledDependent.aggregateVersion, idempotencyKey: 'goal-progress-cancelled' });
    f.tasks.addDependency(context, completedDependent.id, { prerequisiteTaskId: prerequisite.id, condition: 'ready',
      expectedVersion: completedDependent.aggregateVersion, idempotencyKey: 'goal-progress-completed' });
    f.tasks.changeStatus(context, cancelledDependent.id, 2, 'cancelled', 'Task is no longer required');
    // Simulate an older persisted terminal Task whose dependency state remains unsatisfied.
    f.core.transaction(db => db.prepare("UPDATE execution_tasks SET work_status='completed', aggregate_version=aggregate_version+1 WHERE project_id=? AND id=?")
      .run(context.projectId, completedDependent.id));
    f.tasks.changeStatus(context, uncertainTask.id, 1, 'approved', 'Task is approved');
    f.tasks.changeStatus(context, uncertainTask.id, 2, 'ready', 'Task is ready');
    f.tasks.changeStatus(context, uncertainTask.id, 3, 'queued', 'Task is queued');
    f.tasks.changeStatus(context, uncertainTask.id, 4, 'in_progress', 'Task started');
    f.tasks.changeStatus(context, uncertainTask.id, 5, 'reconciliation_required', 'External outcome is unknown');

    const [summary] = f.tree.progress(context);
    assert.equal(summary.id, root.id);
    assert.equal(summary.progress.direct.totalTasks, 1);
    assert.equal(summary.progress.subtree.totalTasks, 5);
    assert.equal(summary.progress.subtree.completedTasks, 1);
    assert.equal(summary.progress.subtree.blockedTasks, 1);
    assert.equal(summary.progress.subtree.failedTasks, 0);
    assert.equal(summary.progress.subtree.reconciliationRequiredTasks, 1);
    assert.deepEqual(summary.progress.subtree.blockingTaskIds, [dependent.id]);
    assert.equal(summary.children[0].progress.direct.blockedTasks, 1);
    const shallowSummary = f.tree.progress(context, root.id, 0)[0];
    assert.equal(shallowSummary.children.length, 0);
    assert.equal(shallowSummary.progress.subtree.totalTasks, 5);
    assert.equal(f.goals.get(context, root.id).executionStatus, root.executionStatus);
  } finally { f.core.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Goal progress service requires both Goal and Task read permissions', async () => {
  const f = await fixture();
  try {
    const goalOnly = new GoalTreeService(f.projects, f.planning, new TestAuthorization(new Set(['task:read'])));
    const taskOnly = new GoalTreeService(f.projects, f.planning, new TestAuthorization(new Set(['goal:read'])));
    assert.throws(() => goalOnly.progress(context), (error: unknown) => error instanceof PlanningError && error.status === 403);
    assert.throws(() => taskOnly.progress(context), (error: unknown) => error instanceof PlanningError && error.status === 403);
  } finally { f.core.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Goal services enforce project scope, immutable history, archive retries, and complete sibling CAS', async () => {
  const f = await fixture();
  try {
    const rootA = f.goals.create(context, { kind: 'strategic', version: goalVersion('Root A') });
    const rootB = f.goals.create(context, { kind: 'strategic', version: goalVersion('Root B') });
    const child = f.goals.create(context, { kind: 'capability', parentGoalId: rootA.id, version: goalVersion('Child') });
    assert.deepEqual(f.tree.tree(context).map(item => item.title), ['Root A', 'Root B']);
    assert.deepEqual(f.tree.children(context, rootA.id).map(item => item.id), [child.id]);
    assert.deepEqual(f.tree.ancestors(context, child.id).map(item => item.id), [rootA.id]);
    assert.deepEqual(f.tree.leaves(context, rootA.id).map(item => item.id), [child.id]);

    const result = f.tree.move(context, rootB.id, { expectedVersion: rootB.aggregateVersion, parentGoalId: rootA.id,
      sourceGoalIds: [rootA.id, rootB.id], sourceExpectedVersions: { [rootA.id]: rootA.aggregateVersion, [rootB.id]: rootB.aggregateVersion },
      targetGoalIds: [child.id], targetExpectedVersions: { [child.id]: child.aggregateVersion } });
    assert.equal(result.parentGoalId, rootA.id);
    assert.deepEqual(f.tree.children(context, rootA.id).map(item => item.title), ['Child', 'Root B']);

    const currentA = f.goals.get(context, rootA.id);
    const currentB = f.goals.get(context, rootB.id);
    const currentChild = f.goals.get(context, child.id);
    assert.throws(() => f.tree.reorder(context, rootA.id, [rootB.id, child.id], { [child.id]: 1, [rootB.id]: currentB.aggregateVersion }),
      (error: unknown) => error instanceof PlanningError && error.code === 'CONFLICT');
    assert.deepEqual(f.tree.reorder(context, rootA.id, [rootB.id, child.id], {
      [child.id]: currentChild.aggregateVersion, [rootB.id]: currentB.aggregateVersion
    }).map(item => item.id), [rootB.id, child.id]);
    assert.throws(() => f.tree.move(context, rootA.id, { expectedVersion: currentA.aggregateVersion,
      parentGoalId: rootB.id, sourceGoalIds: [rootA.id], sourceExpectedVersions: { [rootA.id]: currentA.aggregateVersion },
      targetGoalIds: [rootB.id, child.id], targetExpectedVersions: { [rootB.id]: currentB.aggregateVersion, [child.id]: currentChild.aggregateVersion } }),
      (error: unknown) => error instanceof PlanningError && error.code === 'CONFLICT');

    const reorderedChild = f.goals.get(context, child.id);
    const archived = f.goals.archive(context, child.id, reorderedChild.aggregateVersion);
    assert.ok(archived.archivedAt);
    assert.equal(f.goals.archive(context, child.id, child.aggregateVersion).aggregateVersion, archived.aggregateVersion);
    assert.equal(f.planning.listGoalVersions(child.id).length, 1);
    assert.deepEqual(f.core.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally { f.core.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Requirement metadata uses optimistic versions and observations require a trusted source adapter', async () => {
  const f = await fixture();
  try {
    const reference = f.requirements.create(context, { sourceSystem: 'GitHub', externalId: 'REQ-1', metadata: json({ label: 'first' }) });
    const updated = f.requirements.updateMetadata(context, reference.id, 1, json({ label: 'second' }));
    assert.equal(updated.aggregateVersion, 2);
    assert.throws(() => f.requirements.updateMetadata(context, reference.id, 1, json({ label: 'stale' })),
      (error: unknown) => error instanceof PlanningError && error.code === 'CONFLICT');
    await assert.rejects(() => f.requirements.observe(context, reference.id),
      (error: unknown) => error instanceof PlanningError && error.code === 'TRUST_POLICY_REQUIRED');

    const provider = { observe: async () => ({ sourceSystem: 'github', snapshot: {
      sourceVersion: 'r1', lifecycle: 'baselined' as const, verification: 'verified' as const,
      acceptance: json({ criteria: [{ id: 'R-1', text: 'External source observation' }] }),
      snapshot: json({ sourceTitle: 'From trusted source' }), observedAt: '2026-12-27T10:00:00Z'
    } }) };
    const trusted = new RequirementService(f.projects, f.planning, f.authorization, provider, { allows: () => true });
    const observed = await trusted.observe(context, reference.id);
    assert.equal(observed.snapshot.verification, 'verified');
    assert.equal(trusted.acceptance(context, reference.id)?.criteria instanceof Array, true);
    assert.equal(trusted.snapshots(context, reference.id).length, 1);
    const blocked = new RequirementService(f.projects, f.planning, f.authorization, provider, { allows: () => false });
    await assert.rejects(() => blocked.observe(context, reference.id),
      (error: unknown) => error instanceof PlanningError && error.code === 'FORBIDDEN');

    const goal = f.goals.create(context, { kind: 'capability', version: goalVersion('Linked Goal') });
    trusted.link(context, goal.id, reference.id, 'supports');
    assert.equal(trusted.links(context, goal.id).length, 1);
    assert.equal(trusted.unlink(context, goal.id, reference.id, 'supports'), true);
    assert.equal(trusted.unlink(context, goal.id, reference.id, 'supports'), false);
    assert.deepEqual(f.core.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally { f.core.close(); await rm(f.directory, { recursive: true, force: true }); }
});
