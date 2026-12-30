import { randomUUID } from 'node:crypto';
import type { CoreDatabase, ProjectRepository } from './core-database.js';
import type { AuthorizationGrantRepository } from './authorization-grants.js';
import { PlanningError, type PlanningAuthorization, type PlanningPermission, type ProjectContext } from './planning-application.js';
import { appendDomainEvent, type DomainEventContext } from './domain-events.js';
import type { PlanningApiIdentity } from './planning-api.js';
import type { Request } from 'express';
import { parseAuthenticatedPrincipal, type AuthenticatedPrincipal } from './principal-contract.js';

export type ProjectMembershipStatus = 'active' | 'suspended' | 'revoked';
export interface ProjectMembership {
  readonly id: string;
  readonly projectId: string;
  readonly principal: AuthenticatedPrincipal;
  readonly role: string;
  readonly status: ProjectMembershipStatus;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revokedAt: string | null;
}
interface MembershipRow {
  id: string; project_id: string; principal_id: string; principal_kind: AuthenticatedPrincipal['kind']; issuer: string;
  role: string; status: ProjectMembershipStatus; version: number; created_at: string; updated_at: string; revoked_at: string | null;
}

function text(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string' || value.trim().length < 1 || value.trim().length > max) throw new Error(`${label} is invalid`);
  return value.trim();
}
function map(row: MembershipRow): ProjectMembership {
  return Object.freeze({ id: row.id, projectId: row.project_id,
    principal: Object.freeze({ id: row.principal_id, kind: row.principal_kind, issuer: row.issuer }), role: row.role,
    status: row.status, version: row.version, createdAt: row.created_at, updatedAt: row.updated_at, revokedAt: row.revoked_at });
}
const select = `SELECT id, project_id, principal_id, principal_kind, issuer, role, status, version,
  created_at, updated_at, revoked_at FROM core_project_memberships`;

/** Membership persistence is independent of credential authentication and Authorization Grants. */
export class ProjectMembershipRepository {
  constructor(private readonly database: CoreDatabase, private readonly now: () => Date = () => new Date()) {}

  add(projectIdValue: string, principalValue: unknown, roleValue: string,
    actorValue: unknown, eventContext: Omit<DomainEventContext, 'actor'>): ProjectMembership {
    const projectId = text(projectIdValue, 'Project id', 200);
    const principal = parseAuthenticatedPrincipal(principalValue);
    if (!principal || principal.kind !== 'human_user') throw new Error('Project membership requires an authenticated HumanUser principal');
    const actor = parseAuthenticatedPrincipal(actorValue);
    if (!actor || actor.kind !== 'human_user') throw new Error('Membership changes require a trusted HumanUser actor');
    const role = text(roleValue, 'Project role', 100);
    const at = this.now().toISOString();
    const id = randomUUID();
    this.database.transaction(db => {
      db.prepare(`INSERT INTO core_project_memberships
        (id, project_id, principal_id, principal_kind, issuer, role, status, version, created_at, updated_at, revoked_at)
        VALUES (?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, NULL)`)
        .run(id, projectId, principal.id, principal.kind, principal.issuer, role, at, at);
      appendDomainEvent(db, { ...eventContext, actor: { type: 'principal', id: actor.id }, projectId,
        aggregateType: 'ProjectMembership', aggregateId: id, aggregateVersion: 1, eventType: 'ProjectMembershipCreated',
        payload: { schema_version: 1, principalId: principal.id, principalKind: principal.kind, issuer: principal.issuer,
          role, status: 'active', membershipVersion: 1 } });
    });
    return this.getById(projectId, id)!;
  }

  get(projectIdValue: string, principalValue: unknown): ProjectMembership | null {
    const projectId = text(projectIdValue, 'Project id', 200);
    const principal = parseAuthenticatedPrincipal(principalValue);
    if (!principal) return null;
    const row = this.database.read(db => db.prepare(`${select} WHERE project_id = ? AND principal_id = ? AND principal_kind = ? AND issuer = ?`)
      .get(projectId, principal.id, principal.kind, principal.issuer) as MembershipRow | undefined);
    return row ? map(row) : null;
  }

  list(projectIdValue: string): ProjectMembership[] {
    const projectId = text(projectIdValue, 'Project id', 200);
    return this.database.read(db => (db.prepare(`${select} WHERE project_id = ? ORDER BY principal_kind, principal_id, issuer`)
      .all(projectId) as MembershipRow[]).map(map));
  }

  getById(projectIdValue: string, idValue: string): ProjectMembership | null {
    const projectId = text(projectIdValue, 'Project id', 200);
    const id = text(idValue, 'Membership id', 200);
    const row = this.database.read(db => db.prepare(`${select} WHERE project_id = ? AND id = ?`).get(projectId, id) as MembershipRow | undefined);
    return row ? map(row) : null;
  }

