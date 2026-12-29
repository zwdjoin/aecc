import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { MembershipPlanningIdentity, ProjectMembershipRepository } from './project-memberships.js';
import { AuthorizationGrantRepository } from './authorization-grants.js';

const user = Object.freeze({ id: 'user-1', kind: 'human_user' as const, issuer: 'aecc-local' });

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'aecc-project-membership-'));
  const db = new CoreDatabase(join(root, 'core.sqlite'));
  const projects = new ProjectRepository(db);
  projects.create('Project', 'project-1');
  return { root, db, memberships: new ProjectMembershipRepository(db) };
}

test('membership persistence is project scoped, versioned, and revocation is immediate', () => {
  const f = fixture();
  try {
    const member = f.memberships.add('project-1', user, 'operator', user, { correlationId: 'membership-create-test' });
    assert.equal(member.status, 'active');
    assert.equal(member.version, 1);
    assert.equal(f.memberships.isActive('other-project', user), false);
    assert.equal(f.memberships.transitionStatus('project-1', member.id, 2, 'revoked', user.id,
      { correlationId: 'membership-stale-test' }, 'test stale version'), null);
    const revoked = f.memberships.transitionStatus('project-1', member.id, 1, 'revoked', user.id,
      { correlationId: 'membership-revoke-test' }, 'test revocation');
    assert.equal(revoked?.version, 2);
    assert.equal(revoked?.status, 'revoked');
    assert.equal(f.memberships.isActive('project-1', user), false);
    assert.throws(() => f.memberships.add('project-1', user, 'operator', user, { correlationId: 'membership-duplicate-test' }));
    const events = f.db.read(db => db.prepare(`SELECT event_type AS eventType, payload_json AS payload
      FROM integration_domain_events WHERE aggregate_type = 'ProjectMembership' ORDER BY aggregate_version`).all() as Array<{ eventType: string; payload: string }>);
    assert.deepEqual(events.map(event => event.eventType), ['ProjectMembershipCreated', 'ProjectMembershipStatusChanged']);
    assert.equal((JSON.parse(events[1].payload) as Record<string, unknown>).reason, 'test revocation');
  } finally { f.db.close(); rmSync(f.root, { recursive: true, force: true }); }
});

test('the last active Project Owner cannot be suspended or revoked', () => {
  const f = fixture();
  try {
    const owner = f.memberships.add('project-1', user, 'owner', user, { correlationId: 'sole-owner-create' });
    assert.throws(() => f.memberships.transitionStatus('project-1', owner.id, 1, 'suspended', user.id,
      { correlationId: 'sole-owner-suspend' }, 'test'), /last active Project Owner/);
    assert.throws(() => f.memberships.transitionStatus('project-1', owner.id, 1, 'revoked', user.id,
      { correlationId: 'sole-owner-revoke' }, 'test'), /last active Project Owner/);
    assert.equal(f.memberships.get('project-1', user)?.status, 'active');
    f.memberships.add('project-1', { id: 'owner-2', kind: 'human_user', issuer: 'aecc-local' }, 'owner', user,
      { correlationId: 'second-owner-create' });
    const suspended = f.memberships.transitionStatus('project-1', owner.id, 1, 'suspended', user.id,
      { correlationId: 'owner-suspend-with-successor' }, 'handoff');
    assert.equal(suspended?.status, 'suspended');
    assert.equal(f.memberships.transitionStatus('project-1', owner.id, 2, 'revoked', user.id,
      { correlationId: 'owner-revoke-after-suspension' }, 'handoff complete')?.status, 'revoked');
  } finally { f.db.close(); rmSync(f.root, { recursive: true, force: true }); }
});

test('membership authorization denies missing membership, unknown roles, and permissions without an exact Grant', () => {
  const f = fixture();
  try {
    const identity = new MembershipPlanningIdentity({ resolvePrincipal: () => user }, f.memberships,
      { operator: ['task:read'], unknown: [] });
    assert.equal(identity.authorize(user, 'project-1', 'task:read'), false);
    const member = f.memberships.add('project-1', user, 'operator', user, { correlationId: 'membership-policy-create' });
    assert.equal(identity.authorize(user, 'project-1', 'task:read'), false);
    assert.deepEqual(identity.authorizeMany(user, 'project-1', ['task:read', 'task:write']), []);
    assert.equal(identity.authorize(user, 'project-1', 'task:write'), false);
    assert.equal(identity.authorize(user, 'other-project', 'task:read'), false);
    f.memberships.transitionStatus('project-1', member.id, 1, 'suspended', user.id,
      { correlationId: 'membership-policy-suspend' }, 'suspended for test');
    assert.equal(identity.authorize(user, 'project-1', 'task:read'), false);
    assert.deepEqual(identity.authorizeMany(user, 'project-1', ['task:read']), []);
  } finally { f.db.close(); rmSync(f.root, { recursive: true, force: true }); }
});

