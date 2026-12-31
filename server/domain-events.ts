import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { CoreDatabase } from './core-database.js';

export interface DomainEventActor {
  type: 'principal';
  id: string;
}

export interface DomainEventContext {
  actor: DomainEventActor;
  correlationId: string;
  causationId?: string | null;
}

export interface DomainEventInput extends DomainEventContext {
  projectId: string;
  aggregateType: string;
  aggregateId: string;
  aggregateVersion: number;
  eventType: string;
  payload: Record<string, unknown> & { schema_version: 1 };
  occurredAt?: string;
}

export interface DomainEventRecord {
  eventId: string;
  projectId: string;
  aggregateType: string;
  aggregateId: string;
  aggregateVersion: number;
  eventType: string;
  actor: DomainEventActor;
  correlationId: string;
  causationId: string | null;
  source: 'aecc';
  schemaVersion: number;
  occurredAt: string;
  recordedAt: string;
  payload: Record<string, unknown> & { schema_version: 1 };
}

export interface DomainEventPage {
  events: DomainEventRecord[];
  offset: number;
  limit: number;
  total: number;
  nextOffset: number | null;
}

export class DomainEventPersistenceError extends Error {
  constructor() { super('Domain Event append failed'); this.name = 'DomainEventPersistenceError'; }
}

export interface DomainEventQuery {
  offset?: number;
  limit?: number;
  eventType?: string;
  aggregateType?: string;
  aggregateId?: string;
  taskId?: string;
  requirementId?: string;
  runId?: string;
}

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${stable(object[key])}`).join(',')}}`;
}

function validate(input: DomainEventInput): void {
  if (!input.projectId.trim() || !input.aggregateType.trim() || !input.aggregateId.trim() || !input.eventType.trim()) {
    throw new Error('Domain Event identifiers must be non-empty');
  }
  if (!Number.isSafeInteger(input.aggregateVersion) || input.aggregateVersion < 1) throw new Error('Invalid Domain Event aggregate version');
  if (!input.actor || input.actor.type !== 'principal' || typeof input.actor.id !== 'string' || !input.actor.id.trim()) {
    throw new Error('Invalid Domain Event actor');
  }
  if (!input.correlationId.trim()) throw new Error('Domain Event correlation ID is required');
  if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload) || input.payload.schema_version !== 1) {
    throw new Error('Domain Event payload must be a versioned object');
  }
  if (Buffer.byteLength(stable(input.payload), 'utf8') > 32_000) throw new Error('Domain Event payload exceeds the size limit');
  const occurredAt = input.occurredAt ?? new Date().toISOString();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(occurredAt) ||
      !Number.isFinite(Date.parse(occurredAt)) || new Date(occurredAt).toISOString() !== occurredAt) {
    throw new Error('Invalid Domain Event occurredAt');
  }
}

function map(row: Record<string, unknown>): DomainEventRecord {
  const actor = JSON.parse(String(row.actorJson)) as { type: 'principal'; id: string };
  return {
    eventId: String(row.eventId), projectId: String(row.projectId), aggregateType: String(row.aggregateType),
    aggregateId: String(row.aggregateId), aggregateVersion: Number(row.aggregateVersion), eventType: String(row.eventType),
    actor: { type: actor.type, id: actor.id }, correlationId: String(row.correlationId),
    causationId: row.causationId === null ? null : String(row.causationId), source: 'aecc',
    schemaVersion: Number(row.schemaVersion), occurredAt: String(row.occurredAt), recordedAt: String(row.recordedAt),
    payload: JSON.parse(String(row.payloadJson)) as Record<string, unknown> & { schema_version: 1 }
  };
}

export function appendDomainEvent(database: Database.Database, input: DomainEventInput): DomainEventRecord {
  validate(input);
  const eventId = randomUUID();
  const occurredAt = input.occurredAt ?? new Date().toISOString();
  const recordedAt = new Date().toISOString();
  const actorJson = stable({ schema_version: 1, ...input.actor });
  const payloadJson = stable(input.payload);
  try {
    database.prepare(`INSERT INTO integration_domain_events
      (event_id, project_id, aggregate_type, aggregate_id, aggregate_version, event_type, actor_json,
       correlation_id, causation_id, source, schema_version, occurred_at, recorded_at, payload_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'aecc', 1, ?, ?, ?)`)
      .run(eventId, input.projectId, input.aggregateType, input.aggregateId, input.aggregateVersion, input.eventType,
        actorJson, input.correlationId, input.causationId ?? null, occurredAt, recordedAt, payloadJson);
  } catch {
    throw new DomainEventPersistenceError();
  }
  return map({ eventId, projectId: input.projectId, aggregateType: input.aggregateType, aggregateId: input.aggregateId,
    aggregateVersion: input.aggregateVersion, eventType: input.eventType, actorJson, correlationId: input.correlationId,
    causationId: input.causationId ?? null, schemaVersion: 1, occurredAt, recordedAt, payloadJson });
}

