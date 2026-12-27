import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { createApp } from './app.js';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { PlanningRepository } from './planning-repository.js';

const version = { title: 'API Goal', description: 'API description',
  acceptance: { schema_version: 1, criteria: [{ id: 'AC-1', text: 'A result exists' }] },
  assumptions: { schema_version: 1 }, entryCriteria: { schema_version: 1 },
  exitCriteria: { schema_version: 1 }, plannedWindow: { schema_version: 1, scheduled: false } };

async function start(withPlanning = true) {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-planning-api-'));
  const db = new CoreDatabase(join(directory, 'api.sqlite'));
  const projects = new ProjectRepository(db);
  projects.create('API project', 'project-api');
  projects.create('Other project', 'project-other');
  const planning = new PlanningRepository(db);
  const app = createApp(withPlanning ? { planningApi: {
    projects,
    planning,
    identity: {
      resolvePrincipal: request => request.get('x-test-auth') === 'ok' ? { id: 'server-test-actor' } : null,
      authorize: (_principal, projectId) => projectId === 'project-api'
    }
  } } : {});
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { directory, db, server, base };
}

test('injectable Planning HTTP API uses server context, scopes resources, and returns request IDs', async () => {
  const f = await start();
  try {
    const unauthenticated = await fetch(`${f.base}/api/v1/projects/project-api/visions`);
    assert.equal(unauthenticated.status, 401);
    assert.equal((await unauthenticated.json() as any).error.code, 'UNAUTHENTICATED');
    assert.ok(unauthenticated.headers.get('x-request-id'));

    const forbidden = await fetch(`${f.base}/api/v1/projects/project-other/visions`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json() as any).error.code, 'FORBIDDEN');

    const createdVision = await fetch(`${f.base}/api/v1/projects/project-api/visions`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ content: { schema_version: 1, statement: 'Scoped Vision' }, principalId: 'forged-user', projectId: 'project-other' })
    });
    assert.equal(createdVision.status, 201);
    const vision = await createdVision.json() as any;
    assert.equal(vision.projectId, 'project-api');
    assert.equal(vision.principalId, undefined);

    const activity = await fetch(`${f.base}/api/v1/projects/project-api/events?limit=10`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal(activity.status, 200);
    const activityPage = await activity.json() as any;
    const visionEvent = activityPage.events.find((event: any) => event.eventType === 'VisionCreated' && event.aggregateId === vision.id);
    assert.ok(visionEvent);
    assert.equal(visionEvent.actor.id, 'server-test-actor');
    assert.equal(visionEvent.correlationId, createdVision.headers.get('x-request-id'));
    assert.equal(visionEvent.projectId, 'project-api');
    const aggregateEvents = await fetch(`${f.base}/api/v1/projects/project-api/aggregates/Vision/${vision.id}/events`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal((await aggregateEvents.json() as any).total, 1);
    const unauthorizedEvents = await fetch(`${f.base}/api/v1/projects/project-api/events`);
    assert.equal(unauthorizedEvents.status, 401);

    const createdGoal = await fetch(`${f.base}/api/v1/projects/project-api/goals`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ kind: 'capability', version, projectId: 'project-other', principalId: 'forged-user', role: 'admin' })
    });
    assert.equal(createdGoal.status, 201);
    const goal = await createdGoal.json() as any;
    assert.equal(goal.projectId, 'project-api');
    assert.equal(goal.principalId, undefined);
    assert.equal(goal.aggregateVersion, 1);

    const secondResponse = await fetch(`${f.base}/api/v1/projects/project-api/goals`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ kind: 'stage', version: { ...version, title: 'Second API Goal' } })
    });
    const secondGoal = await secondResponse.json() as any;
    const dependencyResponse = await fetch(`${f.base}/api/v1/projects/project-api/goal-dependencies`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ predecessorGoalId: goal.id, successorGoalId: secondGoal.id,
        type: 'prerequisite', expectedGraphVersion: 1 })
    });
    assert.equal(dependencyResponse.status, 201);
    const graph = await dependencyResponse.json() as any;
    assert.equal(graph.graphVersion, 2);
    assert.equal(graph.dependencies[0].satisfaction, 'unknown');
    const readGraph = await fetch(`${f.base}/api/v1/projects/project-api/goal-dependencies`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal((await readGraph.json() as any).dependencies.length, 1);
    const staleDependency = await fetch(`${f.base}/api/v1/projects/project-api/goal-dependencies`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ predecessorGoalId: secondGoal.id, successorGoalId: goal.id,
        type: 'blocking', expectedGraphVersion: 1 })
    });
    assert.equal(staleDependency.status, 409);
    const removedDependency = await fetch(`${f.base}/api/v1/projects/project-api/goal-dependencies/${graph.dependencies[0].id}`, {
      method: 'DELETE', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ expectedGraphVersion: 2 })
    });
    assert.equal(removedDependency.status, 200);
    assert.equal((await removedDependency.json() as any).graphVersion, 3);

    const revised = await fetch(`${f.base}/api/v1/projects/project-api/goals/${goal.id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ expectedVersion: 1, version: { ...version, title: 'Revised API Goal' } })
    });
    assert.equal(revised.status, 200);
    assert.equal((await revised.json() as any).versionNo, 2);
    const stale = await fetch(`${f.base}/api/v1/projects/project-api/goals/${goal.id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ expectedVersion: 1, version })
    });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json() as any).error.code, 'CONFLICT');

    const malformed = await fetch(`${f.base}/api/v1/projects/project-api/goals`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' }, body: '{bad json'
    });
    assert.equal(malformed.status, 400);
    assert.equal((await malformed.json() as any).error.code, 'INVALID_INPUT');
    assert.ok(malformed.headers.get('x-request-id'));

    const reference = await fetch(`${f.base}/api/v1/projects/project-api/requirements`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ sourceSystem: 'github', externalId: 'REQ-1', metadata: { schema_version: 1 } })
    });
    assert.equal(reference.status, 201);
    const requirement = await reference.json() as any;
    const observation = await fetch(`${f.base}/api/v1/projects/project-api/requirements/${requirement.id}/observe`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' }, body: '{}'
    });
    assert.equal(observation.status, 503);
    assert.equal((await observation.json() as any).error.code, 'TRUST_POLICY_REQUIRED');
    const wrongProject = await fetch(`${f.base}/api/v1/projects/project-api/goals/does-not-exist`);
    assert.equal(wrongProject.status, 401);
  } finally { await new Promise<void>(resolve => f.server.close(() => resolve())); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('default production app does not mount an unconfigured planning identity adapter', async () => {
  const f = await start(false);
  try {
    const response = await fetch(`${f.base}/api/v1/projects/project-api/visions`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal(response.status, 404);
    assert.equal((await response.json() as any).error.code, 'NOT_FOUND');
  } finally { await new Promise<void>(resolve => f.server.close(() => resolve())); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});
