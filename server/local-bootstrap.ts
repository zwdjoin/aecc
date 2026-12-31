import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { CoreDatabase } from './core-database.js';
import type { CoreProjectRegistry } from './core-project-registry.js';
import { LocalIdentityAdapter } from './local-identity.js';
import { validate, type Project } from './registry.js';
import { parseAuthenticatedPrincipal, type AuthenticatedPrincipal } from './principal-contract.js';
import type { PlanningPermission } from './planning-application.js';
import { appendDomainEvent } from './domain-events.js';

export type BootstrapStatus = { initialized: boolean; providerAvailable: boolean; projectId: string | null };
const ownerProjectPermissions = ['project:create', 'project:read', 'project:write', 'project:delete', 'project:repository:bind', 'workspace:read', 'maef:read', 'membership:read', 'membership:manage', 'agent:read', 'agent:create', 'agent:write', 'agent:start', 'agent:stop', 'agent:delegate', 'delegation:read', 'delegation:create', 'delegation:execute', 'delegation:cancel', 'resource:read', 'resource:write', 'resource:delete', 'vision:read', 'vision:write', 'goal:read', 'goal:write', 'requirement:read', 'requirement:write', 'event:read', 'task:read', 'task:write', 'intervention:read', 'intervention:write', 'run:read', 'run:write', 'run:observe', 'evidence:read', 'evidence:write', 'evidence:verify', 'acceptance:read', 'acceptance:evaluate', 'acceptance:decide'] as const;

/** First-owner provisioning is only reachable through an injected trusted host identity adapter. */
export class LocalProjectBootstrap {
  constructor(private readonly database: CoreDatabase, private readonly registry: CoreProjectRegistry,
    private readonly identity: LocalIdentityAdapter | null, private readonly now: () => Date = () => new Date()) {}

  status(): BootstrapStatus {
    const row = this.database.read(db => db.prepare('SELECT project_id FROM core_installation_bootstrap WHERE singleton = 1').get() as { project_id: string } | undefined);
    return { initialized: !!row, providerAvailable: !!this.identity, projectId: row?.project_id ?? null };
  }

  resolvePrincipal(request: Request): AuthenticatedPrincipal | null {
    return this.identity?.resolvePrincipal(request) ?? null;
  }

  authorize(principal: AuthenticatedPrincipal, projectId: string, permission: PlanningPermission): boolean {
    return this.authorizeMany(principal, projectId, [permission]).includes(permission);
  }

  authorizeMany(principal: AuthenticatedPrincipal, projectId: string, permissions: readonly PlanningPermission[]): readonly PlanningPermission[] {
    if (principal.kind !== 'human_user' || !permissions.length) return [];
    return this.database.readSnapshot(db => {
      const now = this.now().toISOString();
      const membership = db.prepare(`SELECT 1 FROM core_project_memberships WHERE project_id=? AND principal_id=? AND principal_kind=? AND issuer=? AND status='active'`).get(projectId, principal.id, principal.kind, principal.issuer);
      if (!membership) return [];
      const query = db.prepare(`SELECT 1 FROM policy_grants WHERE project_id=? AND principal_id=? AND principal_kind=? AND issuer=? AND permission=? AND resource_scope_json=? AND status='active' AND valid_from<=? AND expires_at>? LIMIT 1`);
      return permissions.filter(permission => !!query.get(projectId, principal.id, principal.kind, principal.issuer, permission,
        JSON.stringify({ schema_version: 1, resourceType: 'project', resourceId: projectId }), now, now));
    });
  }

  authorizeProjects(principalValue: AuthenticatedPrincipal, projectIds: readonly string[], permissions: readonly PlanningPermission[]): readonly string[] {
    const principal = parseAuthenticatedPrincipal(principalValue);
    if (!principal || principal.kind !== 'human_user' || !Array.isArray(projectIds) ||
        projectIds.some(id => typeof id !== 'string' || id.length < 1 || id.length > 200 || id.trim() !== id) ||
        !Array.isArray(permissions) || permissions.length === 0) return [];
    const ids = [...new Set(projectIds)];
    const now = this.now().toISOString();
    // All membership and Grant decisions for a list request share one SQLite
    // read snapshot, so a concurrent revoke cannot produce a mixed-version list.
    return this.database.readSnapshot(db => {
      const membership = db.prepare(`SELECT 1 FROM core_project_memberships
        WHERE project_id=? AND principal_id=? AND principal_kind=? AND issuer=? AND status='active'`);
      const grant = db.prepare(`SELECT 1 FROM policy_grants
        WHERE project_id=? AND principal_id=? AND principal_kind=? AND issuer=? AND permission=?
          AND resource_scope_json=? AND status='active' AND valid_from<=? AND expires_at>? LIMIT 1`);
      return ids.filter(projectId => {
        if (!membership.get(projectId, principal.id, principal.kind, principal.issuer)) return false;
        const scope = JSON.stringify({ schema_version: 1, resourceType: 'project', resourceId: projectId });
        return permissions.every(permission => !!grant.get(projectId, principal.id, principal.kind, principal.issuer,
          permission, scope, now, now));
      });
    });
  }

