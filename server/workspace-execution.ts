import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import type { CoreDatabase } from './core-database.js';
import type { GitWorktreeIdentity } from './git-worktree-identity.js';
import { WorkspaceLifecycleRepository, type WorkspaceFencingContext } from './workspace-lifecycle.js';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const TTL = 30_000;

/** The caller must hold the physical per-worktree lock throughout this session.
 * Expiry blocks acquisition until reconciliation. SQLite fencing alone cannot
 * revoke filesystem access from an already running process.
 */
export class WorkspaceExecutionLease {
  private constructor(private readonly db: CoreDatabase, private readonly repository: WorkspaceLifecycleRepository,
    private fence: WorkspaceFencingContext, private workspaceVersion: number, private expiry: number) {}

  static acquire(db: CoreDatabase, projectId: string, repositoryName: string, runId: string, identity: GitWorktreeIdentity) {
    const gitStat = statSync(identity.gitDirectory);
    const rootRef = 'codex:' + digest(identity.worktreePath);
    const physical = digest(JSON.stringify([identity.worktreePath, identity.gitDirectory, String(gitStat.dev), String(gitStat.ino)]));
    const repository = new WorkspaceLifecycleRepository(db);
    return db.transaction(sql => {
      const linked = sql.prepare(`SELECT r.id FROM core_repositories r JOIN core_project_repositories p ON p.repository_id=r.id
        WHERE p.project_id=? AND p.purpose='source' AND lower(r.canonical_url)=?`).get(projectId, repositoryName.toLowerCase()) as {id: string} | undefined;
      if (!linked) throw Error('Workspace repository is not linked to Project.');
      let workspace = sql.prepare('SELECT id FROM runtime_workspaces WHERE project_id=? AND root_ref=?').get(projectId, rootRef) as {id: string} | undefined;
      if (!workspace) workspace = repository.create({projectId, repositoryId: linked.id, rootRef});
      let current = repository.get(projectId, workspace.id)!;
      if (current.repositoryId !== linked.id) throw Error('Workspace repository binding changed.');
      const binding = sql.prepare('SELECT identity_hash AS hash FROM runtime_workspace_physical_bindings WHERE project_id=? AND workspace_id=?')
        .get(projectId, current.id) as {hash: string} | undefined;
      if (binding && binding.hash !== physical) throw Error('Workspace physical identity changed; manual reconciliation required.');
      if (!binding) {
        if (current.status !== 'requested') throw Error('Workspace has no trusted physical binding.');
        sql.prepare('INSERT INTO runtime_workspace_physical_bindings(project_id,workspace_id,identity_hash) VALUES(?,?,?)').run(projectId, current.id, physical);
      }
      if (current.status === 'requested') current = repository.transition(projectId, current.id, current.version, 'provisioning');
      if (current.status === 'provisioning') current = repository.transition(projectId, current.id, current.version, 'ready');
      const acquired = repository.acquireLease({projectId, workspaceId: current.id, ownerKind: 'run', ownerId: runId,
        mode: 'write', idempotencyKey: 'execution:' + runId, expectedWorkspaceVersion: current.version, ttlMs: TTL});
      if (acquired.lease.status !== 'active') throw Error('Run lease is no longer active.');
      repository.linkRun({projectId, workspaceId: current.id, runId, purpose: 'execution',
        leaseId: acquired.lease.id, generation: acquired.lease.generation});
      return new WorkspaceExecutionLease(db, repository, {projectId, workspaceId: current.id,
        leaseId: acquired.lease.id, ownerKind: 'run', ownerId: runId, generation: acquired.lease.generation,
        leaseVersion: acquired.lease.version}, acquired.workspace.version + 1, Date.parse(acquired.lease.expiresAt));
    });
  }

  bindAttempt(attemptId: string) {
    this.db.transaction(sql => {
      sql.prepare(`INSERT INTO runtime_workspace_attempt_links(project_id,workspace_id,lease_id,run_id,attempt_id,generation)
        VALUES(?,?,?,?,?,?)`).run(this.fence.projectId, this.fence.workspaceId, this.fence.leaseId, this.fence.ownerId, attemptId, this.fence.generation);
    });
  }

  renew() {
    const lease = this.repository.renewLease({...this.fence, expectedWorkspaceVersion: this.workspaceVersion, ttlMs: TTL});
    this.fence = {...this.fence, leaseVersion: lease.version};
    this.workspaceVersion++;
    this.expiry = Date.parse(lease.expiresAt);
  }

  release() {
    this.repository.releaseLease({...this.fence, expectedWorkspaceVersion: this.workspaceVersion});
    this.workspaceVersion++;
  }

  /** Only called after the local owner and recorded process group are confirmed
   * stopped. Keep this operation in the same transaction as Run reconciliation.
   */
  static recoverStopped(db: CoreDatabase, projectId: string, runId: string) {
    db.transaction(sql => {
      const row = sql.prepare(`SELECT l.id, l.workspace_id AS workspaceId, l.generation, l.status,
        l.owner_kind AS ownerKind, l.owner_id AS ownerId, w.generation AS currentGeneration,
        w.aggregate_version AS workspaceVersion, w.lifecycle_status AS workspaceStatus
        FROM runtime_workspace_run_links r JOIN runtime_workspace_leases l
          ON l.project_id=r.project_id AND l.id=r.lease_id
        JOIN runtime_workspaces w ON w.project_id=l.project_id AND w.id=l.workspace_id
        WHERE r.project_id=? AND r.run_id=? AND r.purpose='execution'`).get(projectId, runId) as
        {id: string; workspaceId: string; generation: number; status: string; ownerKind: string; ownerId: string;
         currentGeneration: number; workspaceVersion: number; workspaceStatus: string} | undefined;
      if (!row) return; // Legacy executions have no persistent lease.
      if (row.ownerKind !== 'run' || row.ownerId !== runId) throw Error('Stale Workspace recovery owner.');
      if (row.status === 'released') return;
      if (row.generation !== row.currentGeneration) throw Error('Stale Workspace recovery generation.');
      if (!['active','recovery_required'].includes(row.status) || !['in_use','recovery_required'].includes(row.workspaceStatus)) {
        throw Error('Workspace cannot be safely recovered.');
      }
      const now = new Date().toISOString();
      const changed = sql.prepare(`UPDATE runtime_workspace_leases SET status='released', version=version+1,
        released_at=?, heartbeat_at=? WHERE project_id=? AND id=? AND generation=? AND status IN ('active','recovery_required')`)
        .run(now, now, projectId, row.id, row.generation);
      const workspace = sql.prepare(`UPDATE runtime_workspaces SET lifecycle_status='ready', generation=generation+1,
        aggregate_version=aggregate_version+1, updated_at=? WHERE project_id=? AND id=? AND aggregate_version=? AND generation=?`)
        .run(now, projectId, row.workspaceId, row.workspaceVersion, row.generation);
      if (changed.changes !== 1 || workspace.changes !== 1) throw Error('Workspace recovery fence changed.');
      sql.prepare(`INSERT INTO runtime_workspace_events
        (id,project_id,workspace_id,aggregate_version,generation,event_type,payload_json,recorded_at)
        VALUES(?,?,?,?,?,'WorkspaceLeaseRecovered',?,?)`).run(
          globalThis.crypto.randomUUID(), projectId, row.workspaceId, row.workspaceVersion + 1, row.generation + 1,
          JSON.stringify({schema_version: 1, leaseId: row.id, runId}), now);
    });
  }

  get deadline() { return this.expiry; }
  get binding() { return {...this.fence}; }
}
