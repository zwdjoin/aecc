import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { AuthorizationGrantRepository, type GrantResourceScope } from './authorization-grants.js';
import type { AuthenticatedPrincipal } from './principal-contract.js';

const owner: AuthenticatedPrincipal = Object.freeze({ id: 'human-owner', kind: 'human_user', issuer: 'aecc-local' });
const subject: AuthenticatedPrincipal = Object.freeze({ id: 'agent-7', kind: 'agent', issuer: 'aecc-local' });
const scope: GrantResourceScope = Object.freeze({ schema_version: 1, resourceType: 'task', resourceId: 'task-3' });
const eventContext = { correlationId: 'grant-correlation-1' };
const actorCredential = 'verified-test-credential';

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'aecc-authorization-grants-'));
  const database = new CoreDatabase(join(directory, 'core.sqlite'));
  const project = new ProjectRepository(database).create('Grant project', 'grant-project');
  const otherProject = new ProjectRepository(database).create('Other project', 'other-grant-project');
  const grants = new AuthorizationGrantRepository(database, () => new Date('2026-12-29T08:00:00.000Z'), {
    canCreate: input => input.credential === actorCredential ? owner : null,
    canRevoke: input => input.credential === actorCredential ? owner : null
  });
  return { directory, database, project, otherProject, grants };
}

function createInput(overrides: Partial<Parameters<AuthorizationGrantRepository['create']>[1]> = {}) {
  return { principal: subject, permission: 'task:read', resourceScope: scope,
    purposeRef: 'run-17', expiresAt: '2026-12-30T08:00:00.000Z', idempotencyKey: 'grant-create-1', ...overrides };
}

