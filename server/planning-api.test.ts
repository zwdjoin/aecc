import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { createApp } from './app.js';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { EvidenceRegistryRepository } from './evidence-registry.js';
import { AcceptanceEngineRepository } from './acceptance-engine.js';
import { PlanningRepository } from './planning-repository.js';
import { HumanInterventionRepository } from './human-interventions.js';
import { ExecutionRunRepository } from './execution-runs.js';
import type { RunAttemptObservationVerifier } from './planning-api.js';
import { MembershipPlanningIdentity, ProjectMembershipRepository } from './project-memberships.js';
import { AuthorizationGrantRepository } from './authorization-grants.js';
import type { PlanningPermission } from './planning-application.js';

const version = { title: 'API Goal', description: 'API description',
  acceptance: { schema_version: 1, criteria: [{ id: 'AC-1', text: 'A result exists' }] },
  assumptions: { schema_version: 1 }, entryCriteria: { schema_version: 1 },
  exitCriteria: { schema_version: 1 }, plannedWindow: { schema_version: 1, scheduled: false } };

async function start(withPlanning = true, deniedPermissions: string[] = [], runAttemptObservationVerifier?: RunAttemptObservationVerifier,
  resolvedPrincipal: unknown = { id: 'server-test-actor', kind: 'human_user', issuer: 'aecc.test' },
  authorizationDecision?: (principal: { id: string; kind: string; issuer: string }, projectId: string, permission: string) => boolean,
  membershipAuthorization = false,
  membershipPermissions: readonly PlanningPermission[] = ['vision:read', 'membership:read', 'membership:manage', 'event:read']) {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-planning-api-'));
  const db = new CoreDatabase(join(directory, 'api.sqlite'));
  const projects = new ProjectRepository(db);
  projects.create('API project', 'project-api');
  projects.create('Other project', 'project-other');
  const planning = new PlanningRepository(db);
  const memberships = new ProjectMembershipRepository(db);
  if (membershipAuthorization) memberships.add('project-api', resolvedPrincipal, 'operator', resolvedPrincipal,
    { correlationId: 'membership-api-fixture' });
  const grants = new AuthorizationGrantRepository(db, () => new Date('2026-12-29T08:00:00.000Z'), {
    canCreate: input => input.credential === 'test-grant-credential' ? resolvedPrincipal as any : null,
    canRevoke: input => input.credential === 'test-grant-credential' ? resolvedPrincipal as any : null
  });
  if (membershipAuthorization) for (const permission of new Set(membershipPermissions)) {
    grants.create('project-api', { principal: resolvedPrincipal as any, permission,
      resourceScope: { schema_version: 1, resourceType: 'project', resourceId: 'project-api' },
      expiresAt: '2027-01-01T00:00:00.000Z', idempotencyKey: `planning-api-${permission.replaceAll(':', '-')}` },
      { correlationId: `planning-api-grant-${permission}` }, 'test-grant-credential');
  }
  const authorizedPrincipals: Array<{ id: string; kind: string; issuer: string }> = [];
  const app = createApp(withPlanning ? { planningApi: {
    projects,
    planning,
    evidence: new EvidenceRegistryRepository(db),
    acceptance: new AcceptanceEngineRepository(db),
    interventions: new HumanInterventionRepository(db),
    executionRuns: new ExecutionRunRepository(db),
    memberships,
    runAttemptObservationVerifier,
    identity: membershipAuthorization ? new MembershipPlanningIdentity({
      resolvePrincipal: request => request.get('x-test-auth') === 'ok' ? resolvedPrincipal : null
    }, memberships, { operator: membershipPermissions }, grants) : {
      resolvePrincipal: request => request.get('x-test-auth') === 'ok' ? resolvedPrincipal : null,
      authorize: (principal, projectId, permission) => {
        authorizedPrincipals.push(principal);
        if (authorizationDecision) return authorizationDecision(principal, projectId, permission);
        return projectId === 'project-api' && !deniedPermissions.includes(permission);
      }
    }
    } } : {});
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { directory, db, server, base, authorizedPrincipals, memberships };
}

