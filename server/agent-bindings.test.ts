import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Request } from 'express';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { AgentBindingRepository, AgentBindingService, type AgentDelegationPolicy, type RuntimePrincipalResolver } from './agent-bindings.js';
import { LocalRuntimeEnrollmentRepository, localRuntimeIssuer } from './local-runtime-identity.js';
import type { AuthenticatedPrincipal } from './principal-contract.js';

const owner: AuthenticatedPrincipal = { id: 'owner-1', kind: 'human_user', issuer: 'test-host' };
const runtime: AuthenticatedPrincipal = { id: 'runtime-1', kind: 'local_runtime', issuer: localRuntimeIssuer };
const event = { correlationId: 'agent-binding-correlation' };
const now = () => new Date('2026-12-29T10:00:00.000Z');
function request(): Request { return {} as Request; }
function fixture(options: { ceiling?: readonly string[]; current?: boolean; authorized?: boolean } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'aecc-agent-binding-'));
  const core = new CoreDatabase(join(directory, 'core.sqlite'));
  const project = new ProjectRepository(core).create('Agent project', 'agent-project');
  const otherProject = new ProjectRepository(core).create('Other agent project', 'other-agent-project');
  new LocalRuntimeEnrollmentRepository(core).create({ runtimeId: runtime.id, issuer: runtime.issuer, tokenHash: 'a'.repeat(64),
    bindingHash: 'b'.repeat(64), enrolledBy: owner.id, expiresAt: '2026-12-30T10:00:00.000Z', createdAt: now().toISOString() });
  let current = options.current ?? true;
  const policy: AgentDelegationPolicy = {
    authorizeCreate: ({ credential, projectId, runtimeId }) => options.authorized === false || credential !== 'trusted-delegator-credential' ||
      (projectId !== project.id) ? null :
      ({ actor: owner, runtime, projectId, permissionCeiling: options.ceiling ?? ['task:read', 'task:write'] }),
    authorizeRevoke: ({ credential }) => credential === 'trusted-delegator-credential' ? owner : null,
    isDelegationCurrent: () => current
  };
  const runtimeResolver: RuntimePrincipalResolver = { resolve: () => runtime };
  const repository = new AgentBindingRepository(core, now);
  const service = new AgentBindingService(repository, policy, runtimeResolver, now);
  return { directory, core, project, otherProject, repository, service, setCurrent(value: boolean) { current = value; } };
}
function createInput(overrides: Partial<Parameters<AgentBindingService['create']>[0]> = {}) {
  return { credential: 'trusted-delegator-credential', projectId: 'agent-project', runtimeId: runtime.id,
    requestedPermissions: ['task:read'], expiresAt: '2026-12-30T10:00:00.000Z', ...overrides };
}

test('Agent binding creates a project/runtime-scoped principal with an explicit bounded permission ceiling', () => {
  const f = fixture();
  try {
    const binding = f.service.create(createInput({ projectId: f.project.id }), event);
    assert.equal(binding.status, 'active');
    assert.deepEqual(binding.permissionCeiling, ['task:read']);
    assert.deepEqual(binding.delegatedBy, owner);
    assert.equal(f.repository.findActive(f.project.id, binding.agentId, runtime.id)?.agentId, binding.agentId);
    assert.equal(f.repository.findActive(f.otherProject.id, binding.agentId, runtime.id), null);
    assert.throws(() => f.core.transaction(db => db.prepare('UPDATE agent_bindings SET permission_ceiling_json = ? WHERE agent_id = ?')
      .run('[\"task:write\"]', binding.agentId)), /immutable except for one revocation/);
    const events = f.core.read(db => db.prepare("SELECT event_type FROM integration_domain_events WHERE aggregate_type = 'AgentBinding'").all() as Array<{ event_type: string }>);
    assert.deepEqual(events.map(item => item.event_type), ['AgentBindingCreated']);
  } finally { f.core.close(); rmSync(f.directory, { recursive: true, force: true }); }
});

test('Agent cannot request a permission outside its delegator ceiling or use wildcard permissions', () => {
  const f = fixture({ ceiling: ['task:read'] });
  try {
    assert.throws(() => f.service.create(createInput({ projectId: f.project.id, requestedPermissions: ['task:write'] }), event), /exceeds trusted delegation/);
    assert.throws(() => f.service.create(createInput({ projectId: f.project.id, requestedPermissions: ['*'] }), event), /unique exact permissions/);
    assert.throws(() => f.service.create(createInput({ projectId: 'missing-project' }), event), /not authorized/);
  } finally { f.core.close(); rmSync(f.directory, { recursive: true, force: true }); }
});

