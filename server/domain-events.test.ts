import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { DomainEventRepository } from './domain-events.js';
import { GoalDependencyService, GoalService, GoalTreeService, RequirementService, VisionService, type PlanningAuthorization } from './planning-application.js';
import { PlanningRepository, type JsonObject } from './planning-repository.js';

const json = (value: Record<string, unknown> = {}): JsonObject => ({ schema_version: 1, ...value });
const version = (title: string) => ({ title, description: `${title} description`, acceptance: json({ criteria: [] }),
  assumptions: json(), entryCriteria: json(), exitCriteria: json(), plannedWindow: json({ scheduled: false }) });

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-domain-events-'));
  const db = new CoreDatabase(join(directory, 'events.sqlite'));
  const projects = new ProjectRepository(db);
  const project = projects.create('Event project', 'event-project');
  const other = projects.create('Other project', 'other-event-project');
  const planning = new PlanningRepository(db);
  const authorization: PlanningAuthorization = { assertAllowed: () => undefined };
  const context = { principalId: 'principal-event-1', projectId: project.id, correlationId: 'request-event-1' };
  return { directory, db, projects, project, other, planning, context, authorization };
}

test('planning commands append versioned Domain Events in their project and aggregate histories', async () => {
  const f = await fixture();
  try {
    const visions = new VisionService(f.projects, f.planning, f.authorization);
    const goals = new GoalService(f.projects, f.planning, f.authorization);
    const dependencies = new GoalDependencyService(f.projects, f.planning, f.authorization);
    const requirements = new RequirementService(f.projects, f.planning, f.authorization);
    const vision = visions.create(f.context, { content: json({ statement: 'Auditable planning' }) });
    visions.revise(f.context, vision.id, 1, json({ statement: 'Auditable planning, revised' }));
    const first = goals.create(f.context, { kind: 'stage', version: version('First') });
    const second = goals.create(f.context, { kind: 'stage', version: version('Second') });
    const graph = dependencies.add(f.context, { predecessorGoalId: first.id, successorGoalId: second.id,
      type: 'prerequisite', expectedGraphVersion: 1 });
    dependencies.remove(f.context, graph.dependencies[0].id, graph.graphVersion);
    const requirement = requirements.create(f.context, { sourceSystem: 'github', externalId: 'REQ-EVENT', metadata: json() });
    requirements.updateMetadata(f.context, requirement.id, 1, json({ note: 'updated' }));
    requirements.link(f.context, first.id, requirement.id, 'supports');
    requirements.unlink(f.context, first.id, requirement.id, 'supports');
    const snapshotInput = { sourceVersion: 'r1', lifecycle: 'baselined' as const, verification: 'unverified' as const,
      acceptance: json({ criteria: [{ id: 'A', text: 'Reviewed' }] }), snapshot: json({ title: 'Evidence source' }),
      observedAt: '2026-12-27T12:00:00.000Z' };
    f.planning.observeRequirement({ projectId: f.project.id, sourceSystem: 'github', externalId: 'REQ-EVENT',
      snapshot: snapshotInput, eventContext: { actor: { type: 'principal', id: f.context.principalId },
        correlationId: f.context.correlationId! } });
    const parent = goals.create(f.context, { kind: 'capability', version: version('Tree parent') });
    const child = goals.create(f.context, { kind: 'milestone', parentGoalId: parent.id, version: version('Tree child') });
    const allGoals = f.planning.listGoals(f.project.id);
    const sourceGoals = allGoals.filter(item => item.parentGoalId === parent.id);
    const targetGoals = allGoals.filter(item => item.parentGoalId === null);
    new GoalTreeService(f.projects, f.planning, f.authorization).move(f.context, child.id, {
      expectedVersion: child.aggregateVersion, parentGoalId: null,
      sourceGoalIds: sourceGoals.map(item => item.id), sourceExpectedVersions: Object.fromEntries(sourceGoals.map(item => [item.id, item.aggregateVersion])),
      targetGoalIds: targetGoals.map(item => item.id), targetExpectedVersions: Object.fromEntries(targetGoals.map(item => [item.id, item.aggregateVersion]))
    });
    f.planning.observeRequirement({ projectId: f.project.id, sourceSystem: 'github', externalId: 'REQ-EVENT',
      snapshot: snapshotInput, eventContext: { actor: { type: 'principal', id: f.context.principalId },
        correlationId: f.context.correlationId! } });

    const events = new DomainEventRepository(f.db);
    const projectPage = events.listProject(f.project.id, { limit: 3 });
    assert.equal(projectPage.total, 17);
    assert.equal(projectPage.events.length, 3);
    assert.ok(projectPage.nextOffset !== null);
    assert.ok(projectPage.events.every(event => event.projectId === f.project.id));
    const all = events.listProject(f.project.id, { limit: 20 }).events;
    assert.deepEqual(all.map(event => event.eventType).sort(), [
      'GoalCreated', 'GoalCreated', 'GoalDependencyAdded', 'GoalDependencyRemoved', 'VisionCreated', 'VisionVersionCreated',
      'RequirementReferenceCreated', 'RequirementReferenceMetadataUpdated', 'RequirementObserved',
      'GoalCreated', 'GoalCreated', 'GoalMoved', 'GoalSiblingOrderChanged', 'GoalSiblingOrderChanged', 'GoalSiblingOrderChanged',
      'GoalRequirementLinked', 'GoalRequirementUnlinked'
    ].sort());
    assert.ok(all.every(event => event.actor.id === f.context.principalId));
    assert.ok(all.every(event => event.correlationId === f.context.correlationId));
    assert.ok(all.every(event => event.source === 'aecc' && event.schemaVersion === 1));
    const visionHistory = events.listAggregate(f.project.id, 'Vision', vision.id, { limit: 10 });
    assert.equal(visionHistory.total, 2);
    assert.deepEqual(visionHistory.events.map(event => event.aggregateVersion), [2, 1]);
    assert.equal(events.listProject(f.other.id).total, 0);
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('event write failure rolls back the business mutation and stale commands emit no event', async () => {
  const f = await fixture();
  try {
    f.db.transaction(db => db.exec(`CREATE TRIGGER reject_domain_event BEFORE INSERT ON integration_domain_events
      BEGIN SELECT RAISE(ABORT, 'event audit insert failed'); END`));
    assert.throws(() => f.planning.createGoal({ projectId: f.project.id, kind: 'stage', version: version('Must roll back'),
        eventContext: { actor: { type: 'principal', id: f.context.principalId }, correlationId: f.context.correlationId! } }), /Domain Event append failed/);
    assert.equal(f.planning.listGoals(f.project.id).length, 0);
    assert.equal(new DomainEventRepository(f.db).listProject(f.project.id).total, 0);
    f.db.transaction(db => db.exec('DROP TRIGGER reject_domain_event'));

    const goals = new GoalService(f.projects, f.planning, f.authorization);
    const goal = goals.create(f.context, { kind: 'stage', version: version('Committed') });
    const before = new DomainEventRepository(f.db).listAggregate(f.project.id, 'Goal', goal.id).total;
    assert.throws(() => goals.revise(f.context, goal.id, 7, version('Stale')), /version conflict/i);
    assert.equal(new DomainEventRepository(f.db).listAggregate(f.project.id, 'Goal', goal.id).total, before);
    assert.equal(f.planning.getGoal(goal.id)?.aggregateVersion, 1);
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Domain Event append log rejects updates and deletes', async () => {
  const f = await fixture();
  try {
    const goal = new GoalService(f.projects, f.planning, f.authorization).create(f.context, {
      kind: 'stage', version: version('Immutable event')
    });
    const event = new DomainEventRepository(f.db).listAggregate(f.project.id, 'Goal', goal.id).events[0];
    assert.throws(() => f.db.transaction(db => db.prepare('UPDATE integration_domain_events SET event_type = ? WHERE event_id = ?').run('Changed', event.eventId)), /immutable/i);
    assert.throws(() => f.db.transaction(db => db.prepare('DELETE FROM integration_domain_events WHERE event_id = ?').run(event.eventId)), /immutable/i);
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});