  transitionStatus(projectIdValue: string, idValue: string, expectedVersion: number, status: ProjectMembershipStatus,
    actorIdValue: string, eventContext: Omit<DomainEventContext, 'actor'>, reasonValue: string): ProjectMembership | null {
    const projectId = text(projectIdValue, 'Project id', 200);
    const id = text(idValue, 'Membership id', 200);
    const actorId = text(actorIdValue, 'Membership actor id', 200);
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || !['active', 'suspended', 'revoked'].includes(status)) {
      throw new Error('Project membership update is invalid');
    }
    const reason = text(reasonValue, 'Membership change reason', 2000);
    const at = this.now().toISOString();
    const changed = this.database.transaction(db => {
      const current = db.prepare(`${select} WHERE project_id = ? AND id = ?`).get(projectId, id) as MembershipRow | undefined;
      if (!current || current.version !== expectedVersion) return false;
      if (current.status === status) return true;
      if (current.status === 'revoked') throw new Error('Revoked membership cannot be reactivated or changed');
      if (current.role === 'owner' && current.status === 'active' && status !== 'active') {
        const activeOwners = db.prepare(`SELECT count(*) AS count FROM core_project_memberships
          WHERE project_id = ? AND role = 'owner' AND status = 'active'`).get(projectId) as { count: number };
        if (activeOwners.count <= 1) throw new Error('The last active Project Owner cannot be suspended or revoked');
      }
      db.prepare(`UPDATE core_project_memberships SET status = ?, version = version + 1, updated_at = ?, revoked_at = ?
        WHERE project_id = ? AND id = ? AND version = ?`)
        .run(status, at, status === 'revoked' ? at : null, projectId, id, expectedVersion);
      appendDomainEvent(db, { ...eventContext, actor: { type: 'principal', id: actorId }, projectId,
        aggregateType: 'ProjectMembership', aggregateId: id, aggregateVersion: expectedVersion + 1,
        eventType: 'ProjectMembershipStatusChanged', payload: { schema_version: 1, principalId: current.principal_id,
          principalKind: current.principal_kind, issuer: current.issuer, role: current.role,
          previousStatus: current.status, status, membershipVersion: expectedVersion + 1, reason } });
      return true;
    });
    return changed ? this.getById(projectId, id) : null;
  }

  isActive(projectId: string, principal: AuthenticatedPrincipal): boolean {
    return this.get(projectId, principal)?.status === 'active';
  }

  activeRoleSnapshot(projectIdValue: string, principalValue: unknown): string | null {
    const projectId = text(projectIdValue, 'Project id', 200);
    const principal = parseAuthenticatedPrincipal(principalValue);
    if (!principal) return null;
    const row = this.database.readSnapshot(db => db.prepare(`SELECT role FROM core_project_memberships
      WHERE project_id = ? AND principal_id = ? AND principal_kind = ? AND issuer = ? AND status = 'active'`)
      .get(projectId, principal.id, principal.kind, principal.issuer) as { role: string } | undefined);
    return row?.role ?? null;
  }

  authorizationSnapshot(projectIdValue: string, principalValue: unknown, permissions: readonly PlanningPermission[],
    rolePermissions: Readonly<Record<string, readonly PlanningPermission[]>>, grants?: AuthorizationGrantRepository): readonly PlanningPermission[] {
    const projectId = text(projectIdValue, 'Project id', 200);
    return this.authorizationSnapshotForProjects([projectId], principalValue, permissions,
      rolePermissions, grants).get(projectId) ?? [];
  }

  authorizationSnapshotForProjects(projectIdValues: readonly string[], principalValue: unknown,
    permissions: readonly PlanningPermission[], rolePermissions: Readonly<Record<string, readonly PlanningPermission[]>>,
    grants?: AuthorizationGrantRepository): ReadonlyMap<string, readonly PlanningPermission[]> {
    const projectIds = [...new Set(projectIdValues.map(value => text(value, 'Project id', 200)))];
    const principal = parseAuthenticatedPrincipal(principalValue);
    if (!principal || principal.kind !== 'human_user') return new Map();
    return this.database.readSnapshot(db => {
      const result = new Map<string, readonly PlanningPermission[]>();
      const query = db.prepare(`${select} WHERE project_id = ? AND principal_id = ? AND principal_kind = ? AND issuer = ? AND status = 'active'`);
      for (const projectId of projectIds) {
        const row = query.get(projectId, principal.id, principal.kind, principal.issuer) as MembershipRow | undefined;
        if (!row || !Object.hasOwn(rolePermissions, row.role)) { result.set(projectId, []); continue; }
        const roleAllowed = rolePermissions[row.role];
        if (!Array.isArray(roleAllowed)) { result.set(projectId, []); continue; }
        result.set(projectId, permissions.filter(permission => roleAllowed.includes(permission) &&
          !!grants?.hasActiveExactInSnapshot(db, { projectId, principal, permission,
            resourceScope: { schema_version: 1, resourceType: 'project', resourceId: projectId } })));
      }
      return result;
    });
  }
}

