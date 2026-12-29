import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { CoreDatabase } from './core-database.js';
import { appendDomainEvent, type DomainEventContext } from './domain-events.js';
import { parseAuthenticatedPrincipal, type AuthenticatedPrincipal } from './principal-contract.js';
import { localRuntimeIssuer } from './local-runtime-identity.js';

export const agentIssuer = 'aecc-agent';
export type AgentBindingStatus = 'active' | 'expired' | 'revoked';

export interface AgentBinding {
  readonly agentId: string;
  readonly projectId: string;
  readonly runtimeId: string;
  readonly delegatedBy: AuthenticatedPrincipal;
  readonly permissionCeiling: readonly string[];
  readonly expiresAt: string;
  readonly revokedAt: string | null;
  readonly createdAt: string;
  readonly version: number;
  readonly status: AgentBindingStatus;
}

export interface AgentAuthorizationContext {
  readonly principal: AuthenticatedPrincipal;
  readonly runtime: AuthenticatedPrincipal;
  readonly projectId: string;
  readonly permissionCeiling: readonly string[];
  readonly delegatedBy: AuthenticatedPrincipal;
}

export interface AgentDelegationPolicy {
  /** Verify the credential and live project delegation; return a server-resolved permission ceiling. */
  authorizeCreate(input: { credential: string; projectId: string; runtimeId: string }): {
    actor: AuthenticatedPrincipal; runtime: AuthenticatedPrincipal; projectId: string; permissionCeiling: readonly string[]
  } | null;
  authorizeRevoke(input: { credential: string; projectId: string; binding: AgentBinding }): AuthenticatedPrincipal | null;
  /** Recheck the parent delegation and runtime membership on each Agent resolution. */
  isDelegationCurrent(input: { projectId: string; binding: AgentBinding }): boolean;
}

export interface RuntimePrincipalResolver {
  resolve(request: Request): Promise<AuthenticatedPrincipal | null> | AuthenticatedPrincipal | null;
}

const denyPolicy: AgentDelegationPolicy = {
  authorizeCreate: () => null, authorizeRevoke: () => null, isDelegationCurrent: () => false
};
const denyRuntimeResolver: RuntimePrincipalResolver = { resolve: () => null };
const trustedAgentMutation = Symbol('trusted-agent-mutation');

