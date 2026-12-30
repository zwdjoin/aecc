import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { CoreDatabase } from './core-database.js';
import { appendDomainEvent, type DomainEventContext, type DomainEventRecord } from './domain-events.js';
import { parseAuthenticatedPrincipal, type AuthenticatedPrincipal } from './principal-contract.js';

export interface GrantResourceScope {
  readonly schema_version: 1;
  readonly resourceType: string;
  readonly resourceId: string;
}

export interface AuthorizationGrant {
  readonly id: string;
  readonly projectId: string;
  readonly principal: AuthenticatedPrincipal;
  readonly permission: string;
  readonly resourceScope: GrantResourceScope;
  readonly purposeRef: string | null;
  readonly validFrom: string;
  readonly expiresAt: string;
  readonly status: 'active' | 'revoked' | 'expired';
  readonly createdBy: string;
  readonly createdAt: string;
  readonly revokedAt: string | null;
  readonly revokedBy: string | null;
  readonly revocationReason: string | null;
  readonly version: number;
}

export interface AuthorizationGrantPolicy {
  canCreate(input: { projectId: string; credential: string; principal: AuthenticatedPrincipal;
    permission: string; resourceScope: GrantResourceScope }): AuthenticatedPrincipal | null;
  canRevoke(input: { projectId: string; credential: string; grant: AuthorizationGrant }): AuthenticatedPrincipal | null;
}

const denyGrantPolicy: AuthorizationGrantPolicy = { canCreate: () => null, canRevoke: () => null };

export interface CreateAuthorizationGrantInput {
  principal: AuthenticatedPrincipal;
  permission: string;
  resourceScope: GrantResourceScope;
  purposeRef?: string | null;
  expiresAt: string;
  idempotencyKey: string;
}

export interface RevokeAuthorizationGrantInput {
  expectedVersion: number;
  reason: string;
  idempotencyKey: string;
}

interface GrantRow {
  id: string;
  project_id: string;
  principal_id: string;
  principal_kind: AuthenticatedPrincipal['kind'];
  issuer: string;
  permission: string;
  resource_scope_json: string;
  purpose_ref: string | null;
  valid_from: string;
  expires_at: string;
  status: 'active' | 'revoked';
  created_by: string;
  created_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
  revocation_reason: string | null;
  version: number;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
}

function digest(value: unknown): string { return createHash('sha256').update(canonical(value)).digest('hex'); }

function requiredText(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string' || value.trim().length < 1 || value.trim().length > max) throw new Error(`${label} is invalid`);
  return value.trim();
}

function validUtc(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString() === value;
}

function normalizeScope(value: GrantResourceScope): GrantResourceScope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Grant resource scope is invalid');
  const keys = Object.keys(value as object).sort();
  if (keys.join(',') !== 'resourceId,resourceType,schema_version' || value.schema_version !== 1) throw new Error('Grant resource scope is invalid');
  const resourceType = requiredText(value.resourceType, 'Grant resource type', 100);
  const resourceId = requiredText(value.resourceId, 'Grant resource id', 200);
  if (resourceType === '*' || resourceId === '*') throw new Error('Wildcard Grant scopes are not supported');
  return Object.freeze({ schema_version: 1, resourceType, resourceId });
}

function map(row: GrantRow, now: string): AuthorizationGrant {
  const status = row.status === 'revoked' ? 'revoked' : row.expires_at <= now ? 'expired' : 'active';
  return Object.freeze({ id: row.id, projectId: row.project_id,
    principal: Object.freeze({ id: row.principal_id, kind: row.principal_kind, issuer: row.issuer }),
    permission: row.permission, resourceScope: JSON.parse(row.resource_scope_json) as GrantResourceScope,
    purposeRef: row.purpose_ref, validFrom: row.valid_from, expiresAt: row.expires_at, status,
    createdBy: row.created_by, createdAt: row.created_at, revokedAt: row.revoked_at,
    revokedBy: row.revoked_by, revocationReason: row.revocation_reason, version: row.version });
}

const selectGrant = `SELECT id, project_id, principal_id, principal_kind, issuer, permission, resource_scope_json,
  purpose_ref, valid_from, expires_at, status, created_by, created_at, revoked_at, revoked_by, revocation_reason, version
  FROM policy_grants`;

export class AuthorizationGrantRepository {
  constructor(private readonly core: CoreDatabase, private readonly now: () => Date = () => new Date(),
    private readonly policy: AuthorizationGrantPolicy = denyGrantPolicy) {}

  private get(db: Database.Database, projectId: string, id: string): AuthorizationGrant | null {
    const row = db.prepare(`${selectGrant} WHERE project_id = ? AND id = ?`).get(projectId, id) as GrantRow | undefined;
    return row ? map(row, this.now().toISOString()) : null;
  }

  private replay(db: Database.Database, projectId: string, key: string, operation: string, requestHash: string): AuthorizationGrant | null {
    const row = db.prepare(`SELECT grant_id, operation, request_hash FROM policy_grant_commands
      WHERE project_id = ? AND idempotency_key = ?`).get(projectId, key) as { grant_id: string; operation: string; request_hash: string } | undefined;
    if (!row) return null;
    if (row.operation !== operation || row.request_hash !== requestHash) throw new Error('Grant idempotency key was reused for another request');
    const grant = this.get(db, projectId, row.grant_id);
    if (!grant) throw new Error('Grant command receipt refers to a missing Grant');
    return grant;
  }