export class ProjectMembershipAdministrationService {
  constructor(private readonly projects: ProjectRepository, private readonly memberships: ProjectMembershipRepository,
    private readonly authorization: PlanningAuthorization) {}

  list(context: ProjectContext): ProjectMembership[] {
    this.authorization.assertAllowed(context, 'membership:read');
    if (!this.projects.get(context.projectId)) throw new PlanningError('NOT_FOUND', 404, 'Project not found');
    return this.memberships.list(context.projectId);
  }

  transition(context: ProjectContext, membershipId: string, expectedVersion: number,
    status: 'suspended' | 'revoked', reason: string): ProjectMembership {
    this.authorization.assertAllowed(context, 'membership:manage');
    if (!this.projects.get(context.projectId)) throw new PlanningError('NOT_FOUND', 404, 'Project not found');
    const current = this.memberships.getById(context.projectId, membershipId);
    if (!current) throw new PlanningError('NOT_FOUND', 404, 'Project membership not found');
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new PlanningError('INVALID_INPUT', 400, 'Membership version is invalid');
    if (!['suspended', 'revoked'].includes(status)) throw new PlanningError('INVALID_INPUT', 400, 'Membership status is invalid');
    if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 2000) throw new PlanningError('INVALID_INPUT', 400, 'Membership change reason is invalid');
    const updated = this.memberships.transitionStatus(context.projectId, current.id, expectedVersion, status,
      context.principalId,
      { correlationId: context.correlationId ?? randomUUID(), causationId: context.causationId ?? null }, reason);
    if (!updated) throw new PlanningError('CONFLICT', 409, 'Project membership version changed');
    return updated;
  }
}

/**
 * Production adapter for the Planning API. Authentication is delegated to the
 * configured trusted credential resolver; membership is checked on every
 * authorization call. Missing role policy, membership, or permission denies.
 */
export class MembershipPlanningIdentity implements PlanningApiIdentity {
  private readonly rolePermissions: Readonly<Record<string, readonly PlanningPermission[]>>;
  constructor(
    private readonly principalResolver: { resolvePrincipal(request: Request): Promise<unknown> | unknown },
    private readonly memberships: ProjectMembershipRepository,
    rolePermissions: Readonly<Record<string, readonly PlanningPermission[]>>,
    private readonly grants?: AuthorizationGrantRepository
  ) {
    this.rolePermissions = Object.freeze(Object.fromEntries(Object.entries(rolePermissions)
      .map(([role, permissions]) => [role, Object.freeze([...permissions])] as const)));
  }

  resolvePrincipal(request: Request): Promise<unknown> | unknown {
    return this.principalResolver.resolvePrincipal(request);
  }

  authorize(principalValue: AuthenticatedPrincipal, projectId: string, permission: PlanningPermission): boolean {
    return this.authorizeMany(principalValue, projectId, [permission]).includes(permission);
  }

  authorizeMany(principalValue: AuthenticatedPrincipal, projectId: string,
    permissions: readonly PlanningPermission[]): readonly PlanningPermission[] {
    const principal = parseAuthenticatedPrincipal(principalValue);
    if (!principal || principal.kind !== 'human_user' || typeof projectId !== 'string' || projectId.length < 1 || projectId.length > 200 || projectId.trim() !== projectId) return [];
    return this.memberships.authorizationSnapshot(projectId, principal, permissions, this.rolePermissions, this.grants);
  }

  authorizeProjects(principalValue: AuthenticatedPrincipal, projectIds: readonly string[],
    permissions: readonly PlanningPermission[]): readonly string[] {
    const principal = parseAuthenticatedPrincipal(principalValue);
    if (!principal || principal.kind !== 'human_user' || !Array.isArray(projectIds) || projectIds.some(id =>
      typeof id !== 'string' || id.length < 1 || id.length > 200 || id.trim() !== id)) return [];
    const decisions = this.memberships.authorizationSnapshotForProjects(projectIds, principal, permissions,
      this.rolePermissions, this.grants);
    return [...decisions].filter(([, allowed]) => permissions.every(permission => allowed.includes(permission)))
      .map(([projectId]) => projectId);
  }
}
