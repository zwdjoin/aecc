import Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import { CoreDatabase } from './core-database.js';

export type WorkspaceStatus =
  | 'requested' | 'provisioning' | 'ready' | 'in_use' | 'quiescing' | 'releasing' | 'released'
  | 'provisioning_failed' | 'degraded' | 'recovery_required' | 'quarantined';
export type WorkspaceLeaseMode = 'read' | 'write';
export type WorkspaceLeaseStatus = 'active' | 'released' | 'recovery_required';
export type WorkspaceLeaseOwnerKind = 'human' | 'runtime' | 'agent' | 'task' | 'run';

export interface WorkspaceRecord {
  id: string;
  projectId: string;
  repositoryId: string;
  repositoryPurpose: 'source' | 'requirements' | 'documentation' | 'delivery';
  rootRef: string;
  kind: 'git_worktree';
  status: WorkspaceStatus;
  generation: number;
  version: number;
  healthCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceLeaseRecord {
  id: string;
  projectId: string;
  workspaceId: string;
  ownerKind: WorkspaceLeaseOwnerKind;
  ownerId: string;
  mode: WorkspaceLeaseMode;
  status: WorkspaceLeaseStatus;
  generation: number;
  version: number;
  idempotencyKey: string;
  requestHash: string;
  createdAt: string;
  expiresAt: string;
  heartbeatAt: string;
  releasedAt: string | null;
}

export interface WorkspaceFencingContext {
  projectId: string;
  workspaceId: string;
  leaseId: string;
  ownerKind: WorkspaceLeaseOwnerKind;
  ownerId: string;
  generation: number;
  leaseVersion: number;
}

export interface WorkspaceReleaseAssessment {
  workspaceId: string;
  projectId: string;
  generation: number;
  aggregateVersion: number;
  safeToRelease: boolean;
  activeProcessCount: number;
  activeRunCount: number;
  gitState: 'clean' | 'changes_preserved' | 'unknown';
  evidenceRef: string | null;
  verifiedAt: string;
}

export interface WorkspaceReleaseInspector {
  inspect(input: { workspace: WorkspaceRecord }): Promise<WorkspaceReleaseAssessment>;
}

export class WorkspaceLifecycleError extends Error {
  constructor(readonly code: 'INVALID_INPUT' | 'NOT_FOUND' | 'CONFLICT' | 'STALE_VERSION' | 'UNSAFE' | 'IDEMPOTENCY_CONFLICT', message: string) {
    super(message);
  }
}

const statusTransitions: Record<WorkspaceStatus, ReadonlySet<WorkspaceStatus>> = {
  requested: new Set(['provisioning', 'provisioning_failed', 'quarantined']),
  provisioning: new Set(['ready', 'provisioning_failed', 'degraded', 'recovery_required', 'quarantined']),
  ready: new Set(['quiescing', 'degraded', 'recovery_required', 'quarantined']),
  in_use: new Set(['quiescing', 'degraded', 'recovery_required', 'quarantined']),
  quiescing: new Set(['releasing', 'recovery_required', 'quarantined']),
  releasing: new Set(['recovery_required', 'quarantined']),
  released: new Set(),
  provisioning_failed: new Set(['recovery_required', 'quarantined']),
  degraded: new Set(['recovery_required', 'quarantined']),
  recovery_required: new Set(['quarantined']),
  quarantined: new Set(),
};

const workspaceSelect = `SELECT id, project_id AS projectId, repository_id AS repositoryId,
  repository_purpose AS repositoryPurpose,
  root_ref AS rootRef, workspace_kind AS kind, lifecycle_status AS status,
  generation, aggregate_version AS version, health_code AS healthCode,
  created_at AS createdAt, updated_at AS updatedAt FROM runtime_workspaces`;
const leaseSelect = `SELECT id, project_id AS projectId, workspace_id AS workspaceId,
  owner_kind AS ownerKind, owner_id AS ownerId, mode, status, generation, version,
  idempotency_key AS idempotencyKey, request_hash AS requestHash,
  created_at AS createdAt, expires_at AS expiresAt, heartbeat_at AS heartbeatAt,
  released_at AS releasedAt FROM runtime_workspace_leases`;

function requiredText(value: unknown, label: string, max = 200): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new WorkspaceLifecycleError('INVALID_INPUT', `${label} is invalid`);
  }
  return value.trim();
}

