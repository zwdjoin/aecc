import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { DomainEventRepository } from './domain-events.js';
import { HumanInterventionRepository, type InterventionInput } from './human-interventions.js';
import { PlanningRepository } from './planning-repository.js';
import { EvidenceRegistryRepository } from './evidence-registry.js';

const context = { actor: { type: 'principal' as const, id: 'human-reviewer' }, correlationId: 'intervention-test' };
function input(extra: Partial<InterventionInput> = {}): InterventionInput {
  return { category: 'decision', priority: 'high', title: 'Choose the next action', description: 'The task needs a human choice.',
    requestedDecision: 'Select whether to proceed.', idempotencyKey: 'open-1', ...extra };
}
async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-human-intervention-'));
  const db = new CoreDatabase(join(directory, 'core.sqlite'));
  const projects = new ProjectRepository(db);
  projects.create('Intervention project', 'project-intervention');
  projects.create('Other project', 'project-other');
  return { directory, db, repository: new HumanInterventionRepository(db), projects,
    planning: new PlanningRepository(db), events: new DomainEventRepository(db) };
}

test('Human Intervention create, idempotent resolution and project-scoped event history are atomic', async () => {
  const f = await fixture();
  try {
    const first = f.repository.create('project-intervention', input(), context);
    const retry = f.repository.create('project-intervention', input(), context);
    assert.deepEqual(retry, first);
    assert.equal(first.status, 'open');
    assert.equal(first.aggregateVersion, 1);
    assert.equal(f.events.listAggregate('project-intervention', 'HumanIntervention', first.id).total, 1);
    const decided = f.repository.decide('project-intervention', first.id, {
      status: 'resolved', rationale: 'The requested review was completed.', idempotencyKey: 'resolve-1', expectedVersion: 1
    }, 'human-reviewer', context);
    const retried = f.repository.decide('project-intervention', first.id, {
      status: 'resolved', rationale: 'The requested review was completed.', idempotencyKey: 'resolve-1', expectedVersion: 1
    }, 'human-reviewer', context);
    assert.deepEqual(retried, decided);
    assert.equal(decided.status, 'resolved');
    assert.equal(decided.aggregateVersion, 2);
    assert.deepEqual(decided.decisions.map(item => [item.outcome, item.actorId, item.rationale]),
      [['resolved', 'human-reviewer', 'The requested review was completed.']]);
    assert.throws(() => f.repository.decide('project-intervention', first.id, {
      status: 'dismissed', rationale: 'Different decision.', idempotencyKey: 'resolve-2', expectedVersion: 1
    }, 'human-reviewer', context), /Stale/);
    assert.throws(() => f.repository.create('project-intervention', input({ title: 'Different', idempotencyKey: 'open-1' }), context), /Idempotency/);
    assert.equal(f.repository.list('project-intervention').total, 1);
    assert.throws(() => f.db.transaction(db => db.prepare('DELETE FROM human_intervention_commands WHERE project_id=? AND idempotency_key=?')
      .run('project-intervention', 'open-1')), /immutable/);
    assert.equal(f.repository.list('project-other').total, 0);
    assert.deepEqual(f.db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Human Intervention rejects cross-project Task and Evidence references and rolls back failed Domain Events', async () => {
  const f = await fixture();
  try {
    const taskInput = { title: 'Other project task', description: 'Task scope', workType: 'engineering' as const, priority: 'normal' as const,
      scope: { schema_version: 1 as const }, definitionOfDone: { schema_version: 1 as const }, acceptanceCriteria: { schema_version: 1 as const } };
    const foreignTask = f.planning.createTask('project-other', taskInput);
    assert.throws(() => f.repository.create('project-intervention', input({ taskId: foreignTask.id }), context), /Task not found/);

    const evidence = new EvidenceRegistryRepository(f.db).createEvidence('project-other', {
      claim: 'Evidence belongs to another project.', sources: [{ sourceKind: 'manual', sourceRef: 'review-note' }]
    }, context);
    assert.throws(() => f.repository.create('project-intervention', input({ evidence: [
      { evidenceId: evidence.id, versionNo: 1, relation: 'supports' }
    ] }), context), /Evidence not found/);

    f.db.transaction(db => db.exec(`CREATE TRIGGER reject_intervention_event BEFORE INSERT ON integration_domain_events
      WHEN NEW.aggregate_type='HumanIntervention' BEGIN SELECT RAISE(ABORT, 'injected event failure'); END`));
    assert.throws(() => f.repository.create('project-intervention', input({ idempotencyKey: 'event-fails' }), context), /Domain Event append failed/);
    assert.equal(f.repository.list('project-intervention').total, 0);
    f.db.transaction(db => db.exec('DROP TRIGGER reject_intervention_event'));
    const created = f.repository.create('project-intervention', input({ idempotencyKey: 'event-fails' }), context);
    assert.equal(created.status, 'open');
    assert.equal(f.events.listAggregate('project-intervention', 'HumanIntervention', created.id).total, 1);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('competing Human Intervention decisions have one CAS winner', async () => {
  const f = await fixture();
  try {
    const intervention = f.repository.create('project-intervention', input(), context);
    const results = await Promise.allSettled([
      Promise.resolve().then(() => f.repository.decide('project-intervention', intervention.id, {
        status: 'resolved', rationale: 'Resolved after review.', idempotencyKey: 'decision-a', expectedVersion: 1
      }, 'reviewer-a', { ...context, correlationId: 'decision-a' })),
      Promise.resolve().then(() => f.repository.decide('project-intervention', intervention.id, {
        status: 'dismissed', rationale: 'Dismissed after review.', idempotencyKey: 'decision-b', expectedVersion: 1
      }, 'reviewer-b', { ...context, correlationId: 'decision-b' }))
    ]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(f.repository.get('project-intervention', intervention.id)?.aggregateVersion, 2);
    assert.equal(f.events.listAggregate('project-intervention', 'HumanIntervention', intervention.id).total, 2);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Human Intervention records survive online backup and restore with valid constraints', async () => {
  const f = await fixture();
  const backupPath = join(f.directory, 'interventions-backup.sqlite');
  try {
    const intervention = f.repository.create('project-intervention', input(), context);
    f.repository.decide('project-intervention', intervention.id, {
      status: 'dismissed', rationale: 'The request is no longer needed.', idempotencyKey: 'dismiss-1', expectedVersion: 1
    }, 'human-reviewer', context);
    await f.db.backup(backupPath);
    const restored = new CoreDatabase(backupPath);
    try {
      assert.deepEqual(restored.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
      assert.equal(new HumanInterventionRepository(restored).get('project-intervention', intervention.id)?.status, 'dismissed');
      assert.equal(new DomainEventRepository(restored).listAggregate('project-intervention', 'HumanIntervention', intervention.id).total, 2);
    } finally { restored.close(); }
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});