const selection = `event_id AS eventId, project_id AS projectId, aggregate_type AS aggregateType,
  aggregate_id AS aggregateId, aggregate_version AS aggregateVersion, event_type AS eventType,
  actor_json AS actorJson, correlation_id AS correlationId, causation_id AS causationId,
  schema_version AS schemaVersion, occurred_at AS occurredAt, recorded_at AS recordedAt, payload_json AS payloadJson`;

export class DomainEventRepository {
  constructor(private readonly core: CoreDatabase) {}

  listProject(projectId: string, query: DomainEventQuery = {}): DomainEventPage {
    return this.list('project_id = ?', [projectId], query);
  }

  listAggregate(projectId: string, aggregateType: string, aggregateId: string, query: DomainEventQuery = {}): DomainEventPage {
    return this.list('project_id = ? AND aggregate_type = ? AND aggregate_id = ?', [projectId, aggregateType, aggregateId], query, true);
  }

  private list(baseWhere: string, baseParams: unknown[], query: DomainEventQuery, aggregateHistory = false): DomainEventPage {
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 50;
    const clauses = [baseWhere];
    const params = [...baseParams];
    for (const [field, value] of [['event_type', query.eventType], ['aggregate_type', query.aggregateType], ['aggregate_id', query.aggregateId]] as const) {
      if (value !== undefined) { clauses.push(`${field} = ?`); params.push(value); }
    }
    // Resolve activity scope through persisted, project-scoped relationships.
    // Task links include historical definition versions for timeline history.
    let prefix = '';
    if (query.taskId || query.requirementId || query.runId) {
      const projectId = baseParams[0];
      prefix = `WITH task_scope AS (
        SELECT t.id AS task_id, r.requirement_reference_id AS requirement_id FROM execution_tasks t
        LEFT JOIN execution_task_version_requirements r ON r.project_id=t.project_id AND r.task_id=t.id
        WHERE t.project_id=?
      ), run_scope AS (
        SELECT r.id AS run_id, r.plan_id, r.task_id, t.requirement_id FROM execution_runs r
        JOIN task_scope t ON t.task_id=r.task_id WHERE r.project_id=?
      ), evidence_scope AS (
        SELECT s.evidence_id, s.evidence_version_no, t.task_id, t.requirement_id, NULL AS run_id
        FROM planning_evidence_subjects s JOIN task_scope t ON t.task_id=s.subject_id
        WHERE s.project_id=? AND s.subject_type='task'
        UNION ALL
        SELECT s.evidence_id, s.evidence_version_no, NULL, s.subject_id, NULL
        FROM planning_evidence_subjects s WHERE s.project_id=? AND s.subject_type='requirement_reference'
        UNION ALL
        SELECT s.evidence_id,s.evidence_version_no,t.task_id,t.requirement_id,NULL
        FROM planning_evidence_subjects s JOIN planning_requirement_snapshots r ON r.id=s.subject_id
        JOIN task_scope t ON t.requirement_id=r.requirement_reference_id
        WHERE s.project_id=? AND s.subject_type='requirement_snapshot'
        UNION ALL
        SELECT s.evidence_id,s.evidence_version_no,r.task_id,r.requirement_id,r.run_id
        FROM planning_evidence_sources s JOIN execution_runs x ON x.project_id=s.project_id
          AND s.source_ref LIKE 'aecc:run:' || x.id || ':attempt:%'
        JOIN run_scope r ON r.run_id=x.id WHERE s.project_id=? AND s.source_kind='provider'
      ), evaluation_scope AS (
        SELECT l.evaluation_id, e.task_id,e.requirement_id,e.run_id FROM planning_acceptance_evidence_links l
        JOIN evidence_scope e ON e.evidence_id=l.evidence_id AND e.evidence_version_no=l.evidence_version_no
        WHERE l.project_id=?
      ), scope(kind,id,task_id,requirement_id,run_id) AS (
        SELECT 'Task',task_id,task_id,requirement_id,NULL FROM task_scope
        UNION ALL SELECT 'RequirementReference',requirement_id,NULL,requirement_id,NULL FROM task_scope WHERE requirement_id IS NOT NULL
        UNION ALL SELECT 'RequirementReference',id,NULL,id,NULL FROM planning_requirement_references WHERE project_id=?
        UNION ALL SELECT 'RequirementSnapshot',r.id,t.task_id,t.requirement_id,NULL FROM planning_requirement_snapshots r
          JOIN task_scope t ON t.requirement_id=r.requirement_reference_id
        UNION ALL SELECT 'GoalRequirementLink',l.id,t.task_id,t.requirement_id,NULL FROM planning_goal_requirements l
          JOIN task_scope t ON t.requirement_id=l.requirement_reference_id WHERE l.project_id=?
        UNION ALL SELECT 'Run',run_id,task_id,requirement_id,run_id FROM run_scope
        UNION ALL SELECT 'ExecutionPlan',plan_id,task_id,requirement_id,run_id FROM run_scope
        UNION ALL SELECT 'ExecutionPlan',p.id,p.task_id,t.requirement_id,NULL FROM execution_plans p
          JOIN task_scope t ON t.task_id=p.task_id WHERE p.project_id=?
        UNION ALL SELECT 'Evidence',evidence_id,task_id,requirement_id,run_id FROM evidence_scope
        UNION ALL SELECT 'ArtifactReference',a.artifact_id,e.task_id,e.requirement_id,e.run_id
          FROM planning_evidence_artifacts a JOIN evidence_scope e ON e.evidence_id=a.evidence_id
            AND e.evidence_version_no=a.evidence_version_no WHERE a.project_id=?
        UNION ALL SELECT 'ArtifactObservation',o.id,e.task_id,e.requirement_id,e.run_id
          FROM planning_artifact_observations o JOIN planning_evidence_artifacts a ON a.artifact_id=o.artifact_id
            AND a.project_id=o.project_id JOIN evidence_scope e ON e.evidence_id=a.evidence_id
            AND e.evidence_version_no=a.evidence_version_no WHERE o.project_id=?
        UNION ALL SELECT 'HumanIntervention',i.id,i.task_id,t.requirement_id,NULL FROM human_interventions i
          LEFT JOIN task_scope t ON t.task_id=i.task_id WHERE i.project_id=?
        UNION ALL SELECT 'AcceptanceEvaluation',evaluation_id,task_id,requirement_id,run_id FROM evaluation_scope
        UNION ALL SELECT 'AcceptanceCriteriaSnapshot',v.criteria_snapshot_id,e.task_id,e.requirement_id,e.run_id
          FROM planning_acceptance_evaluations v JOIN evaluation_scope e ON e.evaluation_id=v.id WHERE v.project_id=?
        UNION ALL SELECT 'AcceptanceDecision',evaluation_id,task_id,requirement_id,run_id FROM evaluation_scope
        UNION ALL SELECT 'AcceptanceApplicabilityRevocation',d.event_id,e.task_id,e.requirement_id,e.run_id
          FROM integration_domain_events d JOIN evaluation_scope e ON e.evaluation_id=json_extract(d.payload_json,'$.evaluationId')
          WHERE d.project_id=? AND d.aggregate_type='AcceptanceApplicabilityRevocation'
      ) `;
      params.unshift(...Array(15).fill(projectId));
      const filters: string[] = [];
      for (const [column,value] of [['task_id',query.taskId],['requirement_id',query.requirementId],['run_id',query.runId]] as const) {
        if (value) { filters.push(`s.${column}=?`); params.push(value); }
      }
      clauses.push(`EXISTS (SELECT 1 FROM scope s WHERE s.kind=integration_domain_events.aggregate_type
        AND s.id=CASE WHEN s.kind='AcceptanceDecision' THEN json_extract(integration_domain_events.payload_json,'$.evaluationId')
          WHEN s.kind='AcceptanceApplicabilityRevocation' THEN integration_domain_events.event_id ELSE integration_domain_events.aggregate_id END
        AND ${filters.join(' AND ')})`);
    }
    const where = clauses.join(' AND ');
    const orderBy = aggregateHistory
      ? 'aggregate_version DESC, event_id DESC'
      : 'recorded_at DESC, event_id DESC';
    return this.core.read(db => {
      const total = Number((db.prepare(`${prefix}SELECT count(*) AS count FROM integration_domain_events WHERE ${where}`).get(...params) as { count: number }).count);
      const rows = db.prepare(`${prefix}SELECT ${selection} FROM integration_domain_events WHERE ${where}
        ORDER BY ${orderBy} LIMIT ? OFFSET ?`).all(...params, limit, offset) as Array<Record<string, unknown>>;
      return { events: rows.map(map), offset, limit, total, nextOffset: offset + rows.length < total ? offset + rows.length : null };
    });
  }
}
