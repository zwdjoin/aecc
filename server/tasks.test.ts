import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { DomainEventRepository } from './domain-events.js';
import { PlanningRepository, type TaskVersionInput } from './planning-repository.js';

const json = (value: Record<string, unknown> = {}) => ({ schema_version: 1 as const, ...value });
const input = (title = 'Ship a feature'): TaskVersionInput => ({ title, description: 'Implement and verify a product increment',
  workType: 'engineering', priority: 'high', scope: json({ in: ['API'], out: ['Provider dispatch'] }),
  definitionOfDone: json({ items: ['tests pass', 'reviewed'] }),
  acceptanceCriteria: json({ criteria: [{ id: 'AC-1', text: 'Task is visible and versioned' }] }) });
const context = { actor: { type: 'principal' as const, id: 'task-test-actor' }, correlationId: 'task-test-correlation' };

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-task-'));
  const db = new CoreDatabase(join(directory, 'core.sqlite'));
  const projects = new ProjectRepository(db); projects.create('Task Project', 'project-task'); projects.create('Other Project', 'project-other');
  const planning = new PlanningRepository(db);
  return { directory, db, projects, planning, events: new DomainEventRepository(db) };
}

test('Task creation, immutable revisions, scoped links and Domain Events are atomic', async () => {
  const f = await fixture();
  try {
    const goal = f.planning.createGoal({ projectId: 'project-task', kind: 'operational', version: {
      title: 'Goal', description: 'Goal', acceptance: json({ criteria: [{ id: 'A', text: 'Done' }] }),
      assumptions: json(), entryCriteria: json(), exitCriteria: json(), plannedWindow: json({ scheduled: false })
    } });
    const task = f.planning.createTask('project-task', { ...input('  Ship a feature  '), goalLinks: [{ goalId: goal.id, relation: 'supports' }] }, context);
    assert.equal(task.title, 'Ship a feature'); assert.equal(task.status, 'proposed'); assert.equal(task.aggregateVersion, 1);
    assert.deepEqual(task.goalLinks, [{ goalId: goal.id, relation: 'supports' }]);
    assert.equal(f.events.listAggregate('project-task', 'Task', task.id).total, 1);
    assert.equal(f.planning.reviseTask('project-task', task.id, 1, { ...input('Ship the scoped feature'), goalLinks: [{ goalId: goal.id, relation: 'supports' }] }, context), true);
    const revisions = f.planning.listTaskVersions('project-task', task.id);
    assert.equal(revisions.length, 2); assert.equal(revisions[0].title, 'Ship a feature');
    assert.notEqual(revisions[0].contentHash, revisions[1].contentHash);
    assert.equal(f.planning.reviseTask('project-task', task.id, 1, input('stale write'), context), false);
    assert.equal(f.events.listAggregate('project-task', 'Task', task.id).total, 2);
    const foreignGoal = f.planning.createGoal({ projectId: 'project-other', kind: 'operational', version: {
      title: 'Foreign Goal', description: 'Other project', acceptance: json({ criteria: [{ id: 'F', text: 'Done' }] }),
      assumptions: json(), entryCriteria: json(), exitCriteria: json(), plannedWindow: json({ scheduled: false })
    } });
    assert.throws(() => f.planning.createTask('project-task', { ...input(), goalLinks: [{ goalId: foreignGoal.id, relation: 'supports' }] }), /FOREIGN KEY/);
    assert.throws(() => f.planning.createTask('project-task', { ...input(), goalLinks: [{ goalId: 'missing', relation: 'supports' }] }), /FOREIGN KEY/);
    assert.throws(() => f.db.transaction(db => db.prepare("UPDATE execution_tasks SET work_status='unknown' WHERE id=?").run(task.id)), /CHECK constraint failed/);
    assert.throws(() => f.db.transaction(db => db.prepare("UPDATE execution_task_versions SET title='rewritten' WHERE id=?").run(task.currentVersionId)), /immutable/);
    assert.throws(() => f.db.transaction(db => db.prepare("UPDATE execution_task_version_goals SET relation_type='informs' WHERE task_id=?").run(task.id)), /immutable/);
    assert.equal(f.planning.listTasks('project-task').total, 1);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Task status transitions use compare-and-swap and block unverified completion', async () => {
  const f = await fixture();
  try {
    const task = f.planning.createTask('project-task', input(), context);
    assert.equal(f.planning.changeTaskStatus('project-task', task.id, 1, 'approved', 'definition reviewed', context), true);
    assert.equal(f.planning.changeTaskStatus('project-task', task.id, 1, 'cancelled', 'stale transition', context), false);
    assert.throws(() => f.planning.changeTaskStatus('project-task', task.id, 2, 'completed', 'done', context), /completion evidence contract/);
    assert.throws(() => f.planning.changeTaskStatus('project-task', task.id, 2, 'queued', 'skip ready', context), /Invalid Task status transition/);
    assert.equal(f.planning.getTask('project-task', task.id)?.status, 'approved');
    assert.equal(f.planning.listTasks('project-task').total, 1);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('concurrent Task transitions have a single CAS winner and event failure rolls back creation', async () => {
  const f = await fixture();
  try {
    const task = f.planning.createTask('project-task', input(), context);
    const results = await Promise.all([
      Promise.resolve().then(() => f.planning.changeTaskStatus('project-task', task.id, 1, 'approved', 'first', { ...context, correlationId: 'first' })),
      Promise.resolve().then(() => f.planning.changeTaskStatus('project-task', task.id, 1, 'cancelled', 'second', { ...context, correlationId: 'second' }))
    ]);
    assert.equal(results.filter(Boolean).length, 1);
    assert.equal(f.events.listAggregate('project-task', 'Task', task.id).total, 2);
    assert.throws(() => f.planning.createTask('project-task', input('event fails'), {
      actor: { type: 'principal', id: '' }, correlationId: 'bad-event'
    }));
    assert.equal(f.planning.listTasks('project-task').total, 1);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Task definition hash matches normalized persisted content and excludes extra fields', async () => {
  const f = await fixture();
  try {
    const original = input('  Hash me  ');
    const a = f.planning.createTask('project-task', original);
    const b = f.planning.createTask('project-task', { ...original, title: 'Hash me', extra: 'not persisted' } as TaskVersionInput);
    assert.equal(a.contentHash, b.contentHash);
    const rows = f.db.read(db => db.prepare(`SELECT title, description, work_type AS workType, priority, scope_json AS scopeJson,
      definition_of_done_json AS definitionOfDoneJson, acceptance_criteria_json AS acceptanceCriteriaJson
      FROM execution_task_versions WHERE id=?`).get(a.currentVersionId) as Record<string, string>);
    const canonical = (value: any): string => value === null || typeof value !== 'object' ? JSON.stringify(value)
      : Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
      : `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
    const persisted = { title: rows.title, description: rows.description, workType: rows.workType, priority: rows.priority,
      scope: JSON.parse(rows.scopeJson), definitionOfDone: JSON.parse(rows.definitionOfDoneJson), acceptanceCriteria: JSON.parse(rows.acceptanceCriteriaJson),
      goalLinks: [], requirementLinks: [] };
    assert.equal(createHash('sha256').update(canonical(persisted)).digest('hex'), a.contentHash);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Task backup and restore preserve versions, status, links and Domain Events', async () => {
  const f = await fixture();
  const backupPath = join(f.directory, 'backup.sqlite');
  try {
    const task = f.planning.createTask('project-task', input(), context);
    const prerequisite = f.planning.createTask('project-task', input('Backup prerequisite'), { ...context, correlationId: 'backup-prerequisite' });
    const dependency = f.planning.addTaskDependency('project-task', task.id, prerequisite.id, 'approved', 1, 'backup-dependency', context);
    f.planning.changeTaskStatus('project-task', prerequisite.id, 1, 'approved', 'approved for dependency', context);
    f.planning.changeTaskStatus('project-task', task.id, 2, 'approved', 'approved for work', context);
    await f.db.backup(backupPath);
    const restored = new CoreDatabase(backupPath);
    try {
      assert.equal(restored.integrityCheck().integrity, 'ok');
      const planning = new PlanningRepository(restored);
      assert.equal(planning.getTask('project-task', task.id)?.status, 'approved');
      assert.equal(planning.listTaskDependencies('project-task', task.id).dependencies[0].id, dependency.id);
      assert.equal(planning.listTaskVersions('project-task', task.id).length, 1);
      assert.equal(new DomainEventRepository(restored).listAggregate('project-task', 'Task', task.id).total, 3);
    } finally { restored.close(); }
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Task dependencies enforce scope, acyclic graph, idempotency, CAS and status gates', async () => {
  const f = await fixture();
  try {
    const prerequisite = f.planning.createTask('project-task', input('Prerequisite'), { ...context, correlationId: 'pre' });
    const dependent = f.planning.createTask('project-task', input('Dependent'), { ...context, correlationId: 'dep' });
    const edge = f.planning.addTaskDependency('project-task', dependent.id, prerequisite.id, 'approved', 1, 'edge-add', context);
    assert.equal(edge.satisfied, false);
    assert.equal(f.planning.addTaskDependency('project-task', dependent.id, prerequisite.id, 'approved', 1, 'edge-add', context).id, edge.id);
    assert.throws(() => f.planning.addTaskDependency('project-task', dependent.id, prerequisite.id, 'approved', 2, 'edge-add', context), /idempotency key conflicts/i);
    assert.throws(() => f.planning.changeTaskStatus('project-task', dependent.id, 2, 'approved', 'approve', context), /unsatisfied blocking dependencies/i);
    assert.throws(() => f.planning.addTaskDependency('project-task', prerequisite.id, dependent.id, 'approved', 1, 'cycle', context), /cycle/i);
    assert.throws(() => f.planning.addTaskDependency('project-task', dependent.id, 'foreign-task', 'approved', 2, 'foreign', context), /same Project/);
    assert.equal(f.planning.changeTaskStatus('project-task', prerequisite.id, 1, 'approved', 'approved', context), true);
    const view = f.planning.listTaskDependencies('project-task', dependent.id);
    assert.equal(view.taskVersion, 2); assert.equal(view.dependencies[0].satisfied, true);
    assert.equal(f.planning.changeTaskStatus('project-task', dependent.id, 2, 'approved', 'approve', context), true);
    assert.throws(() => f.planning.removeTaskDependency('project-task', dependent.id, edge.id, 2, 'remove-stale', context), /stale/i);
    f.planning.removeTaskDependency('project-task', dependent.id, edge.id, 3, 'remove-edge', context);
    f.planning.removeTaskDependency('project-task', dependent.id, edge.id, 3, 'remove-edge', context);
    assert.equal(f.planning.listTaskDependencies('project-task', dependent.id).dependencies.length, 0);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});