test('Planning-only identity is not accepted as root application authorization', async () => {
  const f = await start();
  try {
    const response = await fetch(`${f.base}/api/projects`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal(response.status, 401);
  } finally {
    f.server.close();
    await once(f.server, 'close');
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('membership-backed Planning API uses one live project authorization snapshot and revocation blocks the next request', async () => {
  const principal = { id: 'membership-user', kind: 'human_user' as const, issuer: 'aecc-local' };
  const f = await start(true, [], undefined, principal, undefined, true);
  try {
    assert.equal((await fetch(`${f.base}/api/v1/projects/project-api/visions`, { headers: { 'x-test-auth': 'ok' } })).status, 200);
    assert.equal((await fetch(`${f.base}/api/v1/projects/project-other/visions`, { headers: { 'x-test-auth': 'ok' } })).status, 403);
    const membership = f.memberships.get('project-api', principal)!;
    assert.equal(f.memberships.transitionStatus('project-api', membership.id, membership.version, 'revoked', principal.id,
      { correlationId: 'membership-api-revoke' }, 'test revocation')?.status, 'revoked');
    assert.equal((await fetch(`${f.base}/api/v1/projects/project-api/visions`, { headers: { 'x-test-auth': 'ok' } })).status, 403);
    assert.equal((await fetch(`${f.base}/api/v1/projects/project-api/visions`)).status, 401);
  } finally {
    f.server.close();
    await once(f.server, 'close');
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('membership API lists and revokes only under explicit permissions and records immutable Domain Events', async () => {
  const admin = { id: 'membership-admin', kind: 'human_user' as const, issuer: 'aecc-local' };
  const target = { id: 'membership-target', kind: 'human_user' as const, issuer: 'aecc-local' };
  const f = await start(true, [], undefined, admin, undefined, true);
  try {
    const member = f.memberships.add('project-api', target, 'operator', admin, { correlationId: 'membership-api-target' });
    const listing = await fetch(`${f.base}/api/v1/projects/project-api/memberships`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal(listing.status, 200);
    assert.equal((await fetch(`${f.base}/api/v1/projects/project-other/memberships`, { headers: { 'x-test-auth': 'ok' } })).status, 403);
    const payload = await listing.json() as any;
    assert.equal(payload.memberships.length, 2);
    assert.ok(payload.memberships.some((row: any) => row.id === member.id));
    assert.equal(JSON.stringify(payload).includes('credential'), false);
    const revoked = await fetch(`${f.base}/api/v1/projects/project-api/memberships/${member.id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ expectedVersion: 1, status: 'revoked', reason: 'Access ended' })
    });
    assert.equal(revoked.status, 200);
    assert.equal((await revoked.json() as any).status, 'revoked');
    const history = await fetch(`${f.base}/api/v1/projects/project-api/aggregates/ProjectMembership/${member.id}/events`, {
      headers: { 'x-test-auth': 'ok' }
    });
    const events = await history.json() as any;
    assert.equal(events.total, 2);
    assert.deepEqual(events.events.map((event: any) => event.eventType).sort(), ['ProjectMembershipCreated', 'ProjectMembershipStatusChanged']);
    const statusEvent = events.events.find((event: any) => event.eventType === 'ProjectMembershipStatusChanged');
    assert.equal(statusEvent.actor.id, admin.id);
    assert.equal(statusEvent.payload.reason, 'Access ended');
    assert.equal(JSON.stringify(events).includes('secret-token'), false);
    const stale = await fetch(`${f.base}/api/v1/projects/project-api/memberships/${member.id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ expectedVersion: 1, status: 'revoked', reason: 'Retry' })
    });
    assert.equal(stale.status, 409);
  } finally {
    f.server.close();
    await once(f.server, 'close');
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('membership API denies a project member without the membership management permission', async () => {
  const admin = { id: 'membership-reader', kind: 'human_user' as const, issuer: 'aecc-local' };
  const target = { id: 'membership-target-2', kind: 'human_user' as const, issuer: 'aecc-local' };
  const f = await start(true, [], undefined, admin, undefined, true, ['membership:read']);
  try {
    const member = f.memberships.add('project-api', target, 'operator', admin, { correlationId: 'membership-reader-target' });
    const response = await fetch(`${f.base}/api/v1/projects/project-api/memberships/${member.id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ expectedVersion: 1, status: 'revoked', reason: 'Attempt without permission' })
    });
    assert.equal(response.status, 403);
    assert.equal(f.memberships.getById('project-api', member.id)?.status, 'active');
  } finally {
    f.server.close();
    await once(f.server, 'close');
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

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
    assert.ok(f.authorizedPrincipals.length > 0);
    assert.ok(f.authorizedPrincipals.every(principal => principal.kind === 'human_user' && principal.issuer === 'aecc.test'));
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

    const progressResponse = await fetch(`${f.base}/api/v1/projects/project-api/goal-tree/progress`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal(progressResponse.status, 200);
    const progressTree = await progressResponse.json() as any;
    assert.equal(progressTree.tree[0].id, goal.id);
    assert.equal(progressTree.tree[0].progress.direct.totalTasks, 0);
    assert.equal(progressTree.tree[0].progress.subtree.blockedTasks, 0);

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

test('Planning API rejects malformed resolver principals before project authorization', async () => {
  const f = await start(true, [], undefined, { id: 'spoofed', kind: 'human_user', issuer: 'aecc.test', role: 'admin' });
  try {
    const response = await fetch(`${f.base}/api/v1/projects/project-api/visions`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal(response.status, 401);
    assert.equal((await response.json() as any).error.code, 'UNAUTHENTICATED');
    assert.equal(f.authorizedPrincipals.length, 0);
  } finally {
    await new Promise<void>(resolve => f.server.close(() => resolve()));
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Planning API evaluates the route permission once and carries that decision into services', async () => {
  let visionReadChecks = 0;
  const f = await start(true, [], undefined, undefined, (_principal, projectId, permission) => {
    if (projectId !== 'project-api') return false;
    if (permission === 'vision:read') return ++visionReadChecks === 1;
    return false;
  });
  try {
    const response = await fetch(`${f.base}/api/v1/projects/project-api/visions`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal(response.status, 200);
    assert.equal(visionReadChecks, 1);
  } finally {
    await new Promise<void>(resolve => f.server.close(() => resolve()));
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('default production app does not mount an unconfigured planning identity adapter', async () => {
  const f = await start(false);
  try {
    const response = await fetch(`${f.base}/api/v1/projects/project-api/visions`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal(response.status, 404);
    assert.equal((await response.json() as any).error.code, 'NOT_FOUND');
    assert.equal((await fetch(`${f.base}/api/v1/projects/project-api/goal-tree/progress`, { headers: { 'x-test-auth': 'ok' } })).status, 404);
  } finally { await new Promise<void>(resolve => f.server.close(() => resolve())); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Run Attempt API returns paginated immutable history and requires trusted run:observe context', async () => {
  const f = await start(true, [], { verifyObservation: request => request.get('x-test-runtime-source') === 'trusted-test-runtime' });
  const headers = { 'content-type': 'application/json', 'x-test-auth': 'ok' };
  const observationHeaders = { ...headers, 'x-test-runtime-source': 'trusted-test-runtime' };
  try {
    const planning = new PlanningRepository(f.db);
    const task = planning.createTask('project-api', { title: 'Attempt API task', description: 'Test-only plan.',
      workType: 'engineering', priority: 'normal', scope: { schema_version: 1, statement: 'Test the API.' },
      definitionOfDone: { schema_version: 1 }, acceptanceCriteria: { schema_version: 1, criteria: [] } },
      { actor: { type: 'principal', id: 'server-test-actor' }, correlationId: 'attempt-api-task' });
    const planResponse = await fetch(`${f.base}/api/v1/projects/project-api/execution-plans`, { method: 'POST', headers,
      body: JSON.stringify({ taskId: task.id, taskVersionId: task.currentVersionId, sourceBaseSha: 'a'.repeat(40),
        permissions: { schema_version: 1, scopes: [] }, budget: { schema_version: 1 }, context: { schema_version: 1 },
        idempotencyKey: 'attempt-api-plan' }) });
    assert.equal(planResponse.status, 201);
    const plan = await planResponse.json() as { id: string };
    const runResponse = await fetch(`${f.base}/api/v1/projects/project-api/runs`, { method: 'POST', headers,
      body: JSON.stringify({ planId: plan.id, idempotencyKey: 'attempt-api-run' }) });
    assert.equal(runResponse.status, 201);
    const run = await runResponse.json() as { id: string; aggregateVersion: number };
    const preparedResponse = await fetch(`${f.base}/api/v1/projects/project-api/runs/${run.id}/prepare`, { method: 'POST', headers,
      body: JSON.stringify({ expectedVersion: 1, baseSha: 'b'.repeat(40), context: { schema_version: 1 }, idempotencyKey: 'attempt-api-prepare' }) });
    assert.equal(preparedResponse.status, 200);
    const attemptResponse = await fetch(`${f.base}/api/v1/projects/project-api/runs/${run.id}/attempts`, { method: 'POST', headers,
      body: JSON.stringify({ expectedRunVersion: 2, idempotencyKey: 'attempt-api-start' }) });
    assert.equal(attemptResponse.status, 201);
    const attempt = await attemptResponse.json() as { id: string; status: string; aggregateVersion: number };
    const observed = await fetch(`${f.base}/api/v1/projects/project-api/runs/${run.id}/attempts/${attempt.id}/observations`, { method: 'POST', headers: observationHeaders,
      body: JSON.stringify({ expectedVersion: 1, status: 'succeeded', result: { schema_version: 1, artifactRefs: [] },
        idempotencyKey: 'attempt-api-success' }) });
    assert.equal(observed.status, 200);
    const detail = await fetch(`${f.base}/api/v1/projects/project-api/runs/${run.id}`, { headers });
    const record = await detail.json() as { status: string; attemptCount: number; latestAttempt: { id: string; status: string };
      transitionsNextOffset: number | null };
    assert.equal(record.status, 'succeeded'); assert.equal(record.attemptCount, 1);
    assert.equal(record.latestAttempt.id, attempt.id); assert.equal(record.latestAttempt.status, 'succeeded');
    const transitionsPage = await fetch(`${f.base}/api/v1/projects/project-api/runs/${run.id}/transitions?offset=1&limit=1`, { headers });
    const transitionPage = await transitionsPage.json() as { items: unknown[]; total: number; nextOffset: number | null };
    assert.equal(transitionPage.total, 3); assert.equal(transitionPage.items.length, 1); assert.equal(transitionPage.nextOffset, 2);
    const attemptsPage = await fetch(`${f.base}/api/v1/projects/project-api/runs/${run.id}/attempts?offset=0&limit=1`, { headers });
    const attempts = await attemptsPage.json() as { items: Array<{ id: string; status: string }>; total: number; nextOffset: number | null };
    assert.equal(attempts.total, 1); assert.equal(attempts.items[0].id, attempt.id); assert.equal(attempts.nextOffset, null);
    const attemptEvents = await fetch(`${f.base}/api/v1/projects/project-api/runs/${run.id}/attempts/${attempt.id}/events?offset=0&limit=1`, { headers });
    const eventPage = await attemptEvents.json() as { items: unknown[]; total: number; nextOffset: number | null };
    assert.equal(eventPage.total, 2); assert.equal(eventPage.items.length, 1); assert.equal(eventPage.nextOffset, 1);
    const denied = await fetch(`${f.base}/api/v1/projects/project-api/runs/${run.id}/attempts`, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedRunVersion: 5, idempotencyKey: 'no-auth' }) });
    assert.equal(denied.status, 401);
    const cancelPlanResponse = await fetch(`${f.base}/api/v1/projects/project-api/execution-plans`, { method: 'POST', headers,
      body: JSON.stringify({ taskId: task.id, taskVersionId: task.currentVersionId, sourceBaseSha: 'c'.repeat(40),
        permissions: { schema_version: 1, scopes: [] }, budget: { schema_version: 1 }, context: { schema_version: 1 },
        idempotencyKey: 'attempt-api-cancel-plan' }) });
    const cancelPlan = await cancelPlanResponse.json() as { id: string };
    const cancelRunResponse = await fetch(`${f.base}/api/v1/projects/project-api/runs`, { method: 'POST', headers,
      body: JSON.stringify({ planId: cancelPlan.id, idempotencyKey: 'attempt-api-cancel-run' }) });
    const cancelRun = await cancelRunResponse.json() as { id: string };
    await fetch(`${f.base}/api/v1/projects/project-api/runs/${cancelRun.id}/prepare`, { method: 'POST', headers,
      body: JSON.stringify({ expectedVersion: 1, baseSha: 'd'.repeat(40), context: { schema_version: 1 }, idempotencyKey: 'attempt-api-cancel-prepare' }) });
    const cancelAttemptResponse = await fetch(`${f.base}/api/v1/projects/project-api/runs/${cancelRun.id}/attempts`, { method: 'POST', headers,
      body: JSON.stringify({ expectedRunVersion: 2, idempotencyKey: 'attempt-api-cancel-start' }) });
    const cancelAttempt = await cancelAttemptResponse.json() as { id: string };
    const emptyCancelRequest = await fetch(`${f.base}/api/v1/projects/project-api/runs/${cancelRun.id}/attempts/${cancelAttempt.id}/cancel`, { method: 'POST', headers,
      body: JSON.stringify({ expectedVersion: 1, reason: '   ', idempotencyKey: 'attempt-api-cancel-empty-reason' }) });
    assert.equal(emptyCancelRequest.status, 400);
    const cancelRequest = await fetch(`${f.base}/api/v1/projects/project-api/runs/${cancelRun.id}/attempts/${cancelAttempt.id}/cancel`, { method: 'POST', headers,
      body: JSON.stringify({ expectedVersion: 1, reason: 'user request', idempotencyKey: 'attempt-api-cancel-request' }) });
    assert.equal(cancelRequest.status, 200); assert.equal((await cancelRequest.json() as any).status, 'cancel_requested');
    const cancelConfirmed = await fetch(`${f.base}/api/v1/projects/project-api/runs/${cancelRun.id}/attempts/${cancelAttempt.id}/observations`, { method: 'POST', headers: observationHeaders,
      body: JSON.stringify({ expectedVersion: 2, status: 'cancelled', idempotencyKey: 'attempt-api-cancel-confirmed' }) });
    assert.equal(cancelConfirmed.status, 200); assert.equal((await cancelConfirmed.json() as any).status, 'cancelled');
  } finally { await new Promise<void>(resolve => f.server.close(() => resolve())); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Run Attempt observations fail closed without a verifier or when the source is untrusted', async () => {
  const noVerifier = await start();
  try {
    const response = await fetch(`${noVerifier.base}/api/v1/projects/project-api/runs/run-x/attempts/attempt-x/observations`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ expectedVersion: 1, status: 'succeeded', result: { schema_version: 1 }, idempotencyKey: 'no-verifier' }) });
    assert.equal(response.status, 503); assert.equal((await response.json() as any).error.code, 'RUNTIME_OBSERVATION_UNAVAILABLE');
  } finally { await new Promise<void>(resolve => noVerifier.server.close(() => resolve())); noVerifier.db.close(); await rm(noVerifier.directory, { recursive: true, force: true }); }
  const rejectingVerifier = await start(true, [], { verifyObservation: () => false });
  try {
    const response = await fetch(`${rejectingVerifier.base}/api/v1/projects/project-api/runs/run-x/attempts/attempt-x/observations`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ expectedVersion: 1, status: 'succeeded', result: { schema_version: 1 }, idempotencyKey: 'untrusted' }) });
    assert.equal(response.status, 403); assert.equal((await response.json() as any).error.code, 'FORBIDDEN');
  } finally { await new Promise<void>(resolve => rejectingVerifier.server.close(() => resolve())); rejectingVerifier.db.close(); await rm(rejectingVerifier.directory, { recursive: true, force: true }); }
});

test('Goal progress API requires Task read permission as well as Goal tree access', async () => {
  const f = await start(true, ['task:read']);
  try {
    const response = await fetch(`${f.base}/api/v1/projects/project-api/goal-tree/progress`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal(response.status, 403);
    assert.equal((await response.json() as any).error.code, 'FORBIDDEN');
  } finally { await new Promise<void>(resolve => f.server.close(() => resolve())); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Task list filters by project-scoped status before pagination and validates the query', async () => {
  const f = await start();
  const headers = { 'content-type': 'application/json', 'x-test-auth': 'ok' };
  const createTask = async (title: string) => {
    const response = await fetch(`${f.base}/api/v1/projects/project-api/tasks`, { method: 'POST', headers,
      body: JSON.stringify({ title, description: 'Task for status filter', workType: 'engineering', priority: 'normal',
        scope: { schema_version: 1 }, definitionOfDone: { schema_version: 1 }, acceptanceCriteria: { schema_version: 1 } }) });
    assert.equal(response.status, 201);
    return response.json() as Promise<{ id: string; aggregateVersion: number; status: string }>;
  };
  try {
    await createTask('First proposed');
    const approved = await createTask('Approved task');
    await createTask('Second proposed');
    const transition = await fetch(`${f.base}/api/v1/projects/project-api/tasks/${approved.id}/status`, { method: 'POST', headers,
      body: JSON.stringify({ expectedVersion: approved.aggregateVersion, status: 'approved', reason: 'Ready for planning' }) });
    assert.equal(transition.status, 200);

    const firstPage = await fetch(`${f.base}/api/v1/projects/project-api/tasks?status=proposed&limit=1`, { headers });
    assert.equal(firstPage.status, 200);
    const page = await firstPage.json() as any;
    assert.equal(page.total, 2);
    assert.equal(page.tasks.length, 1);
    assert.equal(page.tasks[0].status, 'proposed');
    assert.equal(page.nextOffset, 1);
    const secondPage = await fetch(`${f.base}/api/v1/projects/project-api/tasks?status=proposed&limit=1&offset=1`, { headers });
    const next = await secondPage.json() as any;
    assert.equal(next.total, 2);
    assert.equal(next.tasks.length, 1);
    assert.equal(next.tasks[0].status, 'proposed');
    assert.equal(next.nextOffset, null);

    const approvedPage = await fetch(`${f.base}/api/v1/projects/project-api/tasks?status=approved`, { headers });
    const approvedResult = await approvedPage.json() as any;
    assert.equal(approvedResult.total, 1);
    assert.equal(approvedResult.tasks[0].id, approved.id);
    const all = await fetch(`${f.base}/api/v1/projects/project-api/tasks`, { headers });
    assert.equal((await all.json() as any).total, 3);
    assert.equal((await fetch(`${f.base}/api/v1/projects/project-api/tasks?status=unknown`, { headers })).status, 400);
    assert.equal((await fetch(`${f.base}/api/v1/projects/project-api/tasks?status=ready&status=blocked`, { headers })).status, 400);
    assert.equal((await fetch(`${f.base}/api/v1/projects/project-api/tasks?status=proposed`)).status, 401);
  } finally { await new Promise<void>(resolve => f.server.close(() => resolve())); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Evidence Registry API records trusted verification and preserves separate registered, read and verified states', async () => {
  const f = await start();
  const headers = { 'content-type': 'application/json', 'x-test-auth': 'ok' };
  try {
    const denied = await fetch(`${f.base}/api/v1/projects/project-api/artifacts`);
    assert.equal(denied.status, 401);

    const artifactResponse = await fetch(`${f.base}/api/v1/projects/project-api/artifacts`, { method: 'POST', headers,
      body: JSON.stringify({ sourceKind: 'test_report', locatorKind: 'url', locator: 'https://ci.example/run/42',
        claimedSha256: 'b'.repeat(64), principalId: 'forged' }) });
    assert.equal(artifactResponse.status, 201);
    const artifact = await artifactResponse.json() as any;
    assert.equal(artifact.everRead, false);
    assert.equal(artifact.latestObservation, null);

    const observationResponse = await fetch(`${f.base}/api/v1/projects/project-api/artifacts/${artifact.id}/observations`, {
      method: 'POST', headers, body: JSON.stringify({ outcome: 'read', method: 'reviewed CI artifact', observerId: 'forged' })
    });
    assert.equal(observationResponse.status, 201);
    const observedArtifact = await observationResponse.json() as any;
    assert.equal(observedArtifact.everRead, true);
    assert.equal(observedArtifact.latestObservation.observerId, 'server-test-actor');

    const evidenceResponse = await fetch(`${f.base}/api/v1/projects/project-api/evidence`, { method: 'POST', headers,
      body: JSON.stringify({ claim: 'The CI report covers the acceptance check',
        sources: [{ sourceKind: 'ci', sourceRef: 'run-42', sourceVersion: 'commit-abc' }],
        subjects: [{ subjectType: 'ci_run', subjectId: '42', relation: 'documents' }],
        artifacts: [{ artifactId: artifact.id, relation: 'output' }], verifierId: 'forged-verifier' }) });
    assert.equal(evidenceResponse.status, 201);
    const evidence = await evidenceResponse.json() as any;
    assert.equal(evidence.current.verificationStatus, 'unverified');
    assert.equal(evidence.current.verifierId, null);
    assert.equal(evidence.current.sources[0].sourceRef, 'run-42');

    const verifiedResponse = await fetch(`${f.base}/api/v1/projects/project-api/evidence/${evidence.id}/verification`, {
      method: 'POST', headers, body: JSON.stringify({ expectedVersion: 1, status: 'verified', method: 'reviewed CI run',
        result: 'Claim matches the report', observedAt: '2026-12-27T13:00:00Z', verifierId: 'forged-verifier' }) });
    assert.equal(verifiedResponse.status, 403);
    const deniedAttestation = await fetch(`${f.base}/api/v1/projects/project-api/evidence/${evidence.id}/attestation`, {
      method: 'POST', headers, body: JSON.stringify({expectedVersion: 1, contentHash: evidence.current.contentHash,
        goalId: 'invented', goalVersion: 1, basis: 'Caller assertion', confirm: true}) });
    assert.equal(deniedAttestation.status, 403);
    const history = await fetch(`${f.base}/api/v1/projects/project-api/evidence/${evidence.id}/versions?limit=1`, { headers });
    const historyPage = await history.json() as any;
    assert.deepEqual(historyPage.versions.map((item: any) => item.verificationStatus), ['unverified']);
    assert.equal(historyPage.total, 1);
    assert.equal(historyPage.nextOffset, null);
    const filtered = await fetch(`${f.base}/api/v1/projects/project-api/evidence?verificationStatus=verified&subjectType=ci_run&subjectId=42`, { headers });
    assert.equal((await filtered.json() as any).total, 0);
    const outside = await fetch(`${f.base}/api/v1/projects/project-other/evidence`, { headers });
    assert.equal(outside.status, 403);
  } finally { await new Promise<void>(resolve => f.server.close(() => resolve())); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Acceptance API pins verified Evidence versions, is idempotent, and keeps formal decision separate from Goal status', async () => {
  const f = await start();
  const headers = { 'content-type': 'application/json', 'x-test-auth': 'ok' };
  try {
    const unauthenticated = await fetch(`${f.base}/api/v1/projects/project-api/goals/g/versions/1/acceptance`);
    assert.equal(unauthenticated.status, 401);
    const goalResponse = await fetch(`${f.base}/api/v1/projects/project-api/goals`, { method: 'POST', headers,
      body: JSON.stringify({ kind: 'capability', version }) });
    const goal = await goalResponse.json() as any;
    const base = `${f.base}/api/v1/projects/project-api/goals/${goal.id}/versions/1/acceptance`;
    const snapshotResponse = await fetch(`${base}/snapshot`, { method: 'POST', headers });
    assert.equal(snapshotResponse.status, 201);
    const snapshot = await snapshotResponse.json() as any;
    assert.equal(snapshot.goalId, goal.id);
    assert.equal(snapshot.goalVersionNo, 1);
    assert.equal(snapshot.criteria[0].id, 'AC-1');

    const evidenceResponse = await fetch(`${f.base}/api/v1/projects/project-api/evidence`, { method: 'POST', headers,
      body: JSON.stringify({ claim: 'The service returned the required result',
        sources: [{ sourceKind: 'test_report', sourceRef: 'acceptance-check-1', sourceVersion: 'report-v1' }],
        subjects: [{ subjectType: 'goal_version', subjectId: goal.id, subjectVersion: '1', relation: 'supports' }] }) });
    const selfCreated = await evidenceResponse.json() as any;
    const selfAttestation = await fetch(`${f.base}/api/v1/projects/project-api/evidence/${selfCreated.id}/attestation`, {method:'POST', headers,
      body: JSON.stringify({expectedVersion:1,contentHash:selfCreated.current.contentHash,goalId:goal.id,goalVersion:1,basis:'Self claim',confirm:true})});
    assert.equal(selfAttestation.status, 403);
    const evidence = new EvidenceRegistryRepository(f.db).createEvidence('project-api', {
      claim:'The service returned the required result', sources:[{sourceKind:'test_report',sourceRef:'acceptance-check-1',sourceVersion:'report-v1'}],
      subjects:[{subjectType:'goal_version',subjectId:goal.id,subjectVersion:'1',relation:'supports'}]
    }, {actor:{type:'principal',id:'fixture-report-producer'},correlationId:'fixture'});

    const forged = await fetch(`${f.base}/api/v1/projects/project-api/evidence/${evidence.id}/verification`, {method: 'POST', headers,
      body: JSON.stringify({expectedVersion: 1, status: 'verified', method: 'caller assertion', result: 'claimed', observedAt: '2026-12-28T00:00:00Z'})});
    assert.equal(forged.status, 403);
    const verifiedResponse = await fetch(`${f.base}/api/v1/projects/project-api/evidence/${evidence.id}/attestation`, { method: 'POST', headers,
      body: JSON.stringify({expectedVersion: 1, contentHash: evidence.current.contentHash, goalId: goal.id,
        goalVersion: 1, basis: 'Reviewed report output for this Goal Version', confirm: true}) });
    assert.equal(verifiedResponse.status, 200);
    const verified = await verifiedResponse.json() as any;

    const evaluationInput = { criteriaSnapshotId: snapshot.id, idempotencyKey: 'eval-request-1', method: 'manual review',
      summary: 'Evidence supports the only criterion', evaluatedAt: '2026-12-28T00:01:00Z',
      results: [{ criterionId: 'AC-1', outcome: 'satisfied', rationale: 'The exact Evidence Version supports the result',
        evidence: [{ evidenceId: evidence.id, versionNo: verified.current.versionNo }] }] };
    const evaluationResponse = await fetch(`${base}/evaluations`, { method: 'POST', headers, body: JSON.stringify(evaluationInput) });
    assert.equal(evaluationResponse.status, 201);
    const evaluation = await evaluationResponse.json() as any;
    assert.equal(evaluation.outcome, 'satisfied');
    const retriedEvaluation = await fetch(`${base}/evaluations`, { method: 'POST', headers, body: JSON.stringify(evaluationInput) });
    const evaluationAgain = await retriedEvaluation.json() as any;
    assert.equal(evaluationAgain.id, evaluation.id);
    assert.equal(evaluationAgain.commandId, evaluation.commandId);
    const reusedKey = await fetch(`${base}/evaluations`, { method: 'POST', headers,
      body: JSON.stringify({ ...evaluationInput, summary: 'Different request with same key' }) });
    assert.equal(reusedKey.status, 409);
    const evaluationHistory = await fetch(`${base}/evaluations?limit=10`, { headers });
    assert.equal((await evaluationHistory.json() as any).total, 1);

    const decisionInput = { evaluationId: evaluation.id, idempotencyKey: 'decision-request-1', expectedDecisionVersion: 0,
      outcome: 'accepted', reason: 'Authorized review accepts the Goal Version', decidedAt: '2026-12-28T00:02:00Z' };
    const decisionResponse = await fetch(`${base}/records`, { method: 'POST', headers, body: JSON.stringify(decisionInput) });
    assert.equal(decisionResponse.status, 201);
    const decision = await decisionResponse.json() as any;
    assert.equal(decision.outcome, 'accepted');
    const retriedDecision = await fetch(`${base}/records`, { method: 'POST', headers, body: JSON.stringify(decisionInput) });
    assert.equal((await retriedDecision.json() as any).id, decision.id);
    const staleDecision = await fetch(`${base}/records`, { method: 'POST', headers,
      body: JSON.stringify({ ...decisionInput, idempotencyKey: 'decision-request-2' }) });
    assert.equal(staleDecision.status, 409);
    const current = await fetch(base, { headers });
    assert.equal((await current.json() as any).current.id, decision.id);
    const afterDecision = await fetch(`${f.base}/api/v1/projects/project-api/goals/${goal.id}`, { headers });
    assert.equal((await afterDecision.json() as any).executionStatus, 'proposed');
  } finally { await new Promise<void>(resolve => f.server.close(() => resolve())); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('not_applicable Acceptance Evaluation requires separate decision permission', async () => {
  const f = await start(true, ['acceptance:decide']);
  const headers = { 'content-type': 'application/json', 'x-test-auth': 'ok' };
  try {
    const goalResponse = await fetch(`${f.base}/api/v1/projects/project-api/goals`, { method: 'POST', headers,
      body: JSON.stringify({ kind: 'capability', version }) });
    const goal = await goalResponse.json() as any;
    const base = `${f.base}/api/v1/projects/project-api/goals/${goal.id}/versions/1/acceptance`;
    const snapshotResponse = await fetch(`${base}/snapshot`, { method: 'POST', headers });
    const snapshot = await snapshotResponse.json() as any;
    const response = await fetch(`${base}/evaluations`, { method: 'POST', headers, body: JSON.stringify({
      criteriaSnapshotId: snapshot.id, idempotencyKey: 'not-applicable-eval', method: 'review', summary: 'Not applicable',
      evaluatedAt: '2026-12-28T00:10:00Z', results: [{ criterionId: 'AC-1', outcome: 'not_applicable',
        rationale: 'Explicit approved exception', evidence: [] }] }) });
    assert.equal(response.status, 403);
  } finally { await new Promise<void>(resolve => f.server.close(() => resolve())); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Task HTTP API persists versioned project-scoped work and enforces distinct permissions', async () => {
  const deniedWrite = await start(true, ['task:write']);
  try {
    const denied = await fetch(`${deniedWrite.base}/api/v1/projects/project-api/tasks`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' }, body: JSON.stringify({}) });
    assert.equal(denied.status, 403);
  } finally { deniedWrite.server.close(); deniedWrite.db.close(); await rm(deniedWrite.directory, { recursive: true, force: true }); }
  const f = await start();
  const definition = { title: 'Build Task API', description: 'Create one task', workType: 'engineering', priority: 'high',
    scope: { schema_version: 1, includes: ['API'] }, definitionOfDone: { schema_version: 1, items: ['tests pass'] },
    acceptanceCriteria: { schema_version: 1, criteria: [{ id: 'AC-1', text: 'Task can be read back' }] } };
  try {
    const createdResponse = await fetch(`${f.base}/api/v1/projects/project-api/tasks`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' }, body: JSON.stringify(definition)
    });
    assert.equal(createdResponse.status, 201);
    const task = await createdResponse.json() as any;
    assert.equal(task.projectId, 'project-api'); assert.equal(task.status, 'proposed'); assert.equal(task.versionNo, 1);
    const revised = await fetch(`${f.base}/api/v1/projects/project-api/tasks/${task.id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ ...definition, title: 'Revised Task API', expectedVersion: 1 })
    });
    assert.equal(revised.status, 200); assert.equal((await revised.json() as any).versionNo, 2);
    const stale = await fetch(`${f.base}/api/v1/projects/project-api/tasks/${task.id}/status`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ expectedVersion: 1, status: 'approved', reason: 'reviewed' })
    });
    assert.equal(stale.status, 409);
    const changed = await fetch(`${f.base}/api/v1/projects/project-api/tasks/${task.id}/status`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ expectedVersion: 2, status: 'approved', reason: 'reviewed' })
    });
    assert.equal(changed.status, 200); assert.equal((await changed.json() as any).status, 'approved');
    const versions = await fetch(`${f.base}/api/v1/projects/project-api/tasks/${task.id}/versions`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal((await versions.json() as any).versions.length, 2);
    const isolated = await fetch(`${f.base}/api/v1/projects/project-other/tasks/${task.id}`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal(isolated.status, 403);
    const readDenied = await start(true, ['task:read']);
    try {
      const hidden = await fetch(`${readDenied.base}/api/v1/projects/project-api/tasks/${task.id}`, { headers: { 'x-test-auth': 'ok' } });
      assert.equal(hidden.status, 403);
    } finally { readDenied.server.close(); readDenied.db.close(); await rm(readDenied.directory, { recursive: true, force: true }); }
  } finally { f.server.close(); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Human Intervention API uses separate project permissions and idempotent explicit decisions', async () => {
  const f = await start();
  try {
    const body = { category: 'authorization', priority: 'urgent', title: 'Human approval required',
      description: 'The system must wait for an explicit user decision.', requestedDecision: 'Approve the proposed scoped action.',
      idempotencyKey: 'api-open-1' };
    const createdResponse = await fetch(`${f.base}/api/v1/projects/project-api/interventions`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' }, body: JSON.stringify(body)
    });
    assert.equal(createdResponse.status, 201);
    const intervention = await createdResponse.json() as any;
    assert.equal(intervention.status, 'open'); assert.equal(intervention.aggregateVersion, 1);
    const listed = await fetch(`${f.base}/api/v1/projects/project-api/interventions`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal((await listed.json() as any).total, 1);
    const decision = { status: 'resolved', rationale: 'The user supplied the requested decision.', idempotencyKey: 'api-resolve-1', expectedVersion: 1 };
    const resolved = await fetch(`${f.base}/api/v1/projects/project-api/interventions/${intervention.id}/decision`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' }, body: JSON.stringify(decision)
    });
    assert.equal(resolved.status, 200); assert.equal((await resolved.json() as any).status, 'resolved');
    const replay = await fetch(`${f.base}/api/v1/projects/project-api/interventions/${intervention.id}/decision`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' }, body: JSON.stringify(decision)
    });
    assert.equal(replay.status, 200); assert.equal((await replay.json() as any).aggregateVersion, 2);
    const readDenied = await start(true, ['intervention:read']);
    try {
      const denied = await fetch(`${readDenied.base}/api/v1/projects/project-api/interventions`, { headers: { 'x-test-auth': 'ok' } });
      assert.equal(denied.status, 403);
    } finally { readDenied.server.close(); readDenied.db.close(); await rm(readDenied.directory, { recursive: true, force: true }); }
    const writeDenied = await start(true, ['intervention:write']);
    try {
      const denied = await fetch(`${writeDenied.base}/api/v1/projects/project-api/interventions`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' }, body: JSON.stringify(body)
      });
      assert.equal(denied.status, 403);
    } finally { writeDenied.server.close(); writeDenied.db.close(); await rm(writeDenied.directory, { recursive: true, force: true }); }
  } finally { f.server.close(); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Run API persists immutable plans, pre-dispatch preparation, and distinct read/write permissions', async () => {
  const f = await start();
  try {
    const task = new PlanningRepository(f.db).createTask('project-api', {
      title: 'API execution plan task', description: 'A scoped task.', workType: 'engineering', priority: 'normal',
      scope: { schema_version: 1 }, definitionOfDone: { schema_version: 1 }, acceptanceCriteria: { schema_version: 1 }
    });
    const planBody = { taskId: task.id, taskVersionId: task.currentVersionId, sourceBaseSha: 'a'.repeat(40),
      providerRef: null, profileRef: null, runtimeRef: null, workspaceRef: null,
      permissions: { schema_version: 1, scopes: [] }, budget: { schema_version: 1, limits: {} },
      context: { schema_version: 1, refs: [] }, idempotencyKey: 'api-plan-1' };
    const createdPlanResponse = await fetch(`${f.base}/api/v1/projects/project-api/execution-plans`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' }, body: JSON.stringify(planBody)
    });
    assert.equal(createdPlanResponse.status, 201);
    const plan = await createdPlanResponse.json() as any;
    assert.equal(plan.taskVersionId, task.currentVersionId);
    assert.equal(plan.snapshot.execution.providerCapability, 'unknown');
    const createdRunResponse = await fetch(`${f.base}/api/v1/projects/project-api/runs`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ planId: plan.id, idempotencyKey: 'api-run-1' })
    });
    assert.equal(createdRunResponse.status, 201);
    const run = await createdRunResponse.json() as any;
    assert.equal(run.status, 'created');
    const prepared = await fetch(`${f.base}/api/v1/projects/project-api/runs/${run.id}/prepare`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
      body: JSON.stringify({ expectedVersion: 1, baseSha: 'b'.repeat(40), context: { schema_version: 1, refs: ['input'] }, idempotencyKey: 'api-prepare-1' })
    });
    assert.equal(prepared.status, 200);
    const preparedRun = await prepared.json() as any;
    assert.equal(preparedRun.status, 'prepared');
    const list = await fetch(`${f.base}/api/v1/projects/project-api/runs`, { headers: { 'x-test-auth': 'ok' } });
    assert.equal((await list.json() as any).total, 1);
    const readDenied = await start(true, ['run:read']);
    try {
      const denied = await fetch(`${readDenied.base}/api/v1/projects/project-api/runs`, { headers: { 'x-test-auth': 'ok' } });
      assert.equal(denied.status, 403);
    } finally { readDenied.server.close(); readDenied.db.close(); await rm(readDenied.directory, { recursive: true, force: true }); }
    const writeDenied = await start(true, ['run:write']);
    try {
      const denied = await fetch(`${writeDenied.base}/api/v1/projects/project-api/execution-plans`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' }, body: JSON.stringify(planBody)
      });
      assert.equal(denied.status, 403);
    } finally { writeDenied.server.close(); writeDenied.db.close(); await rm(writeDenied.directory, { recursive: true, force: true }); }
  } finally { f.server.close(); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Task Dependency API scopes, persists and authorizes dependency edges', async () => {
  const f = await start();
  try {
    const planning = new PlanningRepository(f.db);
    const prerequisite = planning.createTask('project-api', { title: 'API prerequisite', description: 'Prerequisite task.', workType: 'engineering', priority: 'normal',
      scope: { schema_version: 1 }, definitionOfDone: { schema_version: 1 }, acceptanceCriteria: { schema_version: 1 } });
    const dependent = planning.createTask('project-api', { title: 'API dependent', description: 'Dependent task.', workType: 'engineering', priority: 'normal',
      scope: { schema_version: 1 }, definitionOfDone: { schema_version: 1 }, acceptanceCriteria: { schema_version: 1 } });
    const url = `${f.base}/api/v1/projects/project-api/tasks/${dependent.id}/dependencies`;
    const body = { prerequisiteTaskId: prerequisite.id, condition: 'ready', expectedVersion: 1, idempotencyKey: 'api-task-dep-1' };
    const added = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' }, body: JSON.stringify(body) });
    assert.equal(added.status, 201);
    const edge = await added.json() as any;
    assert.equal(edge.satisfied, false);
    const listed = await fetch(url, { headers: { 'x-test-auth': 'ok' } });
    assert.equal((await listed.json() as any).dependencies[0].id, edge.id);
    const readOnly = await start(true, ['task:write']);
    try {
      const deniedPlanning = new PlanningRepository(readOnly.db);
      const deniedDependent = deniedPlanning.createTask('project-api', { title: 'Denied API dependent', description: 'Dependent task.', workType: 'engineering', priority: 'normal',
        scope: { schema_version: 1 }, definitionOfDone: { schema_version: 1 }, acceptanceCriteria: { schema_version: 1 } });
      const deniedPrerequisite = deniedPlanning.createTask('project-api', { title: 'Denied API prerequisite', description: 'Prerequisite task.', workType: 'engineering', priority: 'normal',
        scope: { schema_version: 1 }, definitionOfDone: { schema_version: 1 }, acceptanceCriteria: { schema_version: 1 } });
      const denied = await fetch(`${readOnly.base}/api/v1/projects/project-api/tasks/${deniedDependent.id}/dependencies`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-test-auth': 'ok' },
        body: JSON.stringify({ prerequisiteTaskId: deniedPrerequisite.id, condition: 'ready', expectedVersion: deniedDependent.aggregateVersion,
          idempotencyKey: 'api-task-dep-denied' }) });
      assert.equal(denied.status, 403);
    } finally { readOnly.server.close(); readOnly.db.close(); await rm(readOnly.directory, { recursive: true, force: true }); }
  } finally { f.server.close(); f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Acceptance applicability approval is scoped, revocable and historical', async () => {
  const f = await start();
  const headers = {'content-type':'application/json','x-test-auth':'ok'};
  const post = (path: string, body: unknown) => fetch(f.base+path,{method:'POST',headers,body:JSON.stringify(body)});
  try {
    const goal = await (await post('/api/v1/projects/project-api/goals',{kind:'capability',version})).json() as any;
    const root = `/api/v1/projects/project-api/goals/${goal.id}/versions/1/acceptance`;
    const snapshot = await (await post(root+'/snapshot',{})).json() as any;
    const response = await post(root+'/evaluations',{criteriaSnapshotId:snapshot.id,idempotencyKey:'waiver-review',
      method:'review',summary:'Scope review',evaluatedAt:'2026-12-28T00:00:00Z',
      results:[{criterionId:'AC-1',outcome:'not_applicable',rationale:'Environment outside this Goal Version',evidence:[]}]});
    assert.equal(response.status,201);
    const evaluation = await response.json() as any;
    assert.equal(evaluation.outcome,'satisfied');
    assert.equal(evaluation.results[0].applicabilityApproval.approvedBy,'server-test-actor');
    const wrong = await post(root.replace('/versions/1/','/versions/2/')+'/applicability/revocations',
      {evaluationId:evaluation.id,criterionId:'AC-1',reason:'Wrong scope'});
    assert.equal(wrong.status,404);
    const revoke = await post(root+'/applicability/revocations',{evaluationId:evaluation.id,criterionId:'AC-1',reason:'Scope changed'});
    assert.equal(revoke.status,201);
    const decision = await post(root+'/records',{evaluationId:evaluation.id,idempotencyKey:'revoked-decision',
      expectedDecisionVersion:0,outcome:'accepted',reason:'Attempt after revocation',decidedAt:'2026-12-28T00:01:00Z'});
    assert.equal(decision.status,409);
    const historical = await (await fetch(f.base+root+'/evaluations/'+evaluation.id,{headers})).json();
    assert.deepEqual(historical,evaluation);
  } finally { await new Promise<void>(resolve=>f.server.close(()=>resolve())); f.db.close(); await rm(f.directory,{recursive:true,force:true}); }
});

