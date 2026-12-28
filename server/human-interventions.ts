import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { CoreDatabase } from './core-database.js';
import { appendDomainEvent, type DomainEventContext } from './domain-events.js';

export type InterventionStatus = 'open' | 'resolved' | 'dismissed';
export type InterventionCategory = 'decision' | 'input' | 'authorization' | 'review' | 'risk' | 'other';
export type InterventionPriority = 'low' | 'normal' | 'high' | 'urgent';
export interface InterventionEvidenceReference { evidenceId: string; versionNo: number; relation: string }
export interface InterventionInput {
  taskId?: string | null; category: InterventionCategory; priority: InterventionPriority;
  title: string; description: string; requestedDecision: string; evidence?: InterventionEvidenceReference[];
  idempotencyKey: string;
}
export interface InterventionRecord {
  id: string; projectId: string; taskId: string | null; status: InterventionStatus; aggregateVersion: number;
  currentVersionId: string; versionNo: number; category: InterventionCategory; priority: InterventionPriority;
  title: string; description: string; requestedDecision: string; evidence: InterventionEvidenceReference[];
  contentHash: string; createdAt: string; updatedAt: string;
  decisions: Array<{ aggregateVersion: number; outcome: 'resolved' | 'dismissed'; rationale: string; actorId: string; decidedAt: string }>;
}
export interface InterventionDecision { status: 'resolved' | 'dismissed'; rationale: string; idempotencyKey: string; expectedVersion: number }

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${stable(object[key])}`).join(',')}}`;
}
function digest(value: unknown): string { return createHash('sha256').update(stable(value)).digest('hex'); }
function requiredText(value: unknown, label: string, max: number): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`${label} is invalid`);
}
function normalize(input: InterventionInput): InterventionInput {
  if (!['decision', 'input', 'authorization', 'review', 'risk', 'other'].includes(input.category)) throw new Error('Intervention category is invalid');
  if (!['low', 'normal', 'high', 'urgent'].includes(input.priority)) throw new Error('Intervention priority is invalid');
  requiredText(input.title, 'Intervention title', 200); requiredText(input.description, 'Intervention description', 10000);
  requiredText(input.requestedDecision, 'Requested decision', 4000); requiredText(input.idempotencyKey, 'Idempotency key', 200);
  if (input.evidence !== undefined && !Array.isArray(input.evidence)) throw new Error('Evidence references are invalid');
  const evidence = (input.evidence ?? []).map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Evidence reference is invalid');
    requiredText(item.evidenceId, 'Evidence ID', 160); requiredText(item.relation, 'Evidence relation', 100);
    if (!Number.isSafeInteger(item.versionNo) || item.versionNo < 1) throw new Error('Evidence version is invalid');
    return { evidenceId: item.evidenceId, versionNo: item.versionNo, relation: item.relation.trim() };
  }).sort((a, b) => a.evidenceId.localeCompare(b.evidenceId) || a.versionNo - b.versionNo || a.relation.localeCompare(b.relation));
  if (new Set(evidence.map(item => `${item.evidenceId}\0${item.versionNo}\0${item.relation}`)).size !== evidence.length) throw new Error('Duplicate Evidence reference');
  if (input.taskId !== undefined && input.taskId !== null) requiredText(input.taskId, 'Task ID', 160);
  return { ...input, taskId: input.taskId ?? null, title: input.title.trim(), description: input.description.trim(),
    requestedDecision: input.requestedDecision.trim(), evidence };
}

const selectRecord = `i.id, i.project_id AS projectId, i.task_id AS taskId, i.status,
  i.aggregate_version AS aggregateVersion, i.current_version_id AS currentVersionId,
  i.created_at AS createdAt, i.updated_at AS updatedAt, v.version_no AS versionNo,
  v.category, v.priority, v.title, v.description, v.requested_decision AS requestedDecision,
  v.content_hash AS contentHash`;

export class HumanInterventionRepository {
  constructor(private readonly core: CoreDatabase) {}