test('all authorization requires an exact active project Grant and batch decisions share one snapshot', () => {
  const f = fixture();
  try {
    f.memberships.add('project-1', user, 'operator', user, { correlationId: 'grant-aware-membership' });
    const credential = 'test-credential';
    const grants = new AuthorizationGrantRepository(f.db, () => new Date('2026-12-29T08:00:00.000Z'), {
      canCreate: input => input.credential === credential ? user : null,
      canRevoke: input => input.credential === credential ? user : null
    });
    const identity = new MembershipPlanningIdentity({ resolvePrincipal: () => user }, f.memberships,
      { operator: ['task:read', 'task:write'] }, grants);
    assert.equal(identity.authorize(user, 'project-1', 'task:read'), false);
    assert.equal(identity.authorize(user, 'project-1', 'task:write'), false);
    const readGrant = grants.create('project-1', {
      principal: user, permission: 'task:read',
      resourceScope: { schema_version: 1, resourceType: 'project', resourceId: 'project-1' },
      expiresAt: '2026-12-30T08:00:00.000Z', idempotencyKey: 'project-read-grant'
    }, { correlationId: 'grant-aware-read-create' }, credential);
    const grant = grants.create('project-1', {
      principal: user, permission: 'task:write',
      resourceScope: { schema_version: 1, resourceType: 'project', resourceId: 'project-1' },
      expiresAt: '2026-12-30T08:00:00.000Z', idempotencyKey: 'project-write-grant'
    }, { correlationId: 'grant-aware-create' }, credential);
    assert.deepEqual(identity.authorizeMany(user, 'project-1', ['task:read', 'task:write']), ['task:read', 'task:write']);
    assert.deepEqual(identity.authorizeProjects(user, ['project-1', 'other-project'], ['task:read']), ['project-1']);
    assert.equal(identity.authorize(user, 'other-project', 'task:write'), false);
    grants.revoke('project-1', grant.id, { expectedVersion: 1, reason: 'test revocation', idempotencyKey: 'project-write-revoke' },
      credential, { correlationId: 'grant-aware-revoke' });
    assert.deepEqual(identity.authorizeMany(user, 'project-1', ['task:read', 'task:write']), ['task:read']);
    grants.revoke('project-1', readGrant.id, { expectedVersion: 1, reason: 'read grant revoked', idempotencyKey: 'project-read-revoke' },
      credential, { correlationId: 'grant-aware-read-revoke' });
    assert.deepEqual(identity.authorizeMany(user, 'project-1', ['task:read']), []);
  } finally { f.db.close(); rmSync(f.root, { recursive: true, force: true }); }
});

test('membership rejects malformed principals and unknown project foreign keys', () => {
  const f = fixture();
  try {
    assert.throws(() => f.memberships.add('missing', user, 'operator', user, { correlationId: 'bad-project' }));
    assert.throws(() => f.memberships.add('project-1', { ...user, permission: 'task:write' }, 'operator', user,
      { correlationId: 'forged-principal' }));
    assert.throws(() => f.memberships.add('project-1', { id: 'agent-1', kind: 'agent', issuer: 'aecc-local' }, 'operator', user,
      { correlationId: 'agent-member' }));
  } finally { f.db.close(); rmSync(f.root, { recursive: true, force: true }); }
});

test('membership state and Domain Event append roll back atomically on audit failure', () => {
  const f = fixture();
  try {
    f.db.transaction(db => db.exec(`CREATE TRIGGER reject_membership_events BEFORE INSERT ON integration_domain_events
      WHEN NEW.aggregate_type = 'ProjectMembership' BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END`));
    assert.throws(() => f.memberships.add('project-1', user, 'operator', user, { correlationId: 'membership-audit-fail-create' }));
    assert.equal(f.memberships.get('project-1', user), null);
    f.db.transaction(db => db.exec('DROP TRIGGER reject_membership_events'));
    const member = f.memberships.add('project-1', user, 'operator', user, { correlationId: 'membership-audit-ok-create' });
    f.db.transaction(db => db.exec(`CREATE TRIGGER reject_membership_events BEFORE INSERT ON integration_domain_events
      WHEN NEW.aggregate_type = 'ProjectMembership' BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END`));
    assert.throws(() => f.memberships.transitionStatus('project-1', member.id, 1, 'revoked', user.id,
      { correlationId: 'membership-audit-fail-revoke' }, 'test revoke'));
    assert.equal(f.memberships.getById('project-1', member.id)?.status, 'active');
    assert.equal(f.memberships.getById('project-1', member.id)?.version, 1);
  } finally { f.db.close(); rmSync(f.root, { recursive: true, force: true }); }
});
