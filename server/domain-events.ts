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
    const where = clauses.join(' AND ');
    const orderBy = aggregateHistory
      ? 'aggregate_version DESC, event_id DESC'
      : 'recorded_at DESC, event_id DESC';
    return this.core.read(db => {
      const total = Number((db.prepare(`SELECT count(*) AS count FROM integration_domain_events WHERE ${where}`).get(...params) as { count: number }).count);
      const rows = db.prepare(`SELECT ${selection} FROM integration_domain_events WHERE ${where}
        ORDER BY ${orderBy} LIMIT ? OFFSET ?`).all(...params, limit, offset) as Array<Record<string, unknown>>;
      return { events: rows.map(map), offset, limit, total, nextOffset: offset + rows.length < total ? offset + rows.length : null };
    });
  }
}