test('Grant create is project-scoped, exact-scope, idempotent, and writes an immutable audit event atomically', () => {
  const f = fixture();
  try {
    const created = f.grants.create(f.project.id, createInput(), eventContext, actorCredential);
    assert.equal(created.status, 'active');
    assert.equal(created.version, 1);
    assert.deepEqual(f.grants.findActiveExact({ projectId: f.project.id, principal: subject,
      permission: 'task:read', resourceScope: scope, purposeRef: 'run-17' }), created);
    assert.equal(f.grants.findActiveExact({ projectId: f.otherProject.id, principal: subject,
      permission: 'task:read', resourceScope: scope, purposeRef: 'run-17' }), null);
    assert.equal(f.grants.findActiveExact({ projectId: f.project.id, principal: subject,
      permission: 'task:write', resourceScope: scope, purposeRef: 'run-17' }), null);
    assert.equal(f.grants.findActiveExact({ projectId: f.project.id, principal: subject,
      permission: 'task:read', resourceScope: { ...scope, resourceId: 'task-4' }, purposeRef: 'run-17' }), null);
    assert.deepEqual(f.grants.create(f.project.id, createInput(), eventContext, actorCredential), created);
    const history = f.grants.history(f.project.id, created.id);
    assert.equal(history.length, 1);
    assert.deepEqual(history[0]?.actor, { type: 'principal', id: owner.id });
    assert.equal(history[0]?.payload.schema_version, 1);
    assert.throws(() => f.database.transaction(db => db.prepare('UPDATE integration_domain_events SET event_type = ?').run('forged')),
      /immutable|no update/i);
  } finally {
    f.database.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test('Grant rejects unknown projects, forged principals, wildcard permission, and wildcard or injected scope fields', () => {
  const f = fixture();
  try {
    assert.throws(() => f.grants.create('missing-project', createInput(), eventContext, actorCredential), /FOREIGN KEY/);
    assert.throws(() => f.grants.create(f.project.id, createInput({ principal: { ...subject, permission: '*' } as any }), eventContext, actorCredential), /principal is invalid/);
    assert.throws(() => f.grants.create(f.project.id, createInput({ permission: '*' }), eventContext, actorCredential), /Wildcard/);
    assert.throws(() => f.grants.create(f.project.id, createInput({ resourceScope: { ...scope, resourceId: '*' } }), eventContext, actorCredential), /Wildcard/);
    assert.throws(() => f.grants.create(f.project.id, createInput({ resourceScope: { ...scope, permission: 'task:write' } as any }), eventContext, actorCredential), /scope is invalid/);
  } finally {
    f.database.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test('Grant mutation defaults to deny when no trusted authorization policy is configured', () => {
  const f = fixture();
  try {
    const unconfigured = new AuthorizationGrantRepository(f.database, () => new Date('2026-12-29T08:00:00.000Z'));
    assert.throws(() => unconfigured.create(f.project.id, createInput(), eventContext, actorCredential), /not authorized/);
    assert.equal(f.database.read(db => (db.prepare('SELECT count(*) AS count FROM policy_grants').get() as { count: number }).count), 0);
  } finally {
    f.database.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test('Grant expiry is UTC-only, checked at resolution, and expired grants cannot authorize', () => {
  const f = fixture();
  try {
    assert.throws(() => f.grants.create(f.project.id, createInput({ expiresAt: '2026-12-30T08:00:00Z' }), eventContext, actorCredential), /future UTC ISO timestamp/);
    assert.throws(() => f.grants.create(f.project.id, createInput({ expiresAt: '2026-12-29T07:59:59.000Z' }), eventContext, actorCredential), /future UTC ISO timestamp/);
    const expiresAt = '2026-12-29T08:00:01.000Z';
    const created = f.grants.create(f.project.id, createInput({ expiresAt }), eventContext, actorCredential);
    const expired = new AuthorizationGrantRepository(f.database, () => new Date(expiresAt));
    assert.equal(expired.getGrant(f.project.id, created.id)?.status, 'expired');
    assert.equal(expired.findActiveExact({ projectId: f.project.id, principal: subject,
      permission: 'task:read', resourceScope: scope, purposeRef: 'run-17' }), null);
  } finally {
    f.database.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test('Grant revocation is version-fenced, audited, idempotent, and immediately removes effective access', () => {
  const f = fixture();
  try {
    const created = f.grants.create(f.project.id, createInput(), eventContext, actorCredential);
    const revoked = f.grants.revoke(f.project.id, created.id,
      { expectedVersion: 1, reason: 'Operator revoked access', idempotencyKey: 'grant-revoke-1' }, actorCredential, eventContext);
    assert.equal(revoked.status, 'revoked');
    assert.equal(revoked.version, 2);
    assert.equal(f.grants.findActiveExact({ projectId: f.project.id, principal: subject,
      permission: 'task:read', resourceScope: scope, purposeRef: 'run-17' }), null);
    assert.deepEqual(f.grants.revoke(f.project.id, created.id,
      { expectedVersion: 1, reason: 'Operator revoked access', idempotencyKey: 'grant-revoke-1' }, actorCredential, eventContext), revoked);
    assert.throws(() => f.grants.revoke(f.project.id, created.id,
      { expectedVersion: 1, reason: 'Stale retry', idempotencyKey: 'grant-revoke-2' }, actorCredential, eventContext), /Stale Grant version/);
    assert.deepEqual(f.grants.history(f.project.id, created.id).map(event => event.eventType),
      ['AuthorizationGrantCreated', 'AuthorizationGrantRevoked']);
  } finally {
    f.database.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test('Grant and audit event roll back together when the Domain Event append fails', () => {
  const f = fixture();
  try {
    f.database.transaction(db => db.exec(`CREATE TRIGGER reject_grant_event BEFORE INSERT ON integration_domain_events
      WHEN NEW.aggregate_type = 'AuthorizationGrant' BEGIN SELECT RAISE(ABORT, 'grant event blocked'); END`));
    assert.throws(() => f.grants.create(f.project.id, createInput(), eventContext, actorCredential), /Domain Event append failed/);
    assert.equal(f.database.read(db => (db.prepare('SELECT count(*) AS count FROM policy_grants').get() as { count: number }).count), 0);
    assert.equal(f.database.read(db => (db.prepare('SELECT count(*) AS count FROM policy_grant_commands').get() as { count: number }).count), 0);
    assert.equal(f.database.read(db => (db.prepare('SELECT count(*) AS count FROM integration_domain_events WHERE aggregate_type = ?').get('AuthorizationGrant') as { count: number }).count), 0);
  } finally {
    f.database.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test('Project Membership migration upgrades populated Core v17 data without dropping Local Identity credentials', () => {
  const f = fixture();
  const migrationDirectory = join(f.directory, 'v16-migrations');
  const installed = join(process.cwd(), 'server', 'migrations');
  try {
    mkdirSync(migrationDirectory);
    const migrations = readdirSync(installed).filter(name => /^\d{4}_[a-z0-9_-]+\.sql$/.test(name)).sort();
    assert.equal(migrations.length, 21);
    for (const name of migrations.slice(0, 17)) copyFileSync(join(installed, name), join(migrationDirectory, name));
    f.database.close();
    const v17 = new CoreDatabase(join(f.directory, 'v17.sqlite'), migrationDirectory);
    try {
      new ProjectRepository(v17).create('Existing v17 project', 'existing-v17-project');
      v17.transaction(db => db.prepare(`INSERT INTO local_identity_credentials
        (id, principal_id, issuer, token_sha256, expires_at, revoked_at, created_at, version)
        VALUES (?, ?, ?, ?, ?, NULL, ?, 1)`).run('credential-v17', 'human-17', 'aecc-local', 'a'.repeat(64),
        '2026-12-30T08:00:00.000Z', '2026-12-29T08:00:00.000Z'));
    } finally { v17.close(); }
    const upgraded = new CoreDatabase(join(f.directory, 'v17.sqlite'));
    try {
      assert.equal(upgraded.appliedMigrations.at(-1)?.name, '0021_workspace_execution_binding.sql');
      assert.equal(new ProjectRepository(upgraded).get('existing-v17-project')?.name, 'Existing v17 project');
      assert.equal(upgraded.read(db => (db.prepare('SELECT count(*) AS count FROM local_identity_credentials WHERE id = ?').get('credential-v17') as { count: number }).count), 1);
      assert.deepEqual(upgraded.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally { upgraded.close(); }
  } finally {
    rmSync(f.directory, { recursive: true, force: true });
  }
});