interface AgentBindingRow {
  agent_id: string; project_id: string; runtime_id: string; delegated_by_id: string;
  delegated_by_kind: AuthenticatedPrincipal['kind']; delegated_by_issuer: string;
  permission_ceiling_json: string; expires_at: string; revoked_at: string | null;
  created_at: string; version: number;
}
const selection = `SELECT agent_id, project_id, runtime_id, delegated_by_id, delegated_by_kind,
  delegated_by_issuer, permission_ceiling_json, expires_at, revoked_at, created_at, version FROM agent_bindings`;

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map(key => `${JSON.stringify(key)}:${canonical(obj[key])}`).join(',')}}`;
}
function requiredText(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new Error(`${name} is invalid`);
  return value.trim();
}
function validUtc(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString() === value;
}
function normalizePermissions(value: readonly string[]): readonly string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100) throw new Error('Agent permission ceiling is invalid');
  const permissions = value.map(permission => requiredText(permission, 'Agent permission', 200));
  if (permissions.some(permission => permission.includes('*')) || new Set(permissions).size !== permissions.length) {
    throw new Error('Agent permission ceiling must contain unique exact permissions');
  }
  return Object.freeze([...permissions].sort());
}
function map(row: AgentBindingRow, now: string): AgentBinding {
  const permissionCeiling = JSON.parse(row.permission_ceiling_json) as string[];
  return Object.freeze({ agentId: row.agent_id, projectId: row.project_id, runtimeId: row.runtime_id,
    delegatedBy: Object.freeze({ id: row.delegated_by_id, kind: row.delegated_by_kind, issuer: row.delegated_by_issuer }),
    permissionCeiling: Object.freeze(permissionCeiling), expiresAt: row.expires_at, revokedAt: row.revoked_at,
    createdAt: row.created_at, version: row.version,
    status: row.revoked_at ? 'revoked' : row.expires_at <= now ? 'expired' : 'active' });
}

export class AgentBindingRepository {
  constructor(private readonly core: CoreDatabase, private readonly now: () => Date = () => new Date()) {}

  runtimeActive(runtimeId: string): boolean {
    const now = this.now().toISOString();
    return this.core.read(db => Boolean(db.prepare('SELECT 1 FROM local_runtime_credentials WHERE runtime_id = ? AND revoked_at IS NULL AND expires_at > ?')
      .get(runtimeId, now)));
  }

  create(input: { agentId: string; projectId: string; runtimeId: string; delegatedBy: AuthenticatedPrincipal;
    permissions: readonly string[]; expiresAt: string; createdAt: string }, context: DomainEventContext, proof: symbol): AgentBinding {
    if (proof !== trustedAgentMutation) throw new Error('Trusted Agent delegation policy is required');
    const permissions = normalizePermissions(input.permissions);
    this.core.transaction(db => {
      if (!db.prepare('SELECT 1 FROM local_runtime_credentials WHERE runtime_id = ? AND revoked_at IS NULL AND expires_at > ?')
        .get(input.runtimeId, input.createdAt)) throw new Error('LocalRuntime enrollment is inactive');
      db.prepare(`INSERT INTO agent_bindings(agent_id, project_id, runtime_id, delegated_by_id, delegated_by_kind,
        delegated_by_issuer, permission_ceiling_json, expires_at, revoked_at, created_at, version)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 1)`).run(input.agentId, input.projectId, input.runtimeId,
        input.delegatedBy.id, input.delegatedBy.kind, input.delegatedBy.issuer, canonical(permissions), input.expiresAt, input.createdAt);
      appendDomainEvent(db, { ...context, projectId: input.projectId, aggregateType: 'AgentBinding', aggregateId: input.agentId,
        aggregateVersion: 1, eventType: 'AgentBindingCreated', payload: { schema_version: 1,
          runtimeId: input.runtimeId, delegatedBy: input.delegatedBy, permissionCeiling: permissions, expiresAt: input.expiresAt } });
    });
    return this.get(input.projectId, input.agentId)!;
  }

  get(projectId: string, agentId: string): AgentBinding | null {
    const row = this.core.read(db => db.prepare(`${selection} WHERE project_id = ? AND agent_id = ?`).get(projectId, agentId) as AgentBindingRow | undefined);
    return row ? map(row, this.now().toISOString()) : null;
  }

  findActive(projectId: string, agentId: string, runtimeId: string): AgentBinding | null {
    const now = this.now().toISOString();
    const row = this.core.read(db => db.prepare(`${selection} WHERE project_id = ? AND agent_id = ? AND runtime_id = ?
      AND revoked_at IS NULL AND expires_at > ?`).get(projectId, agentId, runtimeId, now) as AgentBindingRow | undefined);
    return row ? map(row, now) : null;
  }

  revoke(projectId: string, agentId: string, expectedVersion: number, actor: AuthenticatedPrincipal,
    context: Omit<DomainEventContext, 'actor'>, proof: symbol): AgentBinding {
    if (proof !== trustedAgentMutation) throw new Error('Trusted Agent delegation policy is required');
    return this.core.transaction(db => {
      const current = this.get(projectId, agentId);
      if (!current) throw new Error('Agent binding not found');
      if (current.version !== expectedVersion) throw new Error('Stale Agent binding version');
      if (current.status === 'revoked') throw new Error('Agent binding is already revoked');
      const now = this.now().toISOString();
      const changed = db.prepare(`UPDATE agent_bindings SET revoked_at = ?, version = version + 1
        WHERE project_id = ? AND agent_id = ? AND version = ? AND revoked_at IS NULL`)
        .run(now, projectId, agentId, expectedVersion).changes;
      if (changed !== 1) throw new Error('Stale Agent binding version');
      appendDomainEvent(db, { ...context, actor: { type: 'principal', id: actor.id }, projectId,
        aggregateType: 'AgentBinding', aggregateId: agentId, aggregateVersion: expectedVersion + 1,
        eventType: 'AgentBindingRevoked', payload: { schema_version: 1, runtimeId: current.runtimeId,
          permissionCeiling: current.permissionCeiling } });
      return this.get(projectId, agentId)!;
    });
  }
}

export class AgentBindingService {
  constructor(private readonly bindings: AgentBindingRepository,
    private readonly policy: AgentDelegationPolicy = denyPolicy,
    private readonly runtimeResolver: RuntimePrincipalResolver = denyRuntimeResolver,
    private readonly now: () => Date = () => new Date()) {}

  create(input: { credential: string; projectId: string; runtimeId: string; requestedPermissions: readonly string[];
    expiresAt: string }, event: Omit<DomainEventContext, 'actor'>): AgentBinding {
    const projectId = requiredText(input.projectId, 'Project id', 200);
    const runtimeId = requiredText(input.runtimeId, 'Runtime id', 200);
    const expiresAt = input.expiresAt;
    if (!validUtc(expiresAt) || expiresAt <= this.now().toISOString()) throw new Error('Agent expiration must be a future UTC ISO timestamp');
    const requested = normalizePermissions(input.requestedPermissions);
    const credential = requiredText(input.credential, 'Delegator credential', 4096);
    const authorization = this.policy.authorizeCreate({ credential, projectId, runtimeId });
    if (!authorization) throw new Error('Agent delegation is not authorized');
    const actor = parseAuthenticatedPrincipal(authorization.actor);
    const runtime = parseAuthenticatedPrincipal(authorization.runtime);
    const ceiling = normalizePermissions(authorization.permissionCeiling);
    if (!actor || !runtime || runtime.kind !== 'local_runtime' || runtime.id !== runtimeId ||
      authorization.projectId !== projectId || !requested.every(permission => ceiling.includes(permission))) {
      throw new Error('Agent permission ceiling exceeds trusted delegation');
    }
    const agentId = randomUUID();
    return this.bindings.create({ agentId, projectId, runtimeId, delegatedBy: actor, permissions: requested, expiresAt,
      createdAt: this.now().toISOString() }, { ...event, actor: { type: 'principal', id: actor.id } }, trustedAgentMutation);
  }

  async resolve(request: Request, projectId: string, agentId: string): Promise<AgentAuthorizationContext | null> {
    const runtime = parseAuthenticatedPrincipal(await this.runtimeResolver.resolve(request));
    if (!runtime || runtime.kind !== 'local_runtime' || runtime.issuer !== localRuntimeIssuer) return null;
    if (!this.bindings.runtimeActive(runtime.id)) return null;
    const binding = this.bindings.findActive(projectId, agentId, runtime.id);
    if (!binding || !this.policy.isDelegationCurrent({ projectId, binding })) return null;
    return Object.freeze({ principal: Object.freeze({ id: binding.agentId, kind: 'agent', issuer: agentIssuer }),
      runtime, projectId, permissionCeiling: binding.permissionCeiling, delegatedBy: binding.delegatedBy });
  }

  revoke(input: { credential: string; projectId: string; agentId: string; expectedVersion: number },
    event: Omit<DomainEventContext, 'actor'>): AgentBinding {
    const binding = this.bindings.get(input.projectId, input.agentId);
    if (!binding) throw new Error('Agent binding not found');
    const actor = parseAuthenticatedPrincipal(this.policy.authorizeRevoke({ credential: requiredText(input.credential, 'Revoker credential', 4096),
      projectId: input.projectId, binding }));
    if (!actor) throw new Error('Agent revocation is not authorized');
    return this.bindings.revoke(input.projectId, input.agentId, input.expectedVersion, actor, event, trustedAgentMutation);
  }
}
