import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { MembershipPlanningIdentity, ProjectMembershipRepository } from './project-memberships.js';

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
    const member = f.memberships.add('project-1', user, 'operator');
    assert.equal(member.status, 'active');
    assert.equal(member.version, 1);
    assert.equal(f.memberships.isActive('other-project', user), false);
    assert.equal(f.memberships.setStatus('project-1', user, 2, 'revoked'), null);
    const revoked = f.memberships.setStatus('project-1', user, 1, 'revoked');
    assert.equal(revoked?.version, 2);
    assert.equal(revoked?.status, 'revoked');
    assert.equal(f.memberships.isActive('project-1', user), false);
    assert.throws(() => f.memberships.add('project-1', user, 'operator'));
  } finally { f.db.close(); rmSync(f.root, { recursive: true, force: true }); }
});

test('membership authorization denies missing membership, unknown roles, and unlisted permissions', () => {
  const f = fixture();
  try {
    const identity = new MembershipPlanningIdentity({ resolvePrincipal: () => user }, f.memberships,
      { operator: ['task:read'], unknown: [] });
    assert.equal(identity.authorize(user, 'project-1', 'task:read'), false);
    f.memberships.add('project-1', user, 'operator');
    assert.equal(identity.authorize(user, 'project-1', 'task:read'), true);
    assert.deepEqual(identity.authorizeMany(user, 'project-1', ['task:read', 'task:write']), ['task:read']);
    assert.equal(identity.authorize(user, 'project-1', 'task:write'), false);
    assert.equal(identity.authorize(user, 'other-project', 'task:read'), false);
    f.memberships.setStatus('project-1', user, 1, 'suspended');
    assert.equal(identity.authorize(user, 'project-1', 'task:read'), false);
    assert.deepEqual(identity.authorizeMany(user, 'project-1', ['task:read']), []);
  } finally { f.db.close(); rmSync(f.root, { recursive: true, force: true }); }
});

test('membership rejects malformed principals and unknown project foreign keys', () => {
  const f = fixture();
  try {
    assert.throws(() => f.memberships.add('missing', user, 'operator'));
    assert.throws(() => f.memberships.add('project-1', { ...user, permission: 'task:write' }, 'operator'));
    assert.throws(() => f.memberships.add('project-1', { id: 'agent-1', kind: 'agent', issuer: 'aecc-local' }, 'operator'));
  } finally { f.db.close(); rmSync(f.root, { recursive: true, force: true }); }
});