  authorizeSystem(principal: AuthenticatedPrincipal, permission: PlanningPermission): boolean {
    if (principal.kind !== 'human_user') return false;
    return !!this.database.readSnapshot(db => {
      const now = this.now().toISOString();
      return db.prepare(`SELECT 1 FROM core_project_memberships m JOIN policy_grants g ON g.project_id=m.project_id AND g.principal_id=m.principal_id AND g.principal_kind=m.principal_kind AND g.issuer=m.issuer WHERE m.principal_id=? AND m.principal_kind=? AND m.issuer=? AND m.role='owner' AND m.status='active' AND g.status='active' AND g.permission=? AND g.resource_scope_json=json_object('schema_version',1,'resourceType','project','resourceId',m.project_id) AND g.valid_from<=? AND g.expires_at>? LIMIT 1`).get(principal.id, principal.kind, principal.issuer, permission, now, now);
    });
  }

  async initialize(request: Request, input: unknown): Promise<{ project: Project; principal: AuthenticatedPrincipal; credential: string }> {
    if (!this.identity) throw new Error('Trusted host identity is not configured');
    const body = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
    if (Object.keys(body).some(key => !['name', 'repository', 'statusLabels', 'priorityLabels'].includes(key))) throw new Error('Bootstrap accepts Project fields only');
    const projectId = randomUUID();
    const project = validate(body, projectId);
    const expiresAt = new Date(this.now().valueOf() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const credentialRecord = await this.identity.issueCredential(request, expiresAt);
    const principal: AuthenticatedPrincipal = { id: credentialRecord.principalId, kind: 'human_user', issuer: credentialRecord.issuer };
    try {
      const credential = await this.identity.retrieveCredential(request, credentialRecord.id);
      if (!credential) throw new Error('Credential is unavailable from the trusted host vault');
      this.initializeProject(principal, project);
      return { project, principal, credential };
    } catch (error) {
      await this.identity.revokeCredentialForTrustedHost(request, credentialRecord.id).catch(() => false);
      throw error;
    }
  }

  /** Trusted in-process composition only. This method is never exposed by an API route. */
  initializeForLocalProcess(principal: AuthenticatedPrincipal, input: unknown): Project {
    if (principal.kind !== 'human_user' || principal.issuer !== 'aecc-local-process') throw new Error('Trusted local process principal required');
    const project = validate(input, randomUUID());
    this.initializeProject(principal, project);
    return project;
  }

  private initializeProject(principal: AuthenticatedPrincipal, project: Project): void {
    const at = this.now().toISOString();
    this.database.transaction(db => {
      if (db.prepare('SELECT 1 FROM core_installation_bootstrap WHERE singleton = 1').get()) throw new Error('Installation is already initialized');
      // Importing legacy projects is not proof of ownership. Refuse takeover rather than assigning them to the first caller.
      if ((db.prepare('SELECT count(*) AS count FROM core_projects').get() as { count: number }).count !== 0) throw new Error('Existing Projects require an explicit trusted ownership recovery');
      db.prepare(`INSERT INTO core_projects(id, name, status, version, created_at, updated_at) VALUES (?, ?, 'active', 1, ?, ?)`).run(project.id, project.name, at, at);
      db.prepare(`INSERT INTO core_project_registry_settings(project_id, repository, display_order, status_labels_json, priority_labels_json, updated_at) VALUES (?, ?, 0, ?, ?, ?)`).run(project.id, project.repository, JSON.stringify(project.statusLabels), JSON.stringify(project.priorityLabels), at);
      const repositoryId = randomUUID();
      db.prepare(`INSERT INTO core_repositories(id, provider, canonical_url, platform_repo_id, created_at) VALUES (?, 'github', ?, NULL, ?)`).run(repositoryId, project.repository, at);
      db.prepare(`INSERT INTO core_project_repositories(id, project_id, repository_id, purpose, default_branch, created_at) VALUES (?, ?, ?, 'source', NULL, ?)`).run(randomUUID(), project.id, repositoryId, at);
      db.prepare(`INSERT INTO core_project_memberships(id, project_id, principal_id, principal_kind, issuer, role, status, version, created_at, updated_at, revoked_at) VALUES (?, ?, ?, 'human_user', ?, 'owner', 'active', 1, ?, ?, NULL)`).run(randomUUID(), project.id, principal.id, principal.issuer, at, at);
      for (const permission of ownerProjectPermissions) db.prepare(`INSERT INTO policy_grants(id, project_id, principal_id, principal_kind, issuer, permission, resource_scope_json, purpose_ref, valid_from, expires_at, status, created_by, created_at, revoked_at, revoked_by, revocation_reason, version) VALUES (?, ?, ?, 'human_user', ?, ?, ?, 'first-owner-bootstrap', ?, ?, 'active', ?, ?, NULL, NULL, NULL, 1)`).run(randomUUID(), project.id, principal.id, principal.issuer, permission, JSON.stringify({ schema_version: 1, resourceType: 'project', resourceId: project.id }), at, '9999-12-31T23:59:59.999Z', principal.id, at);
      db.prepare('INSERT INTO core_installation_bootstrap(singleton, owner_principal_id, owner_issuer, project_id, initialized_at) VALUES (1, ?, ?, ?, ?)').run(principal.id, principal.issuer, project.id, at);
      appendDomainEvent(db, {projectId:project.id,aggregateType:'Project',aggregateId:project.id,aggregateVersion:1,
        eventType:'ProjectCreated',actor:{type:'principal',id:principal.id},correlationId:randomUUID(),
        payload:{schema_version:1,name:project.name,repository:project.repository}});
    });
  }

  async createProject(principal: AuthenticatedPrincipal, input: unknown): Promise<Project> {
    const project = validate(input, randomUUID());
    const at = this.now().toISOString();
    return this.database.transaction(db => {
      const scope = JSON.stringify({ schema_version: 1, resourceType: 'project' });
      const owner = db.prepare(`SELECT m.project_id FROM core_project_memberships m JOIN policy_grants g ON g.project_id=m.project_id AND g.principal_id=m.principal_id AND g.principal_kind=m.principal_kind AND g.issuer=m.issuer WHERE m.principal_id=? AND m.principal_kind=? AND m.issuer=? AND m.role='owner' AND m.status='active' AND g.status='active' AND g.permission='project:create' AND g.resource_scope_json=json_set(?,'$.resourceId',m.project_id) AND g.valid_from<=? AND g.expires_at>? LIMIT 1`).get(principal.id, principal.kind, principal.issuer, scope, at, at);
      if (!owner) throw new Error('Project creation requires an active Owner and project:create Grant');
      const duplicate = db.prepare('SELECT 1 FROM core_project_registry_settings WHERE lower(repository)=lower(?)').get(project.repository);
      if (duplicate) throw new Error('Repository is already registered');
      db.prepare(`INSERT INTO core_projects(id, name, status, version, created_at, updated_at) VALUES (?, ?, 'active', 1, ?, ?)`).run(project.id, project.name, at, at);
      db.prepare(`INSERT INTO core_project_registry_settings(project_id, repository, display_order, status_labels_json, priority_labels_json, updated_at) VALUES (?, ?, (SELECT COALESCE(max(display_order), -1)+1 FROM core_project_registry_settings), ?, ?, ?)`).run(project.id, project.repository, JSON.stringify(project.statusLabels), JSON.stringify(project.priorityLabels), at);
      const repositoryId = randomUUID();
      db.prepare(`INSERT INTO core_repositories(id, provider, canonical_url, platform_repo_id, created_at) VALUES (?, 'github', ?, NULL, ?)`).run(repositoryId, project.repository, at);
      db.prepare(`INSERT INTO core_project_repositories(id, project_id, repository_id, purpose, default_branch, created_at) VALUES (?, ?, ?, 'source', NULL, ?)`).run(randomUUID(), project.id, repositoryId, at);
      db.prepare(`INSERT INTO core_project_memberships(id, project_id, principal_id, principal_kind, issuer, role, status, version, created_at, updated_at, revoked_at) VALUES (?, ?, ?, ?, ?, 'owner', 'active', 1, ?, ?, NULL)`).run(randomUUID(), project.id, principal.id, principal.kind, principal.issuer, at, at);
      for (const permission of ownerProjectPermissions) {
        db.prepare(`INSERT INTO policy_grants(id, project_id, principal_id, principal_kind, issuer, permission, resource_scope_json, purpose_ref, valid_from, expires_at, status, created_by, created_at, revoked_at, revoked_by, revocation_reason, version) VALUES (?, ?, ?, ?, ?, ?, ?, 'owner-project-create', ?, ?, 'active', ?, ?, NULL, NULL, NULL, 1)`).run(randomUUID(), project.id, principal.id, principal.kind, principal.issuer, permission, JSON.stringify({ schema_version: 1, resourceType: 'project', resourceId: project.id }), at, '9999-12-31T23:59:59.999Z', principal.id, at);
      }
      appendDomainEvent(db, {projectId:project.id,aggregateType:'Project',aggregateId:project.id,aggregateVersion:1,
        eventType:'ProjectCreated',actor:{type:'principal',id:principal.id},correlationId:randomUUID(),
        payload:{schema_version:1,name:project.name,repository:project.repository}});
      return project;
    });
  }
}