  private recordCommand(db: Database.Database, projectId: string, key: string, grantId: string,
    operation: 'create' | 'revoke', requestHash: string, grant: AuthorizationGrant, at: string): void {
    db.prepare(`INSERT INTO policy_grant_commands(project_id, idempotency_key, grant_id, operation, request_hash, result_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(projectId, key, grantId, operation, requestHash,
      canonical({ schema_version: 1, grant }), at);
  }

  create(projectId: string, input: CreateAuthorizationGrantInput, eventContext: Omit<DomainEventContext, 'actor'>, credential: string): AuthorizationGrant {
    const principal = parseAuthenticatedPrincipal(input?.principal);
    if (!principal) throw new Error('Grant principal is invalid');
    const principalId = requiredText(principal.id, 'Grant principal id', 200);
    const issuer = requiredText(principal.issuer, 'Grant principal issuer', 128);
    const permission = requiredText(input.permission, 'Grant permission', 200);
    if (permission.includes('*')) throw new Error('Wildcard Grant permissions are not supported');
    const scope = normalizeScope(input.resourceScope);
    const purposeRef = input.purposeRef == null ? null : requiredText(input.purposeRef, 'Grant purpose', 200);
    const expiresAt = input.expiresAt;
    const now = this.now().toISOString();
    if (!validUtc(expiresAt) || expiresAt <= now) throw new Error('Grant expiration must be a future UTC ISO timestamp');
    const key = requiredText(input.idempotencyKey, 'Grant idempotency key', 200);
    const authCredential = requiredText(credential, 'Grant actor credential', 4096);
    const actor = this.policy.canCreate({ projectId, credential: authCredential, principal, permission, resourceScope: scope });
    if (!actor || !parseAuthenticatedPrincipal(actor)) throw new Error('Grant creation is not authorized');
    const actorId = actor.id;
    const requestHash = digest({ actor: { id: actor.id, kind: actor.kind, issuer: actor.issuer },
      principal: { id: principalId, kind: principal.kind, issuer }, permission, scope, purposeRef, expiresAt });
    const id = randomUUID();
    return this.core.transaction(db => {
      const replay = this.replay(db, projectId, key, 'create', requestHash);
      if (replay) return replay;
      const conflicting = db.prepare('SELECT 1 FROM policy_grant_commands WHERE project_id = ? AND idempotency_key = ?').get(projectId, key);
      if (conflicting) throw new Error('Grant idempotency conflict');
      db.prepare(`INSERT INTO policy_grants(id, project_id, principal_id, principal_kind, issuer, permission, resource_scope_json,
        purpose_ref, valid_from, expires_at, status, created_by, created_at, revoked_at, revoked_by, revocation_reason, version)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, NULL, NULL, NULL, 1)`)
        .run(id, projectId, principalId, principal.kind, issuer, permission, canonical(scope), purposeRef, now, expiresAt, actorId, now);
      const grant = this.get(db, projectId, id)!;
      appendDomainEvent(db, { ...eventContext, actor: { type: 'principal', id: actorId }, projectId, aggregateType: 'AuthorizationGrant', aggregateId: id, aggregateVersion: 1,
        eventType: 'AuthorizationGrantCreated', payload: { schema_version: 1, principalId, principalKind: principal.kind, issuer,
          permission, resourceScope: scope, purposeRef, expiresAt } });
      this.recordCommand(db, projectId, key, id, 'create', requestHash, grant, now);
      return grant;
    });
  }

  getGrant(projectId: string, id: string): AuthorizationGrant | null {
    return this.core.read(db => this.get(db, projectId, id));
  }

  findActiveExact(input: { projectId: string; principal: AuthenticatedPrincipal; permission: string; resourceScope: GrantResourceScope; purposeRef?: string | null }): AuthorizationGrant | null {
    const principal = parseAuthenticatedPrincipal(input.principal);
    if (!principal) throw new Error('Grant principal is invalid');
    const permission = requiredText(input.permission, 'Grant permission', 200);
    if (permission.includes('*')) return null;
    const scope = normalizeScope(input.resourceScope);
    const purposeRef = input.purposeRef == null ? null : requiredText(input.purposeRef, 'Grant purpose', 200);
    const now = this.now().toISOString();
    const row = this.core.read(db => db.prepare(`${selectGrant}
      WHERE project_id = ? AND principal_id = ? AND principal_kind = ? AND issuer = ? AND permission = ?
        AND resource_scope_json = ? AND purpose_ref IS ? AND status = 'active' AND valid_from <= ? AND expires_at > ?
      ORDER BY created_at DESC, id LIMIT 1`).get(input.projectId, principal.id, principal.kind,
        principal.issuer, permission, canonical(scope), purposeRef, now, now) as GrantRow | undefined);
    return row ? map(row, now) : null;
  }

  /** Evaluate an exact live Grant inside a caller-owned SQLite read snapshot. */
  hasActiveExactInSnapshot(db: Database.Database, input: { projectId: string; principal: AuthenticatedPrincipal;
    permission: string; resourceScope: GrantResourceScope; purposeRef?: string | null }): boolean {
    const principal = parseAuthenticatedPrincipal(input.principal);
    if (!principal) return false;
    const permission = requiredText(input.permission, 'Grant permission', 200);
    if (permission.includes('*')) return false;
    const scope = normalizeScope(input.resourceScope);
    const purposeRef = input.purposeRef == null ? null : requiredText(input.purposeRef, 'Grant purpose', 200);
    const now = this.now().toISOString();
    return !!db.prepare(`SELECT 1 FROM policy_grants
      WHERE project_id = ? AND principal_id = ? AND principal_kind = ? AND issuer = ? AND permission = ?
        AND resource_scope_json = ? AND purpose_ref IS ? AND status = 'active' AND valid_from <= ? AND expires_at > ?
      LIMIT 1`).get(input.projectId, principal.id, principal.kind, principal.issuer, permission,
      canonical(scope), purposeRef, now, now);
  }

  revoke(projectId: string, id: string, input: RevokeAuthorizationGrantInput, credential: string,
    eventContext: Omit<DomainEventContext, 'actor'>): AuthorizationGrant {
    const expectedVersion = input.expectedVersion;
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Grant expected version is invalid');
    const reason = requiredText(input.reason, 'Grant revocation reason', 2000);
    const key = requiredText(input.idempotencyKey, 'Grant idempotency key', 200);
    const authCredential = requiredText(credential, 'Grant actor credential', 4096);
    const now = this.now().toISOString();
    return this.core.transaction(db => {
      const current = this.get(db, projectId, id);
      if (!current) throw new Error('Grant not found');
      const trustedActor = this.policy.canRevoke({ projectId, credential: authCredential, grant: current });
      if (!trustedActor || !parseAuthenticatedPrincipal(trustedActor)) throw new Error('Grant revocation is not authorized');
      const requestHash = digest({ actor: { id: trustedActor.id, kind: trustedActor.kind, issuer: trustedActor.issuer },
        id, expectedVersion, reason });
      const replay = this.replay(db, projectId, key, 'revoke', requestHash);
      if (replay) return replay;
      if (current.version !== expectedVersion) throw new Error('Stale Grant version');
      if (current.status === 'revoked') throw new Error('Grant is already revoked');
      const nextVersion = expectedVersion + 1;
      const changed = db.prepare(`UPDATE policy_grants SET status = 'revoked', version = ?, revoked_at = ?, revoked_by = ?, revocation_reason = ?
        WHERE project_id = ? AND id = ? AND version = ? AND status = 'active'`).run(nextVersion, now, trustedActor.id, reason, projectId, id, expectedVersion).changes;
      if (changed !== 1) throw new Error('Stale Grant version');
      const grant = this.get(db, projectId, id)!;
      appendDomainEvent(db, { ...eventContext, actor: { type: 'principal', id: trustedActor.id }, projectId, aggregateType: 'AuthorizationGrant', aggregateId: id, aggregateVersion: nextVersion,
        eventType: 'AuthorizationGrantRevoked', payload: { schema_version: 1, principalId: grant.principal.id,
          permission: grant.permission, resourceScope: grant.resourceScope, reason } });
      this.recordCommand(db, projectId, key, id, 'revoke', requestHash, grant, now);
      return grant;
    });
  }

  history(projectId: string, grantId: string): DomainEventRecord[] {
    return this.core.read(db => {
      const rows = db.prepare(`SELECT event_id AS eventId, project_id AS projectId, aggregate_type AS aggregateType,
        aggregate_id AS aggregateId, aggregate_version AS aggregateVersion, event_type AS eventType, actor_json AS actorJson,
        correlation_id AS correlationId, causation_id AS causationId, schema_version AS schemaVersion,
        occurred_at AS occurredAt, recorded_at AS recordedAt, payload_json AS payloadJson
        FROM integration_domain_events WHERE project_id = ? AND aggregate_type = 'AuthorizationGrant' AND aggregate_id = ?
        ORDER BY aggregate_version`).all(projectId, grantId) as Array<Record<string, unknown>>;
      return rows.map(row => {
        const actor = JSON.parse(String(row.actorJson)) as { type: 'principal'; id: string };
        return { eventId: String(row.eventId), projectId: String(row.projectId), aggregateType: String(row.aggregateType),
          aggregateId: String(row.aggregateId), aggregateVersion: Number(row.aggregateVersion), eventType: String(row.eventType),
          actor: { type: actor.type, id: actor.id }, correlationId: String(row.correlationId),
          causationId: row.causationId === null ? null : String(row.causationId), source: 'aecc' as const,
          schemaVersion: Number(row.schemaVersion), occurredAt: String(row.occurredAt), recordedAt: String(row.recordedAt),
          payload: JSON.parse(String(row.payloadJson)) as Record<string, unknown> & { schema_version: 1 } };
      });
    });
  }

}
