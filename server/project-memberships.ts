import { randomUUID } from 'node:crypto';
import type { CoreDatabase } from './core-database.js';
import type { PlanningPermission } from './planning-application.js';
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

  add(projectIdValue: string, principalValue: unknown, roleValue: string): ProjectMembership {
    const projectId = text(projectIdValue, 'Project id', 200);
    const principal = parseAuthenticatedPrincipal(principalValue);
    if (!principal || principal.kind !== 'human_user') throw new Error('Project membership requires an authenticated HumanUser principal');
    const role = text(roleValue, 'Project role', 100);
    const at = this.now().toISOString();
    this.database.transaction(db => db.prepare(`INSERT INTO core_project_memberships
      (id, project_id, principal_id, principal_kind, issuer, role, status, version, created_at, updated_at, revoked_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, NULL)`)
      .run(randomUUID(), projectId, principal.id, principal.kind, principal.issuer, role, at, at));
    return this.get(projectId, principal)!;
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

  setStatus(projectIdValue: string, principalValue: unknown, expectedVersion: number,
    status: ProjectMembershipStatus, roleValue?: string): ProjectMembership | null {
    const projectId = text(projectIdValue, 'Project id', 200);
    const principal = parseAuthenticatedPrincipal(principalValue);
    if (!principal || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || !['active', 'suspended', 'revoked'].includes(status)) {
      throw new Error('Project membership update is invalid');
    }
    const role = roleValue === undefined ? null : text(roleValue, 'Project role', 100);
    const at = this.now().toISOString();
    const changed = this.database.transaction(db => db.prepare(`UPDATE core_project_memberships
      SET status = ?, role = COALESCE(?, role), version = version + 1, updated_at = ?, revoked_at = ?
      WHERE project_id = ? AND principal_id = ? AND principal_kind = ? AND issuer = ? AND version = ?`)
      .run(status, role, at, status === 'revoked' ? at : null, projectId, principal.id, principal.kind, principal.issuer, expectedVersion).changes);
    return changed === 1 ? this.get(projectId, principal) : null;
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
    rolePermissions: Readonly<Record<string, readonly PlanningPermission[]>>
  ) {
    this.rolePermissions = Object.freeze(Object.fromEntries(Object.entries(rolePermissions)
      .map(([role, permissions]) => [role, Object.freeze([...permissions])] as const)));
  }

  resolvePrincipal(request: Request): Promise<unknown> | unknown {
    return this.principalResolver.resolvePrincipal(request);
  }

  authorize(principalValue: AuthenticatedPrincipal, projectId: string, permission: PlanningPermission): boolean {
    const principal = parseAuthenticatedPrincipal(principalValue);
    if (!principal || principal.kind !== 'human_user' || typeof projectId !== 'string' || projectId.length < 1 || projectId.length > 200 || projectId.trim() !== projectId) return false;
    const member = this.memberships.get(projectId, principal);
    if (!member || member.status !== 'active') return false;
    if (!Object.hasOwn(this.rolePermissions, member.role)) return false;
    const allowed = this.rolePermissions[member.role];
    return Array.isArray(allowed) && allowed.includes(permission);
  }

  authorizeMany(principalValue: AuthenticatedPrincipal, projectId: string,
    permissions: readonly PlanningPermission[]): readonly PlanningPermission[] {
    const principal = parseAuthenticatedPrincipal(principalValue);
    if (!principal || principal.kind !== 'human_user' || typeof projectId !== 'string' || projectId.length < 1 || projectId.length > 200 || projectId.trim() !== projectId) return [];
    const role = this.memberships.activeRoleSnapshot(projectId, principal);
    if (role === null || !Object.hasOwn(this.rolePermissions, role)) return [];
    const allowed = this.rolePermissions[role];
    if (!Array.isArray(allowed)) return [];
    const allowedSet = new Set(allowed);
    return permissions.filter(permission => allowedSet.has(permission));
  }
}
