import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { CoreDatabase } from './core-database.js';
import { appendDomainEvent, type DomainEventContext } from './domain-events.js';

export type RunStatus = 'created' | 'prepared' | 'dispatch_requested' | 'dispatched' | 'running' | 'awaiting_input' |
  'cancel_requested' | 'succeeded' | 'failed' | 'cancelled' | 'unknown' | 'reconciliation_required';
export type VersionedJson = Record<string, unknown> & { schema_version: 1 };
export interface ExecutionPlanInput {
  taskId: string; taskVersionId: string; sourceBaseSha?: string | null;
  providerRef?: string | null; profileRef?: string | null; runtimeRef?: string | null; workspaceRef?: string | null;
  permissions: VersionedJson; budget: VersionedJson; context: VersionedJson; idempotencyKey: string;
}
export interface ExecutionPlanRecord {
  id: string; projectId: string; taskId: string; taskVersionId: string; taskVersionNo: number;
  taskVersionHash: string; snapshot: ExecutionPlanSnapshot; contentHash: string; createdAt: string;
}
export interface ExecutionPlanSnapshot extends VersionedJson {
  task: { id: string; versionId: string; versionNo: number; contentHash: string; acceptanceCriteria: VersionedJson };
  source: { baseSha: string | null };
  execution: { providerRef: string | null; profileRef: string | null; runtimeRef: string | null; workspaceRef: string | null; providerCapability: 'unknown' };
  permissions: VersionedJson; budget: VersionedJson; context: VersionedJson;
}
export interface RunRecord {
  id: string; projectId: string; taskId: string; planId: string; status: RunStatus; aggregateVersion: number;
  createdAt: string; updatedAt: string;
  transitions: Array<{ aggregateVersion: number; fromStatus: RunStatus; toStatus: RunStatus; actorId: string;
    payload: VersionedJson; createdAt: string }>;
}

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${stable(object[key])}`).join(',')}}`;
}
function digest(value: unknown): string { return createHash('sha256').update(stable(value)).digest('hex'); }
function text(value: unknown, field: string, max: number): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`${field} is invalid`);
}
function nullableRef(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  text(value, field, 500);
  return value.trim();
}
function normalizeIdempotencyKey(value: unknown): string {
  if (typeof value !== 'string' || value.length > 202) throw new Error('Idempotency key is invalid');
  const normalized = value.trim();
  text(normalized, 'Idempotency key', 200);
  return normalized;
}
function jsonObject(value: unknown, field: string): VersionedJson {
  if (!value || typeof value !== 'object' || Array.isArray(value) || (value as Record<string, unknown>).schema_version !== 1) {
    throw new Error(`${field} is invalid`);
  }
  const normalized = JSON.parse(stable(value)) as VersionedJson;
  if (Buffer.byteLength(stable(normalized), 'utf8') > 32_000) throw new Error(`${field} is too large`);
  return normalized;
}
function baseSha(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(value)) throw new Error('Base SHA is invalid');
  return value.toLowerCase();
}
function normalizePlan(input: ExecutionPlanInput) {
  text(input.taskId, 'Task ID', 160); text(input.taskVersionId, 'Task Version ID', 160);
  return { taskId: input.taskId.trim(), taskVersionId: input.taskVersionId.trim(), sourceBaseSha: baseSha(input.sourceBaseSha),
    providerRef: nullableRef(input.providerRef, 'Provider reference'), profileRef: nullableRef(input.profileRef, 'Profile reference'),
    runtimeRef: nullableRef(input.runtimeRef, 'Runtime reference'), workspaceRef: nullableRef(input.workspaceRef, 'Workspace reference'),
    permissions: jsonObject(input.permissions, 'Permissions'), budget: jsonObject(input.budget, 'Budget'), context: jsonObject(input.context, 'Context'),
    idempotencyKey: normalizeIdempotencyKey(input.idempotencyKey) };
}
const planSelect = `p.id, p.project_id AS projectId, p.task_id AS taskId, p.task_version_id AS taskVersionId,
  p.snapshot_json AS snapshotJson, p.content_hash AS contentHash, p.created_at AS createdAt,
  v.version_no AS taskVersionNo, v.content_hash AS taskVersionHash`;