  create(projectId: string, input: InterventionInput, eventContext: DomainEventContext): InterventionRecord {
    const normalized = normalize(input);
    const content = { taskId: normalized.taskId, category: normalized.category, priority: normalized.priority,
      title: normalized.title, description: normalized.description, requestedDecision: normalized.requestedDecision, evidence: normalized.evidence };
    const requestHash = digest(content); const id = randomUUID(); const versionId = randomUUID(); const now = new Date().toISOString();
    return this.core.transaction(db => {
      const replay = this.replay(db, projectId, normalized.idempotencyKey, 'create', requestHash);
      if (replay) return replay;
      if (normalized.taskId && !db.prepare('SELECT 1 FROM execution_tasks WHERE project_id=? AND id=?').get(projectId, normalized.taskId)) {
        throw new Error('Intervention Task not found');
      }
      for (const item of normalized.evidence ?? []) {
        if (!db.prepare('SELECT 1 FROM planning_evidence_versions WHERE project_id=? AND evidence_id=? AND version_no=?')
          .get(projectId, item.evidenceId, item.versionNo)) throw new Error('Intervention Evidence not found');
      }
      db.prepare(`INSERT INTO human_interventions(id, project_id, task_id, status, aggregate_version, current_version_id, created_at, updated_at)
        VALUES (?, ?, ?, 'open', 1, ?, ?, ?)`).run(id, projectId, normalized.taskId, versionId, now, now);
      db.prepare(`INSERT INTO human_intervention_versions(id, project_id, intervention_id, version_no, category, priority, title,
        description, requested_decision, content_hash, created_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`)
        .run(versionId, projectId, id, normalized.category, normalized.priority, normalized.title, normalized.description,
          normalized.requestedDecision, requestHash, now);
      const link = db.prepare(`INSERT INTO human_intervention_evidence_versions
        (project_id, intervention_id, intervention_version_id, evidence_id, evidence_version_no, relation) VALUES (?, ?, ?, ?, ?, ?)`);
      for (const item of normalized.evidence ?? []) link.run(projectId, id, versionId, item.evidenceId, item.versionNo, item.relation);
      appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'HumanIntervention', aggregateId: id,
        aggregateVersion: 1, eventType: 'HumanInterventionOpened', payload: { schema_version: 1, versionId, category: normalized.category, priority: normalized.priority } });
      const result = this.getInTransaction(db, projectId, id)!;
      this.saveCommand(db, projectId, normalized.idempotencyKey, id, 'create', requestHash, result, now);
      return result;
    });
  }

  get(projectId: string, id: string): InterventionRecord | null {
    return this.core.read(db => this.getInTransaction(db, projectId, id));
  }

  list(projectId: string, offset = 0, limit = 50): { interventions: InterventionRecord[]; total: number; nextOffset: number | null } {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid Intervention pagination');
    return this.core.readSnapshot(db => {
      const total = Number((db.prepare('SELECT count(*) AS count FROM human_interventions WHERE project_id=?').get(projectId) as { count: number }).count);
      const rows = db.prepare(`SELECT ${selectRecord} FROM human_interventions i JOIN human_intervention_versions v
        ON v.project_id=i.project_id AND v.intervention_id=i.id AND v.id=i.current_version_id
        WHERE i.project_id=? ORDER BY i.updated_at DESC, i.id LIMIT ? OFFSET ?`).all(projectId, limit, offset) as Array<Record<string, unknown>>;
      const interventions = rows.map(row => this.map(db, row));
      return { interventions, total, nextOffset: offset + interventions.length < total ? offset + interventions.length : null };
    });
  }

  decide(projectId: string, id: string, decision: InterventionDecision, actorId: string, eventContext: DomainEventContext): InterventionRecord {
    if (!['resolved', 'dismissed'].includes(decision.status)) throw new Error('Intervention decision is invalid');
    requiredText(decision.rationale, 'Intervention rationale', 4000); requiredText(decision.idempotencyKey, 'Idempotency key', 200);
    if (!Number.isSafeInteger(decision.expectedVersion) || decision.expectedVersion < 1) throw new Error('Expected Intervention version is invalid');
    requiredText(actorId, 'Intervention actor', 200);
    const requestHash = digest({ id, status: decision.status, rationale: decision.rationale.trim(), expectedVersion: decision.expectedVersion });
    const operation = decision.status === 'resolved' ? 'resolve' : 'dismiss';
    const now = new Date().toISOString();
    return this.core.transaction(db => {
      const replay = this.replay(db, projectId, decision.idempotencyKey, operation, requestHash);
      if (replay) return replay;
      const current = db.prepare('SELECT status, aggregate_version AS aggregateVersion FROM human_interventions WHERE project_id=? AND id=?')
        .get(projectId, id) as { status: InterventionStatus; aggregateVersion: number } | undefined;
      if (!current) throw new Error('Intervention not found');
      if (Number(current.aggregateVersion) !== decision.expectedVersion) throw new Error('Stale Intervention version');
      if (current.status !== 'open') throw new Error('Terminal Intervention cannot be decided again');
      const next = decision.expectedVersion + 1;
      const updated = db.prepare(`UPDATE human_interventions SET status=?, aggregate_version=?, updated_at=?
        WHERE project_id=? AND id=? AND aggregate_version=? AND status='open'`).run(decision.status, next, now, projectId, id, decision.expectedVersion).changes;
      if (updated !== 1) throw new Error('Stale Intervention version');
      db.prepare(`INSERT INTO human_intervention_decisions(id, project_id, intervention_id, aggregate_version, outcome, rationale, actor_id, decided_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), projectId, id, next, decision.status, decision.rationale.trim(), actorId, now);
      appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'HumanIntervention', aggregateId: id, aggregateVersion: next,
        eventType: decision.status === 'resolved' ? 'HumanInterventionResolved' : 'HumanInterventionDismissed',
        payload: { schema_version: 1, outcome: decision.status } });
      const result = this.getInTransaction(db, projectId, id)!;
      this.saveCommand(db, projectId, decision.idempotencyKey, id, operation, requestHash, result, now);
      return result;
    });
  }

  private replay(db: Database.Database, projectId: string, key: string, operation: string, requestHash: string): InterventionRecord | null {
    const row = db.prepare(`SELECT intervention_id AS interventionId, operation, request_hash AS requestHash, result_json AS resultJson
      FROM human_intervention_commands WHERE project_id=? AND idempotency_key=?`).get(projectId, key) as
      { interventionId: string; operation: string; requestHash: string; resultJson: string } | undefined;
    if (!row) return null;
    if (row.operation !== operation || row.requestHash !== requestHash) throw new Error('Idempotency key conflicts with another request');
    const stored = JSON.parse(row.resultJson) as { schema_version: number; result: InterventionRecord };
    if (stored.schema_version !== 1 || !stored.result || stored.result.id !== row.interventionId) throw new Error('Stored idempotency result is invalid');
    return stored.result;
  }

  private saveCommand(db: Database.Database, projectId: string, key: string, id: string, operation: string,
    requestHash: string, result: InterventionRecord, now: string): void {
    db.prepare(`INSERT INTO human_intervention_commands(project_id, idempotency_key, intervention_id, operation, request_hash, result_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(projectId, key, id, operation, requestHash, stable({ schema_version: 1, result }), now);
  }

  private getInTransaction(db: Database.Database, projectId: string, id: string): InterventionRecord | null {
    const row = db.prepare(`SELECT ${selectRecord} FROM human_interventions i JOIN human_intervention_versions v
      ON v.project_id=i.project_id AND v.intervention_id=i.id AND v.id=i.current_version_id
      WHERE i.project_id=? AND i.id=?`).get(projectId, id) as Record<string, unknown> | undefined;
    return row ? this.map(db, row) : null;
  }

  private map(db: Database.Database, row: Record<string, unknown>): InterventionRecord {
    const evidence = db.prepare(`SELECT evidence_id AS evidenceId, evidence_version_no AS versionNo, relation
      FROM human_intervention_evidence_versions WHERE project_id=? AND intervention_id=? AND intervention_version_id=?
      ORDER BY evidence_id, evidence_version_no, relation`).all(row.projectId, row.id, row.currentVersionId) as Array<Record<string, unknown>>;
    const decisions = db.prepare(`SELECT aggregate_version AS aggregateVersion, outcome, rationale,
      actor_id AS actorId, decided_at AS decidedAt FROM human_intervention_decisions
      WHERE project_id=? AND intervention_id=? ORDER BY aggregate_version`).all(row.projectId, row.id) as Array<Record<string, unknown>>;
    return { id: String(row.id), projectId: String(row.projectId), taskId: row.taskId === null ? null : String(row.taskId),
      status: row.status as InterventionStatus, aggregateVersion: Number(row.aggregateVersion), currentVersionId: String(row.currentVersionId),
      versionNo: Number(row.versionNo), category: row.category as InterventionCategory, priority: row.priority as InterventionPriority,
      title: String(row.title), description: String(row.description), requestedDecision: String(row.requestedDecision),
      evidence: evidence.map(item => ({ evidenceId: String(item.evidenceId), versionNo: Number(item.versionNo), relation: String(item.relation) })),
      contentHash: String(row.contentHash), createdAt: String(row.createdAt), updatedAt: String(row.updatedAt),
      decisions: decisions.map(decision => ({ aggregateVersion: Number(decision.aggregateVersion), outcome: decision.outcome as 'resolved' | 'dismissed',
        rationale: String(decision.rationale), actorId: String(decision.actorId), decidedAt: String(decision.decidedAt) })) };
  }
}