test('Evidence and Acceptance HTTP routes enforce their operation permissions', async () => {
  const root='/api/v1/projects/project-api';
  const acceptance=root+'/goals/goal/versions/1/acceptance';
  const cases: Array<[string,string,string]> = [
    ['evidence:read','GET',root+'/evidence/example'],
    ['evidence:read','GET',root+'/evidence/example/versions'],
    ['evidence:write','POST',root+'/evidence'],
    ['evidence:verify','POST',root+'/evidence/example/verification'],
    ['evidence:verify','POST',root+'/evidence/example/attestation'],
    ['acceptance:read','GET',acceptance+'/snapshot'],
    ['acceptance:read','GET',acceptance+'/evaluations'],
    ['acceptance:evaluate','POST',acceptance+'/evaluations'],
    ['acceptance:decide','POST',acceptance+'/records'],
    ['acceptance:decide','POST',acceptance+'/applicability/revocations']
  ];
  for (const permission of new Set(cases.map(c=>c[0]))) {
    const f=await start(true,[permission]);
    try {
      for (const [,method,path] of cases.filter(c=>c[0]===permission)) {
        const response=await fetch(f.base+path,{method,headers:{'content-type':'application/json','x-test-auth':'ok'},
          ...(method==='POST'?{body:'{}'}:{})});
        assert.equal(response.status,403,`${method} ${path} requires ${permission}`);
      }
    } finally {await new Promise<void>(resolve=>f.server.close(()=>resolve()));f.db.close();await rm(f.directory,{recursive:true,force:true});}
  }
});