const runSelect = `id, project_id AS projectId, task_id AS taskId, plan_id AS planId, status,
  aggregate_version AS aggregateVersion, created_at AS createdAt, updated_at AS updatedAt`;

export class ExecutionRunRepository {
  constructor(private readonly core: CoreDatabase) {}

  createPlan(projectId: string, input: ExecutionPlanInput, eventContext: DomainEventContext): ExecutionPlanRecord {
    const normalized = normalizePlan(input);
    return this.core.transaction(db => {
      const requestHash = digest({ taskId: normalized.taskId, taskVersionId: normalized.taskVersionId,
        sourceBaseSha: normalized.sourceBaseSha, providerRef: normalized.providerRef, profileRef: normalized.profileRef,
        runtimeRef: normalized.runtimeRef, workspaceRef: normalized.workspaceRef, permissions: normalized.permissions,
        budget: normalized.budget, context: normalized.context });
      const replay = this.planReplay(db, projectId, normalized.idempotencyKey, requestHash);
      if (replay) return replay;
      const taskVersion = db.prepare(`SELECT version_no AS versionNo, content_hash AS contentHash, acceptance_criteria_json AS acceptanceJson
        FROM execution_task_versions WHERE project_id=? AND task_id=? AND id=?`).get(projectId, normalized.taskId, normalized.taskVersionId) as
        { versionNo: number; contentHash: string; acceptanceJson: string } | undefined;
      if (!taskVersion) throw new Error('Task Version not found');
      const snapshot = { schema_version: 1 as const,
        task: { id: normalized.taskId, versionId: normalized.taskVersionId, versionNo: Number(taskVersion.versionNo), contentHash: taskVersion.contentHash,
          acceptanceCriteria: JSON.parse(taskVersion.acceptanceJson) as VersionedJson },
        source: { baseSha: normalized.sourceBaseSha },
        execution: { providerRef: normalized.providerRef, profileRef: normalized.profileRef, runtimeRef: normalized.runtimeRef,
          workspaceRef: normalized.workspaceRef, providerCapability: 'unknown' as const },
        permissions: normalized.permissions, budget: normalized.budget, context: normalized.context };
      const contentHash = digest(snapshot); const id = randomUUID(); const now = new Date().toISOString();
      db.prepare(`INSERT INTO execution_plans(id, project_id, task_id, task_version_id, snapshot_json, content_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, projectId, normalized.taskId, normalized.taskVersionId, stable(snapshot), contentHash, now);
      appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'ExecutionPlan', aggregateId: id, aggregateVersion: 1,
        eventType: 'ExecutionPlanCreated', payload: { schema_version: 1, taskId: normalized.taskId,
          taskVersionId: normalized.taskVersionId, contentHash } });
      const result = this.getPlanInTransaction(db, projectId, id)!;
      db.prepare(`INSERT INTO execution_plan_commands(project_id, idempotency_key, plan_id, request_hash, result_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`).run(projectId, normalized.idempotencyKey, id, requestHash, stable({ schema_version: 1, result }), now);
      return result;
    });
  }

  getPlan(projectId: string, id: string): ExecutionPlanRecord | null { return this.core.read(db => this.getPlanInTransaction(db, projectId, id)); }
  listPlans(projectId: string, offset = 0, limit = 50): { plans: ExecutionPlanRecord[]; total: number; nextOffset: number | null } {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('ExecutionPlan pagination is invalid');
    return this.core.readSnapshot(db => {
      const total = Number((db.prepare('SELECT count(*) AS count FROM execution_plans WHERE project_id=?').get(projectId) as { count: number }).count);
      const rows = db.prepare(`SELECT ${planSelect} FROM execution_plans p JOIN execution_task_versions v
        ON v.project_id=p.project_id AND v.task_id=p.task_id AND v.id=p.task_version_id
        WHERE p.project_id=? ORDER BY p.created_at DESC, p.id LIMIT ? OFFSET ?`).all(projectId, limit, offset) as Array<Record<string, unknown>>;
      const plans = rows.map(row => this.mapPlan(row));
      return { plans, total, nextOffset: offset + plans.length < total ? offset + plans.length : null };
    });
  }

  createRun(projectId: string, planId: string, idempotencyKey: string, eventContext: DomainEventContext): RunRecord {
    text(planId, 'ExecutionPlan ID', 160); idempotencyKey = normalizeIdempotencyKey(idempotencyKey);
    const requestHash = digest({ planId }); const now = new Date().toISOString();
    return this.core.transaction(db => {
      const replay = this.runReplay(db, projectId, idempotencyKey, 'create', requestHash);
      if (replay) return replay;
      const plan = db.prepare('SELECT task_id AS taskId FROM execution_plans WHERE project_id=? AND id=?').get(projectId, planId) as { taskId: string } | undefined;
      if (!plan) throw new Error('ExecutionPlan not found');
      this.assertTaskDependenciesSatisfied(db, projectId, plan.taskId);
      const id = randomUUID();
      db.prepare(`INSERT INTO execution_runs(id, project_id, task_id, plan_id, status, aggregate_version, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'created', 1, ?, ?)`).run(id, projectId, plan.taskId, planId, now, now);
      appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'Run', aggregateId: id, aggregateVersion: 1,
        eventType: 'RunCreated', payload: { schema_version: 1, planId, taskId: plan.taskId, status: 'created' } });
      const result = this.getRunInTransaction(db, projectId, id)!;
      this.saveRunCommand(db, projectId, idempotencyKey, id, 'create', requestHash, result, now);
      return result;
    });
  }
  getRun(projectId: string, id: string): RunRecord | null { return this.core.read(db => this.getRunInTransaction(db, projectId, id)); }
  listRuns(projectId: string, offset = 0, limit = 50): { runs: RunRecord[]; total: number; nextOffset: number | null } {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Run pagination is invalid');
    return this.core.readSnapshot(db => {
      const total = Number((db.prepare('SELECT count(*) AS count FROM execution_runs WHERE project_id=?').get(projectId) as { count: number }).count);
      const rows = db.prepare(`SELECT ${runSelect} FROM execution_runs WHERE project_id=?
        ORDER BY updated_at DESC, id LIMIT ? OFFSET ?`).all(projectId, limit, offset) as Array<Record<string, unknown>>;
      const runs = rows.map(row => this.mapRun(db, row));
      return { runs, total, nextOffset: offset + runs.length < total ? offset + runs.length : null };
    });
  }

  prepareRun(projectId: string, id: string, expectedVersion: number, preparation: { baseSha: string; context: VersionedJson },
    idempotencyKey: string, eventContext: DomainEventContext): RunRecord {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Expected Run version is invalid');
    idempotencyKey = normalizeIdempotencyKey(idempotencyKey);
    const snapshot = { schema_version: 1 as const, baseSha: baseSha(preparation.baseSha), context: jsonObject(preparation.context, 'Resolved context') };
    if (!snapshot.baseSha) throw new Error('Base SHA is required for preparation');
    const requestHash = digest({ id, expectedVersion, snapshot }); const now = new Date().toISOString();
    return this.core.transaction(db => {
      const replay = this.runReplay(db, projectId, idempotencyKey, 'prepare', requestHash);
      if (replay) return replay;
      const current = db.prepare('SELECT status, aggregate_version AS aggregateVersion FROM execution_runs WHERE project_id=? AND id=?')
        .get(projectId, id) as { status: RunStatus; aggregateVersion: number } | undefined;
      if (!current) throw new Error('Run not found');
      if (Number(current.aggregateVersion) !== expectedVersion) throw new Error('Stale Run version');
      if (current.status !== 'created') throw new Error('Run cannot be prepared from current status');
      const runTask = db.prepare('SELECT task_id AS taskId FROM execution_runs WHERE project_id=? AND id=?').get(projectId, id) as { taskId: string };
      this.assertTaskDependenciesSatisfied(db, projectId, runTask.taskId);
      const updated = db.prepare(`UPDATE execution_runs SET status='prepared', aggregate_version=aggregate_version+1, updated_at=?
        WHERE project_id=? AND id=? AND aggregate_version=? AND status='created'`).run(now, projectId, id, expectedVersion);
      if (updated.changes !== 1) throw new Error('Stale Run version');
      db.prepare(`INSERT INTO execution_run_transitions(id, project_id, run_id, aggregate_version, from_status, to_status, actor_id, payload_json, created_at)
        VALUES (?, ?, ?, ?, 'created', 'prepared', ?, ?, ?)`).run(randomUUID(), projectId, id, expectedVersion + 1,
        eventContext.actor.id, stable(snapshot), now);
      appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'Run', aggregateId: id, aggregateVersion: expectedVersion + 1,
        eventType: 'RunPrepared', payload: { schema_version: 1, baseSha: snapshot.baseSha, contextHash: digest(snapshot.context), providerCapability: 'unknown' } });
      const result = this.getRunInTransaction(db, projectId, id)!;
      this.saveRunCommand(db, projectId, idempotencyKey, id, 'prepare', requestHash, result, now);
      return result;
    });
  }

  private assertTaskDependenciesSatisfied(db: Database.Database, projectId: string, taskId: string): void {
    const blocked = db.prepare(`SELECT 1 FROM execution_task_dependencies d JOIN execution_tasks p
      ON p.project_id=d.project_id AND p.id=d.prerequisite_task_id WHERE d.project_id=? AND d.dependent_task_id=?
      AND ((d.condition='approved' AND p.work_status NOT IN ('approved','ready','queued','in_progress','awaiting_decision','reviewing'))
        OR (d.condition='ready' AND p.work_status NOT IN ('ready','queued','in_progress','awaiting_decision','reviewing'))) LIMIT 1`)
      .get(projectId, taskId);
    if (blocked) throw new Error('Task has unsatisfied blocking dependencies');
  }

  cancelRun(projectId: string, id: string, expectedVersion: number, reason: string, idempotencyKey: string,
    eventContext: DomainEventContext): RunRecord {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Expected Run version is invalid');
    text(reason, 'Cancellation reason', 2000); idempotencyKey = normalizeIdempotencyKey(idempotencyKey);
    const requestHash = digest({ id, expectedVersion, reason: reason.trim() }); const now = new Date().toISOString();
    return this.core.transaction(db => {
      const replay = this.runReplay(db, projectId, idempotencyKey, 'cancel', requestHash);
      if (replay) return replay;
      const current = db.prepare('SELECT status, aggregate_version AS aggregateVersion FROM execution_runs WHERE project_id=? AND id=?')
        .get(projectId, id) as { status: RunStatus; aggregateVersion: number } | undefined;
      if (!current) throw new Error('Run not found');
      if (Number(current.aggregateVersion) !== expectedVersion) throw new Error('Stale Run version');
      if (current.status !== 'created' && current.status !== 'prepared') throw new Error('Run cannot be cancelled after dispatch');
      const updated = db.prepare(`UPDATE execution_runs SET status='cancelled', aggregate_version=aggregate_version+1, updated_at=?
        WHERE project_id=? AND id=? AND aggregate_version=? AND status=?`).run(now, projectId, id, expectedVersion, current.status);
      if (updated.changes !== 1) throw new Error('Stale Run version');
      db.prepare(`INSERT INTO execution_run_transitions(id, project_id, run_id, aggregate_version, from_status, to_status, actor_id, payload_json, created_at)
        VALUES (?, ?, ?, ?, ?, 'cancelled', ?, ?, ?)`).run(randomUUID(), projectId, id, expectedVersion + 1, current.status,
        eventContext.actor.id, stable({ schema_version: 1, reason: reason.trim() }), now);
      appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'Run', aggregateId: id, aggregateVersion: expectedVersion + 1,
        eventType: 'RunCancelledBeforeDispatch', payload: { schema_version: 1, reason: reason.trim() } });
      const result = this.getRunInTransaction(db, projectId, id)!;
      this.saveRunCommand(db, projectId, idempotencyKey, id, 'cancel', requestHash, result, now);
      return result;
    });
  }

  private planReplay(db: Database.Database, projectId: string, key: string, requestHash: string): ExecutionPlanRecord | null {
    const row = db.prepare('SELECT plan_id AS planId, request_hash AS requestHash, result_json AS resultJson FROM execution_plan_commands WHERE project_id=? AND idempotency_key=?')
      .get(projectId, key) as { planId: string; requestHash: string; resultJson: string } | undefined;
    if (!row) return null;
    if (row.requestHash !== requestHash) throw new Error('Idempotency key conflicts with another plan request');
    const stored = JSON.parse(row.resultJson) as { schema_version: number; result: ExecutionPlanRecord };
    if (stored.schema_version !== 1 || stored.result?.id !== row.planId) throw new Error('Stored ExecutionPlan command result is invalid');
    return stored.result;
  }
  private runReplay(db: Database.Database, projectId: string, key: string, operation: string, requestHash: string): RunRecord | null {
    const row = db.prepare(`SELECT run_id AS runId, operation, request_hash AS requestHash, result_json AS resultJson
      FROM execution_run_commands WHERE project_id=? AND idempotency_key=?`).get(projectId, key) as
      { runId: string; operation: string; requestHash: string; resultJson: string } | undefined;
    if (!row) return null;
    if (row.operation !== operation || row.requestHash !== requestHash) throw new Error('Idempotency key conflicts with another Run request');
    const stored = JSON.parse(row.resultJson) as { schema_version: number; result: RunRecord };
    if (stored.schema_version !== 1 || stored.result?.id !== row.runId) throw new Error('Stored Run command result is invalid');
    return stored.result;
  }
  private saveRunCommand(db: Database.Database, projectId: string, key: string, id: string, operation: string,
    requestHash: string, result: RunRecord, now: string): void {
    db.prepare(`INSERT INTO execution_run_commands(project_id, idempotency_key, run_id, operation, request_hash, result_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(projectId, key, id, operation, requestHash, stable({ schema_version: 1, result }), now);
  }
  private getPlanInTransaction(db: Database.Database, projectId: string, id: string): ExecutionPlanRecord | null {
    const row = db.prepare(`SELECT ${planSelect} FROM execution_plans p JOIN execution_task_versions v
      ON v.project_id=p.project_id AND v.task_id=p.task_id AND v.id=p.task_version_id WHERE p.project_id=? AND p.id=?`).get(projectId, id) as Record<string, unknown> | undefined;
    return row ? this.mapPlan(row) : null;
  }
  private getRunInTransaction(db: Database.Database, projectId: string, id: string): RunRecord | null {
    const row = db.prepare(`SELECT ${runSelect} FROM execution_runs WHERE project_id=? AND id=?`).get(projectId, id) as Record<string, unknown> | undefined;
    return row ? this.mapRun(db, row) : null;
  }
  private mapPlan(row: Record<string, unknown>): ExecutionPlanRecord {
    return { id: String(row.id), projectId: String(row.projectId), taskId: String(row.taskId), taskVersionId: String(row.taskVersionId),
      taskVersionNo: Number(row.taskVersionNo), taskVersionHash: String(row.taskVersionHash), snapshot: JSON.parse(String(row.snapshotJson)) as ExecutionPlanSnapshot,
      contentHash: String(row.contentHash), createdAt: String(row.createdAt) };
  }
  private mapRun(db: Database.Database, row: Record<string, unknown>): RunRecord {
    const transitions = db.prepare(`SELECT aggregate_version AS aggregateVersion, from_status AS fromStatus, to_status AS toStatus,
      actor_id AS actorId, payload_json AS payloadJson, created_at AS createdAt FROM execution_run_transitions
      WHERE project_id=? AND run_id=? ORDER BY aggregate_version`).all(row.projectId, row.id) as Array<Record<string, unknown>>;
    return { id: String(row.id), projectId: String(row.projectId), taskId: String(row.taskId), planId: String(row.planId),
      status: row.status as RunStatus, aggregateVersion: Number(row.aggregateVersion), createdAt: String(row.createdAt), updatedAt: String(row.updatedAt),
      transitions: transitions.map(item => ({ aggregateVersion: Number(item.aggregateVersion), fromStatus: item.fromStatus as RunStatus,
        toStatus: item.toStatus as RunStatus, actorId: String(item.actorId), payload: JSON.parse(String(item.payloadJson)) as VersionedJson,
        createdAt: String(item.createdAt) })) };
  }
}