test('Agent resolution requires the same trusted Runtime, project scope and live parent delegation', async () => {
  const f = fixture();
  try {
    const binding = f.service.create(createInput({ projectId: f.project.id }), event);
    const resolved = await f.service.resolve(request(), f.project.id, binding.agentId);
    assert.deepEqual(resolved?.principal, { id: binding.agentId, kind: 'agent', issuer: 'aecc-agent' });
    assert.deepEqual(resolved?.permissionCeiling, ['task:read']);
    assert.equal(await f.service.resolve(request(), f.otherProject.id, binding.agentId), null);
    f.core.transaction(db => db.prepare('UPDATE local_runtime_credentials SET revoked_at = ?, version = version + 1 WHERE runtime_id = ?')
      .run(now().toISOString(), runtime.id));
    assert.equal(await f.service.resolve(request(), f.project.id, binding.agentId), null);
    f.setCurrent(false);
    assert.equal(await f.service.resolve(request(), f.project.id, binding.agentId), null);
  } finally { f.core.close(); rmSync(f.directory, { recursive: true, force: true }); }
});

test('Agent binding expiration blocks later resolution', async () => {
  const f = fixture();
  try {
    const binding = f.service.create(createInput({ projectId: f.project.id, expiresAt: '2026-12-29T10:00:01.000Z' }), event);
    const expiredRepository = new AgentBindingRepository(f.core, () => new Date(binding.expiresAt));
    const expiredService = new AgentBindingService(expiredRepository, {
      authorizeCreate: () => null, authorizeRevoke: () => null, isDelegationCurrent: () => true
    }, { resolve: () => runtime }, () => new Date(binding.expiresAt));
    assert.equal(await expiredService.resolve(request(), f.project.id, binding.agentId), null);
  } finally { f.core.close(); rmSync(f.directory, { recursive: true, force: true }); }
});

test('Agent revoke is version-fenced, audited, immediately effective and policy-protected', async () => {
  const f = fixture();
  try {
    const binding = f.service.create(createInput({ projectId: f.project.id }), event);
    assert.throws(() => f.service.revoke({ credential: 'forged', projectId: f.project.id, agentId: binding.agentId, expectedVersion: 1 }, event), /not authorized/);
    const revoked = f.service.revoke({ credential: 'trusted-delegator-credential', projectId: f.project.id,
      agentId: binding.agentId, expectedVersion: 1 }, event);
    assert.equal(revoked.status, 'revoked');
    assert.equal(revoked.version, 2);
    assert.equal(await f.service.resolve(request(), f.project.id, binding.agentId), null);
    assert.throws(() => f.service.revoke({ credential: 'trusted-delegator-credential', projectId: f.project.id,
      agentId: binding.agentId, expectedVersion: 1 }, event), /Stale Agent binding version|already revoked/);
  } finally { f.core.close(); rmSync(f.directory, { recursive: true, force: true }); }
});

test('Agent creation defaults to deny and Domain Event failure rolls back the binding', () => {
  const f = fixture();
  try {
    const unconfigured = new AgentBindingService(f.repository, undefined, undefined, now);
    assert.throws(() => unconfigured.create(createInput({ projectId: f.project.id }), event), /not authorized/);
    assert.throws(() => f.repository.create({ agentId: 'forged-agent', projectId: f.project.id, runtimeId: runtime.id,
      delegatedBy: owner, permissions: ['task:write'], expiresAt: '2026-12-30T10:00:00.000Z', createdAt: now().toISOString() },
      { ...event, actor: { type: 'principal', id: owner.id } }, Symbol('forged')), /Trusted Agent delegation policy is required/);
    f.core.transaction(db => db.exec(`CREATE TRIGGER reject_agent_event BEFORE INSERT ON integration_domain_events
      WHEN NEW.aggregate_type = 'AgentBinding' BEGIN SELECT RAISE(ABORT, 'agent event blocked'); END`));
    assert.throws(() => f.service.create(createInput({ projectId: f.project.id }), event), /Domain Event append failed/);
    assert.equal(f.core.read(db => (db.prepare('SELECT count(*) AS count FROM agent_bindings').get() as { count: number }).count), 0);
  } finally { f.core.close(); rmSync(f.directory, { recursive: true, force: true }); }
});