function utc(value: string): boolean {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function requestHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function event(db: Database.Database, input: {
  projectId: string; workspaceId: string; version: number; generation: number;
  type: string; payload: Record<string, unknown>; at: string;
}): void {
  db.prepare(`INSERT INTO runtime_workspace_events
    (id, project_id, workspace_id, aggregate_version, generation, event_type, payload_json, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(randomUUID(), input.projectId, input.workspaceId, input.version, input.generation,
      input.type, JSON.stringify({ schema_version: 1, ...input.payload }), input.at);
}

export class WorkspaceLifecycleRepository {
  constructor(private readonly core: CoreDatabase, private readonly releaseInspector?: WorkspaceReleaseInspector) {}

  create(input: { id?: string; projectId: string; repositoryId: string; repositoryPurpose?: 'source' | 'requirements' | 'documentation' | 'delivery'; rootRef: string }): WorkspaceRecord {
    const id = input.id === undefined ? randomUUID() : requiredText(input.id, 'Workspace ID');
    const projectId = requiredText(input.projectId, 'Project ID');
    const repositoryId = requiredText(input.repositoryId, 'Repository ID');
    const repositoryPurpose = input.repositoryPurpose ?? 'source';
    const rootRef = requiredText(input.rootRef, 'Root reference');
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(rootRef)) {
      throw new WorkspaceLifecycleError('INVALID_INPUT', 'Root reference must be an opaque identifier, not a path');
    }
    const now = new Date().toISOString();
    this.core.transaction(db => {
      const linked = db.prepare('SELECT 1 AS linked FROM core_project_repositories WHERE project_id = ? AND repository_id = ? AND purpose = ?')
        .get(projectId, repositoryId, repositoryPurpose);
      if (!linked) throw new WorkspaceLifecycleError('CONFLICT', 'Repository is not linked to the Project');
      db.prepare(`INSERT INTO runtime_workspaces
        (id, project_id, repository_id, repository_purpose, root_ref, workspace_kind, lifecycle_status, generation,
         aggregate_version, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'git_worktree', 'requested', 0, 1, ?, ?)`) 
        .run(id, projectId, repositoryId, repositoryPurpose, rootRef, now, now);
      event(db, { projectId, workspaceId: id, version: 1, generation: 0,
        type: 'WorkspaceRequested', payload: { repositoryId, rootRef }, at: now });
    });
    return this.get(projectId, id)!;
  }

  get(projectId: string, id: string): WorkspaceRecord | null {
    return this.core.read(db => (db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(projectId, id) as WorkspaceRecord | undefined) ?? null);
  }

  list(projectId: string, offset = 0, limit = 50): { workspaces: WorkspaceRecord[]; total: number; nextOffset: number | null } {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new WorkspaceLifecycleError('INVALID_INPUT', 'Workspace pagination is invalid');
    return this.core.readSnapshot(db => {
      const total = Number((db.prepare('SELECT count(*) AS count FROM runtime_workspaces WHERE project_id=?').get(projectId) as {count: number}).count);
      const workspaces = db.prepare(`${workspaceSelect} WHERE project_id=? ORDER BY created_at,id LIMIT ? OFFSET ?`).all(projectId, limit, offset) as WorkspaceRecord[];
      return {workspaces, total, nextOffset: offset + workspaces.length < total ? offset + workspaces.length : null};
    });
  }

  listLeases(projectId: string, workspaceId: string): WorkspaceLeaseRecord[] {
    return this.core.read(db => db.prepare(`${leaseSelect} WHERE project_id = ? AND workspace_id = ? ORDER BY created_at, id`)
      .all(projectId, workspaceId) as WorkspaceLeaseRecord[]);
  }

  linkTask(input: { projectId: string; workspaceId: string; taskId: string; purpose: 'development' | 'review' | 'integration' | 'comparison' }): void {
    const projectId = requiredText(input.projectId, 'Project ID');
    const workspaceId = requiredText(input.workspaceId, 'Workspace ID');
    const taskId = requiredText(input.taskId, 'Task ID');
    const at = new Date().toISOString();
    this.core.transaction(db => {
      const workspace = db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`)
        .get(projectId, workspaceId) as WorkspaceRecord | undefined;
      if (!workspace) throw new WorkspaceLifecycleError('NOT_FOUND', 'Workspace not found in Project');
      if (!['requested', 'provisioning', 'ready', 'in_use'].includes(workspace.status)) {
        throw new WorkspaceLifecycleError('UNSAFE', 'Workspace status does not allow a new Task link');
      }
      if (!db.prepare('SELECT 1 FROM execution_tasks WHERE project_id = ? AND id = ?').get(projectId, taskId)) {
        throw new WorkspaceLifecycleError('NOT_FOUND', 'Task not found in Project');
      }
      db.prepare(`INSERT INTO runtime_workspace_task_links(id, project_id, workspace_id, task_id, purpose, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`)
        .run(randomUUID(), projectId, workspaceId, taskId, input.purpose, at);
      const changed = db.prepare(`UPDATE runtime_workspaces SET aggregate_version = aggregate_version + 1, updated_at = ?
        WHERE project_id = ? AND id = ? AND aggregate_version = ?`).run(at, projectId, workspaceId, workspace.version);
      if (changed.changes !== 1) throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace changed while linking Task');
      event(db, { projectId, workspaceId, version: workspace.version + 1, generation: workspace.generation,
        type: 'WorkspaceTaskLinked', payload: { taskId, purpose: input.purpose }, at });
    });
  }

  linkRun(input: {
    projectId: string; workspaceId: string; runId: string; purpose: 'execution' | 'review' | 'recovery';
    leaseId?: string | null; generation?: number; at?: string;
  }): void {
    const projectId = requiredText(input.projectId, 'Project ID');
    const workspaceId = requiredText(input.workspaceId, 'Workspace ID');
    const runId = requiredText(input.runId, 'Run ID');
    const at = input.at ?? new Date().toISOString();
    if (!utc(at)) throw new WorkspaceLifecycleError('INVALID_INPUT', 'Link time must be UTC ISO-8601');
    this.core.transaction(db => {
      const workspace = db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`)
        .get(projectId, workspaceId) as WorkspaceRecord | undefined;
      if (!workspace) throw new WorkspaceLifecycleError('NOT_FOUND', 'Workspace not found in Project');
      if (['released', 'releasing', 'quarantined', 'provisioning_failed'].includes(workspace.status)) {
        throw new WorkspaceLifecycleError('UNSAFE', 'Workspace status does not allow a new Run link');
      }
      if (!db.prepare('SELECT 1 FROM execution_runs WHERE project_id = ? AND id = ?').get(projectId, runId)) {
        throw new WorkspaceLifecycleError('NOT_FOUND', 'Run not found in Project');
      }
      const generation = input.generation ?? workspace.generation;
      if (!Number.isSafeInteger(generation) || generation !== workspace.generation) {
        throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace generation changed before Run link');
      }
      if (input.leaseId) {
        const lease = db.prepare(`SELECT mode, status, generation, expires_at AS expiresAt FROM runtime_workspace_leases
          WHERE project_id = ? AND workspace_id = ? AND id = ?`).get(projectId, workspaceId, input.leaseId) as
          { mode: WorkspaceLeaseMode; status: WorkspaceLeaseStatus; generation: number; expiresAt: string } | undefined;
        if (!lease || lease.status !== 'active' || lease.generation !== generation || Date.parse(lease.expiresAt) <= Date.parse(at)) {
          throw new WorkspaceLifecycleError('UNSAFE', 'Run link requires a current active Workspace lease');
        }
        if (input.purpose === 'execution' && lease.mode !== 'write') {
          throw new WorkspaceLifecycleError('UNSAFE', 'Execution Run requires a write lease');
        }
        if (input.purpose === 'execution' && workspace.status !== 'in_use') {
          throw new WorkspaceLifecycleError('UNSAFE', 'Execution Run requires an in-use Workspace');
        }
      }
      if (input.purpose === 'execution' && !input.leaseId) {
        throw new WorkspaceLifecycleError('UNSAFE', 'Execution Run requires a current write lease');
      }
      db.prepare(`INSERT INTO runtime_workspace_run_links
        (id, project_id, workspace_id, run_id, lease_id, workspace_generation, purpose, linked_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(randomUUID(), projectId, workspaceId, runId, input.leaseId ?? null, generation, input.purpose, at);
      const changed = db.prepare(`UPDATE runtime_workspaces SET aggregate_version = aggregate_version + 1, updated_at = ?
        WHERE project_id = ? AND id = ? AND aggregate_version = ?`).run(at, projectId, workspaceId, workspace.version);
      if (changed.changes !== 1) throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace changed while linking Run');
      event(db, { projectId, workspaceId, version: workspace.version + 1, generation,
        type: 'WorkspaceRunLinked', payload: { runId, leaseId: input.leaseId ?? null, purpose: input.purpose }, at });
    });
  }

  transition(projectId: string, workspaceId: string, expectedVersion: number, next: WorkspaceStatus, healthCode: string | null = null): WorkspaceRecord {
    const now = new Date().toISOString();
    return this.core.transaction(db => {
      const current = db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(projectId, workspaceId) as WorkspaceRecord | undefined;
      if (!current) throw new WorkspaceLifecycleError('NOT_FOUND', 'Workspace not found in Project');
      if (current.version !== expectedVersion) throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace version changed');
      if (!statusTransitions[current.status].has(next)) throw new WorkspaceLifecycleError('CONFLICT', `Illegal Workspace transition ${current.status} -> ${next}`);
      if (next === 'released') throw new WorkspaceLifecycleError('UNSAFE', 'Released requires a trusted safety inspection');
      if (next === 'in_use') throw new WorkspaceLifecycleError('UNSAFE', 'InUse is entered by an active lease acquisition');
      if (next === 'releasing') {
        const busy = db.prepare(`SELECT 1 AS busy FROM runtime_workspace_leases
          WHERE project_id = ? AND workspace_id = ? AND status <> 'released' LIMIT 1`).get(projectId, workspaceId);
        if (busy) throw new WorkspaceLifecycleError('UNSAFE', 'Workspace has active or unresolved leases');
        const running = db.prepare(`SELECT 1 AS busy FROM runtime_workspace_run_links l
          JOIN execution_runs r ON r.project_id = l.project_id AND r.id = l.run_id
          WHERE l.project_id = ? AND l.workspace_id = ? AND r.status NOT IN ('succeeded', 'failed', 'cancelled') LIMIT 1`)
          .get(projectId, workspaceId);
        if (running) throw new WorkspaceLifecycleError('UNSAFE', 'Workspace has a nonterminal Run');
      }
      const result = db.prepare(`UPDATE runtime_workspaces SET lifecycle_status = ?, health_code = ?,
        aggregate_version = aggregate_version + 1, updated_at = ?
        WHERE project_id = ? AND id = ? AND aggregate_version = ?`)
        .run(next, healthCode, now, projectId, workspaceId, expectedVersion);
      if (result.changes !== 1) throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace version changed');
      event(db, { projectId, workspaceId, version: expectedVersion + 1, generation: current.generation,
        type: 'WorkspaceStatusChanged', payload: { from: current.status, to: next, healthCode }, at: now });
      return db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(projectId, workspaceId) as WorkspaceRecord;
    });
  }

  acquireLease(input: {
    projectId: string; workspaceId: string; ownerKind: WorkspaceLeaseOwnerKind; ownerId: string;
    mode: WorkspaceLeaseMode; idempotencyKey: string; expectedWorkspaceVersion: number;
    ttlMs: number; now?: string;
  }): { workspace: WorkspaceRecord; lease: WorkspaceLeaseRecord } {
    const projectId = requiredText(input.projectId, 'Project ID');
    const workspaceId = requiredText(input.workspaceId, 'Workspace ID');
    const ownerId = requiredText(input.ownerId, 'Owner ID');
    const idempotencyKey = requiredText(input.idempotencyKey, 'Idempotency key');
    const now = input.now ?? new Date().toISOString();
    if (!utc(now) || !Number.isSafeInteger(input.ttlMs) || input.ttlMs < 1000 || input.ttlMs > 86_400_000) {
      throw new WorkspaceLifecycleError('INVALID_INPUT', 'Lease time/TTL is invalid');
    }
    if (!['human', 'runtime', 'agent', 'task', 'run'].includes(input.ownerKind) || !['read', 'write'].includes(input.mode)) {
      throw new WorkspaceLifecycleError('INVALID_INPUT', 'Lease owner or mode is invalid');
    }
    const hash = requestHash({ projectId, workspaceId, ownerKind: input.ownerKind, ownerId, mode: input.mode, ttlMs: input.ttlMs });
    const id = randomUUID();
    const expiresAt = new Date(Date.parse(now) + input.ttlMs).toISOString();
    return this.core.transaction(db => {
      const prior = db.prepare(`${leaseSelect} WHERE project_id = ? AND idempotency_key = ?`).get(projectId, idempotencyKey) as WorkspaceLeaseRecord | undefined;
      if (prior) {
        if (prior.requestHash !== hash) throw new WorkspaceLifecycleError('IDEMPOTENCY_CONFLICT', 'Idempotency key was used for a different lease request');
        const workspace = db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(projectId, prior.workspaceId) as WorkspaceRecord;
        return { workspace, lease: prior };
      }
      const current = db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(projectId, workspaceId) as WorkspaceRecord | undefined;
      if (!current) throw new WorkspaceLifecycleError('NOT_FOUND', 'Workspace not found in Project');
      if (current.version !== input.expectedWorkspaceVersion) throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace version changed');
      if (!['ready', 'in_use'].includes(current.status)) throw new WorkspaceLifecycleError('UNSAFE', 'Workspace is not available for a new lease');
      const existing = db.prepare(`SELECT mode, status, expires_at AS expiresAt FROM runtime_workspace_leases
        WHERE project_id = ? AND workspace_id = ? AND status <> 'released'`).all(projectId, workspaceId) as
        Array<{ mode: WorkspaceLeaseMode; status: WorkspaceLeaseStatus; expiresAt: string }>;
      if (existing.some(lease => lease.status !== 'active' || Date.parse(lease.expiresAt) <= Date.parse(now)) ||
          (input.mode === 'write' && existing.length > 0) ||
          (input.mode === 'read' && existing.some(lease => lease.mode === 'write'))) {
        throw new WorkspaceLifecycleError('CONFLICT', 'Workspace has a conflicting or unresolved lease');
      }
      const generation = input.mode === 'write' ? current.generation + 1 : current.generation;
      const nextVersion = current.version + 1;
      const nextStatus = current.status === 'ready' ? 'in_use' : current.status;
      const changed = db.prepare(`UPDATE runtime_workspaces SET lifecycle_status = ?, generation = ?,
        aggregate_version = aggregate_version + 1, updated_at = ?
        WHERE project_id = ? AND id = ? AND aggregate_version = ?`)
        .run(nextStatus, generation, now, projectId, workspaceId, input.expectedWorkspaceVersion);
      if (changed.changes !== 1) throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace version changed');
      db.prepare(`INSERT INTO runtime_workspace_leases
        (id, project_id, workspace_id, owner_kind, owner_id, mode, status, generation, version,
         idempotency_key, request_hash, created_at, expires_at, heartbeat_at)
        VALUES (?, ?, ?, ?, ?, ?, 'active', ?, 1, ?, ?, ?, ?, ?)`)
        .run(id, projectId, workspaceId, input.ownerKind, ownerId, input.mode, generation,
          idempotencyKey, hash, now, expiresAt, now);
      event(db, { projectId, workspaceId, version: nextVersion, generation,
        type: 'WorkspaceLeaseAcquired', payload: { leaseId: id, ownerKind: input.ownerKind, ownerId, mode: input.mode }, at: now });
      return {
        workspace: db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(projectId, workspaceId) as WorkspaceRecord,
        lease: db.prepare(`${leaseSelect} WHERE project_id = ? AND id = ?`).get(projectId, id) as WorkspaceLeaseRecord,
      };
    });
  }

  renewLease(input: WorkspaceFencingContext & { expectedWorkspaceVersion: number; ttlMs: number; now?: string }): WorkspaceLeaseRecord {
    const now = input.now ?? new Date().toISOString();
    if (!utc(now) || !Number.isSafeInteger(input.ttlMs) || input.ttlMs < 1000 || input.ttlMs > 86_400_000) {
      throw new WorkspaceLifecycleError('INVALID_INPUT', 'Lease time/TTL is invalid');
    }
    return this.core.transaction(db => {
      const workspace = db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(input.projectId, input.workspaceId) as WorkspaceRecord | undefined;
      const lease = db.prepare(`${leaseSelect} WHERE project_id = ? AND workspace_id = ? AND id = ?`).get(input.projectId, input.workspaceId, input.leaseId) as WorkspaceLeaseRecord | undefined;
      if (!workspace || !lease) throw new WorkspaceLifecycleError('NOT_FOUND', 'Workspace lease not found');
      if (workspace.version !== input.expectedWorkspaceVersion || lease.version !== input.leaseVersion ||
          lease.generation !== input.generation || workspace.generation !== input.generation ||
          lease.ownerKind !== input.ownerKind || lease.ownerId !== input.ownerId) {
        throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace lease fencing context is stale');
      }
      if (lease.status !== 'active' || Date.parse(lease.expiresAt) <= Date.parse(now)) {
        throw new WorkspaceLifecycleError('UNSAFE', 'Expired or inactive lease cannot be renewed');
      }
      const expiresAt = new Date(Date.parse(now) + input.ttlMs).toISOString();
      const result = db.prepare(`UPDATE runtime_workspace_leases SET version = version + 1, expires_at = ?, heartbeat_at = ?
        WHERE project_id = ? AND workspace_id = ? AND id = ? AND status = 'active' AND version = ? AND generation = ?`)
        .run(expiresAt, now, input.projectId, input.workspaceId, input.leaseId, input.leaseVersion, input.generation);
      const changedWorkspace = db.prepare(`UPDATE runtime_workspaces SET aggregate_version = aggregate_version + 1, updated_at = ?
        WHERE project_id = ? AND id = ? AND aggregate_version = ? AND generation = ? AND lifecycle_status = 'in_use'`)
        .run(now, input.projectId, input.workspaceId, input.expectedWorkspaceVersion, input.generation);
      if (result.changes !== 1 || changedWorkspace.changes !== 1) throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace or lease changed during renewal');
      event(db, { projectId: input.projectId, workspaceId: input.workspaceId, version: input.expectedWorkspaceVersion + 1,
        generation: input.generation, type: 'WorkspaceLeaseRenewed', payload: { leaseId: input.leaseId }, at: now });
      return db.prepare(`${leaseSelect} WHERE project_id = ? AND id = ?`).get(input.projectId, input.leaseId) as WorkspaceLeaseRecord;
    });
  }

  releaseLease(input: WorkspaceFencingContext & { expectedWorkspaceVersion: number; now?: string }): WorkspaceLeaseRecord {
    const now = input.now ?? new Date().toISOString();
    if (!utc(now)) throw new WorkspaceLifecycleError('INVALID_INPUT', 'Release time must be UTC ISO-8601');
    return this.core.transaction(db => {
      const workspace = db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(input.projectId, input.workspaceId) as WorkspaceRecord | undefined;
      const lease = db.prepare(`${leaseSelect} WHERE project_id = ? AND workspace_id = ? AND id = ?`).get(input.projectId, input.workspaceId, input.leaseId) as WorkspaceLeaseRecord | undefined;
      if (!workspace || !lease) throw new WorkspaceLifecycleError('NOT_FOUND', 'Workspace lease not found');
      if (lease.status === 'released' && lease.ownerKind === input.ownerKind && lease.ownerId === input.ownerId) return lease;
      if (workspace.version !== input.expectedWorkspaceVersion || lease.version !== input.leaseVersion ||
          lease.generation !== input.generation || workspace.generation !== input.generation ||
          lease.ownerKind !== input.ownerKind || lease.ownerId !== input.ownerId) {
        throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace lease fencing context is stale');
      }
      if (lease.status !== 'active' || Date.parse(lease.expiresAt) <= Date.parse(now)) {
        throw new WorkspaceLifecycleError('UNSAFE', 'Expired or unresolved lease requires recovery, not release');
      }
      const result = db.prepare(`UPDATE runtime_workspace_leases SET status = 'released', version = version + 1, released_at = ?, heartbeat_at = ?
        WHERE project_id = ? AND workspace_id = ? AND id = ? AND status = 'active' AND version = ? AND generation = ?`)
        .run(now, now, input.projectId, input.workspaceId, input.leaseId, input.leaseVersion, input.generation);
      const changedWorkspace = db.prepare(`UPDATE runtime_workspaces SET aggregate_version = aggregate_version + 1, updated_at = ?
        WHERE project_id = ? AND id = ? AND aggregate_version = ? AND generation = ?`)
        .run(now, input.projectId, input.workspaceId, input.expectedWorkspaceVersion, input.generation);
      if (result.changes !== 1 || changedWorkspace.changes !== 1) throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace or lease changed during release');
      event(db, { projectId: input.projectId, workspaceId: input.workspaceId, version: input.expectedWorkspaceVersion + 1,
        generation: input.generation, type: 'WorkspaceLeaseReleased', payload: { leaseId: input.leaseId }, at: now });
      return db.prepare(`${leaseSelect} WHERE project_id = ? AND id = ?`).get(input.projectId, input.leaseId) as WorkspaceLeaseRecord;
    });
  }

  requireCurrentWriteLease<T>(context: WorkspaceFencingContext, work: (database: Database.Database) => T, now = new Date().toISOString()): T {
    if (!utc(now)) throw new WorkspaceLifecycleError('INVALID_INPUT', 'Fence time must be UTC ISO-8601');
    return this.core.transaction(db => {
      const row = db.prepare(`SELECT w.lifecycle_status AS workspaceStatus, w.generation AS workspaceGeneration,
        l.status AS leaseStatus, l.mode, l.generation, l.version, l.owner_kind AS ownerKind, l.owner_id AS ownerId,
        l.expires_at AS expiresAt
        FROM runtime_workspaces w JOIN runtime_workspace_leases l
          ON l.project_id = w.project_id AND l.workspace_id = w.id
        WHERE w.project_id = ? AND w.id = ? AND l.id = ?`)
        .get(context.projectId, context.workspaceId, context.leaseId) as {
          workspaceStatus: WorkspaceStatus; workspaceGeneration: number; leaseStatus: WorkspaceLeaseStatus;
          mode: WorkspaceLeaseMode; generation: number; version: number; ownerKind: WorkspaceLeaseOwnerKind;
          ownerId: string; expiresAt: string;
        } | undefined;
      if (!row || row.leaseStatus !== 'active' || row.mode !== 'write' || row.workspaceStatus !== 'in_use' ||
          row.generation !== context.generation || row.workspaceGeneration !== context.generation ||
          row.version !== context.leaseVersion || row.ownerKind !== context.ownerKind || row.ownerId !== context.ownerId ||
          Date.parse(row.expiresAt) <= Date.parse(now)) {
        throw new WorkspaceLifecycleError('UNSAFE', 'Write is rejected by Workspace lease fencing');
      }
      return work(db);
    });
  }

  markExpiredLeaseForRecovery(input: { projectId: string; workspaceId: string; leaseId: string; now?: string }): WorkspaceRecord {
    const now = input.now ?? new Date().toISOString();
    if (!utc(now)) throw new WorkspaceLifecycleError('INVALID_INPUT', 'Recovery time must be UTC ISO-8601');
    return this.core.transaction(db => {
      const workspace = db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(input.projectId, input.workspaceId) as WorkspaceRecord | undefined;
      const lease = db.prepare(`${leaseSelect} WHERE project_id = ? AND workspace_id = ? AND id = ?`).get(input.projectId, input.workspaceId, input.leaseId) as WorkspaceLeaseRecord | undefined;
      if (!workspace || !lease) throw new WorkspaceLifecycleError('NOT_FOUND', 'Workspace lease not found');
      if (lease.status === 'recovery_required' && workspace.status === 'recovery_required') return workspace;
      if (lease.status !== 'active' || Date.parse(lease.expiresAt) > Date.parse(now)) {
        throw new WorkspaceLifecycleError('CONFLICT', 'Only an expired active lease can enter recovery');
      }
      if (!['in_use', 'degraded', 'recovery_required'].includes(workspace.status)) {
        throw new WorkspaceLifecycleError('UNSAFE', `Expired lease cannot change Workspace from ${workspace.status}`);
      }
      const nextVersion = workspace.version + 1;
      db.prepare(`UPDATE runtime_workspace_leases SET status = 'recovery_required', version = version + 1, heartbeat_at = ?
        WHERE project_id = ? AND workspace_id = ? AND id = ? AND status = 'active' AND version = ?`)
        .run(now, input.projectId, input.workspaceId, input.leaseId, lease.version);
      db.prepare(`UPDATE runtime_workspaces SET lifecycle_status = 'recovery_required', aggregate_version = aggregate_version + 1, updated_at = ?
        WHERE project_id = ? AND id = ? AND aggregate_version = ?`)
        .run(now, input.projectId, input.workspaceId, workspace.version);
      event(db, { projectId: input.projectId, workspaceId: input.workspaceId, version: nextVersion,
        generation: workspace.generation, type: 'WorkspaceRecoveryRequired', payload: { leaseId: input.leaseId, reason: 'lease_expired' }, at: now });
      return db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(input.projectId, input.workspaceId) as WorkspaceRecord;
    });
  }

  async completeRelease(projectId: string, workspaceId: string, expectedVersion: number): Promise<WorkspaceRecord> {
    if (!this.releaseInspector) throw new WorkspaceLifecycleError('UNSAFE', 'Trusted Workspace release inspector is not configured');
    const observed = this.get(projectId, workspaceId);
    if (!observed) throw new WorkspaceLifecycleError('NOT_FOUND', 'Workspace not found in Project');
    if (observed.version !== expectedVersion || observed.status !== 'releasing') throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace is not at the expected releasing version');
    const assessment = await this.releaseInspector.inspect({ workspace: observed });
    if (!assessment.safeToRelease || assessment.workspaceId !== workspaceId || assessment.projectId !== projectId ||
        assessment.generation !== observed.generation || assessment.aggregateVersion !== observed.version ||
        assessment.activeProcessCount !== 0 || assessment.activeRunCount !== 0 ||
        !['clean', 'changes_preserved'].includes(assessment.gitState) || !assessment.evidenceRef || !utc(assessment.verifiedAt)) {
      throw new WorkspaceLifecycleError('UNSAFE', 'Workspace release safety inspection is incomplete or failed');
    }
    const now = new Date().toISOString();
    return this.core.transaction(db => {
      const current = db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(projectId, workspaceId) as WorkspaceRecord | undefined;
      if (!current || current.version !== expectedVersion || current.generation !== assessment.generation || current.status !== 'releasing') {
        throw new WorkspaceLifecycleError('STALE_VERSION', 'Workspace changed after release safety inspection');
      }
      const lease = db.prepare(`SELECT 1 FROM runtime_workspace_leases WHERE project_id = ? AND workspace_id = ? AND status <> 'released' LIMIT 1`)
        .get(projectId, workspaceId);
      const running = db.prepare(`SELECT 1 FROM runtime_workspace_run_links l JOIN execution_runs r
        ON r.project_id = l.project_id AND r.id = l.run_id WHERE l.project_id = ? AND l.workspace_id = ?
        AND r.status NOT IN ('succeeded', 'failed', 'cancelled') LIMIT 1`).get(projectId, workspaceId);
      if (lease || running) throw new WorkspaceLifecycleError('UNSAFE', 'Workspace gained an unresolved lease or Run after inspection');
      db.prepare(`UPDATE runtime_workspaces SET lifecycle_status = 'released', aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE project_id = ? AND id = ? AND aggregate_version = ? AND lifecycle_status = 'releasing'`)
        .run(now, projectId, workspaceId, expectedVersion);
      event(db, { projectId, workspaceId, version: expectedVersion + 1, generation: current.generation,
        type: 'WorkspaceReleased', payload: { evidenceRef: assessment.evidenceRef, verifiedAt: assessment.verifiedAt, gitState: assessment.gitState }, at: now });
      return db.prepare(`${workspaceSelect} WHERE project_id = ? AND id = ?`).get(projectId, workspaceId) as WorkspaceRecord;
    });
  }
}
