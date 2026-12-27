import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { CoreDatabase } from './core-database.js';

export type JsonObject = Record<string, unknown> & { schema_version: 1 };
export type VisionStatus = 'candidate' | 'approved_main' | 'archived';
export type GoalKind = 'strategic' | 'stage' | 'capability' | 'milestone' | 'operational';
export type GoalMaturity = 'unexplored' | 'exploring' | 'refining' | 'defined';
export type GoalExecutionStatus = 'proposed' | 'active' | 'paused' | 'blocked' | 'achieved' | 'cancelled';
export type RequirementLifecycle = 'draft' | 'proposed' | 'baselined' | 'implementing' | 'superseded' | 'rejected' | 'cancelled';
export type RequirementVerification = 'unverified' | 'partially_verified' | 'verified' | 'disputed' | 'not_applicable';
export type GoalRequirementRelation = 'supports' | 'constrains' | 'informs';

export interface VisionRecord {
  id: string;
  projectId: string;
  currentVersionId: string;
  status: VisionStatus;
  aggregateVersion: number;
  versionNo: number;
  content: JsonObject;
  sourceRef: string | null;
  contentHash: string;
  createdAt: string;
}

export interface VisionVersionRecord {
  id: string;
  visionId: string;
  versionNo: number;
  content: JsonObject;
  sourceRef: string | null;
  contentHash: string;
  createdAt: string;
}

export interface GoalVersionInput {
  title: string;
  description: string;
  acceptance: JsonObject;
  assumptions: JsonObject;
  entryCriteria: JsonObject;
  exitCriteria: JsonObject;
  plannedWindow: JsonObject;
}

export interface GoalRecord extends GoalVersionInput {
  id: string;
  projectId: string;
  visionId: string | null;
  parentGoalId: string | null;
  kind: GoalKind;
  maturity: GoalMaturity;
  executionStatus: GoalExecutionStatus;
  currentVersionId: string;
  aggregateVersion: number;
  versionNo: number;
  contentHash: string;
  createdAt: string;
}

export interface GoalVersionRecord extends GoalVersionInput {
  id: string;
  goalId: string;
  versionNo: number;
  contentHash: string;
  createdAt: string;
}

export interface RequirementSnapshotInput {
  sourceVersion: string | null;
  lifecycle: RequirementLifecycle;
  verification: RequirementVerification;
  acceptance: JsonObject;
  snapshot: JsonObject;
  observedAt?: string;
}

export interface RequirementSnapshotRecord extends RequirementSnapshotInput {
  id: string;
  requirementReferenceId: string;
  payloadHash: string;
  observedAt: string;
}

const visionStatuses = new Set<VisionStatus>(['candidate', 'approved_main', 'archived']);
const goalKinds = new Set<GoalKind>(['strategic', 'stage', 'capability', 'milestone', 'operational']);
const maturities = new Set<GoalMaturity>(['unexplored', 'exploring', 'refining', 'defined']);
const executionStatuses = new Set<GoalExecutionStatus>(['proposed', 'active', 'paused', 'blocked', 'achieved', 'cancelled']);
const requirementLifecycles = new Set<RequirementLifecycle>(['draft', 'proposed', 'baselined', 'implementing', 'superseded', 'rejected', 'cancelled']);
const requirementVerifications = new Set<RequirementVerification>(['unverified', 'partially_verified', 'verified', 'disputed', 'not_applicable']);
const relations = new Set<GoalRequirementRelation>(['supports', 'constrains', 'informs']);

function validateJsonObject(value: JsonObject, field: string): void {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.schema_version !== 1) {
    throw new Error(`${field} must be an object with schema_version 1`);
  }
  try {
    const serialized = JSON.stringify(value);
    if (!serialized) throw new Error('empty JSON serialization');
    JSON.parse(serialized);
  } catch {
    throw new Error(`${field} must be JSON serializable`);
  }
  const inspect = (item: unknown, visited: Set<object>): void => {
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return;
    if (typeof item === 'number' && Number.isFinite(item)) return;
    if (typeof item !== 'object' || visited.has(item)) throw new Error(`${field} contains a non-JSON value`);
    visited.add(item);
    for (const nested of Array.isArray(item) ? item : Object.values(item)) inspect(nested, visited);
    visited.delete(item);
  };
  inspect(value, new Set());
}

function validateText(value: string, field: string): void {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${field} is required`);
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(',')}}`;
}

function hash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

function normalizeGoalVersionInput(input: GoalVersionInput): GoalVersionInput {
  return {
    title: input.title.trim(),
    description: input.description,
    acceptance: input.acceptance,
    assumptions: input.assumptions,
    entryCriteria: input.entryCriteria,
    exitCriteria: input.exitCriteria,
    plannedWindow: input.plannedWindow
  };
}

function normalizeObservedAt(value: string | undefined): string {
  if (value === undefined) return new Date().toISOString();
  const match = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,9})?(Z|[+-](?:0\d|1\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match) throw new Error('Requirement observedAt must be an ISO 8601 timestamp with a timezone');
  const dateOnly = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).toISOString().slice(0, 10);
  if (dateOnly !== `${match[1]}-${match[2]}-${match[3]}`) throw new Error('Requirement observedAt is not a valid date');
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new Error('Requirement observedAt is not a valid time');
  return new Date(timestamp).toISOString();
}

function parseJson(value: string): JsonObject {
  return JSON.parse(value) as JsonObject;
}

function mapVision(row: Record<string, unknown>): VisionRecord {
  return {
    id: String(row.id), projectId: String(row.projectId), currentVersionId: String(row.currentVersionId),
    status: row.status as VisionStatus, aggregateVersion: Number(row.aggregateVersion), versionNo: Number(row.versionNo),
    content: parseJson(String(row.contentJson)), sourceRef: row.sourceRef === null ? null : String(row.sourceRef),
    contentHash: String(row.contentHash), createdAt: String(row.createdAt)
  };
}

function mapGoal(row: Record<string, unknown>): GoalRecord {
  return {
    id: String(row.id), projectId: String(row.projectId), visionId: row.visionId === null ? null : String(row.visionId),
    parentGoalId: row.parentGoalId === null ? null : String(row.parentGoalId), kind: row.goalKind as GoalKind,
    maturity: row.maturity as GoalMaturity, executionStatus: row.executionStatus as GoalExecutionStatus,
    currentVersionId: String(row.currentVersionId), aggregateVersion: Number(row.aggregateVersion),
    versionNo: Number(row.versionNo), title: String(row.title), description: String(row.description),
    acceptance: parseJson(String(row.acceptanceJson)), assumptions: parseJson(String(row.assumptionsJson)),
    entryCriteria: parseJson(String(row.entryCriteriaJson)), exitCriteria: parseJson(String(row.exitCriteriaJson)),
    plannedWindow: parseJson(String(row.plannedWindowJson)), contentHash: String(row.contentHash), createdAt: String(row.createdAt)
  };
}

function goalRow(database: Database.Database, id: string): Record<string, unknown> | undefined {
  return database.prepare(`SELECT g.id, g.project_id AS projectId, g.vision_id AS visionId,
    g.parent_goal_id AS parentGoalId, g.goal_kind AS goalKind, g.maturity, g.execution_status AS executionStatus,
    g.current_version_id AS currentVersionId, g.aggregate_version AS aggregateVersion,
    v.version_no AS versionNo, v.title, v.description, v.acceptance_json AS acceptanceJson,
    v.assumptions_json AS assumptionsJson, v.entry_criteria_json AS entryCriteriaJson,
    v.exit_criteria_json AS exitCriteriaJson, v.planned_window_json AS plannedWindowJson,
    v.content_hash AS contentHash, v.created_at AS createdAt
    FROM planning_goals g JOIN planning_goal_versions v ON v.id = g.current_version_id
    WHERE g.id = ?`).get(id) as Record<string, unknown> | undefined;
}

export class PlanningRepository {
  constructor(private readonly core: CoreDatabase) {}

  createVision(projectId: string, content: JsonObject, status: VisionStatus = 'candidate', sourceRef: string | null = null): VisionRecord {
    validateJsonObject(content, 'Vision content');
    if (!visionStatuses.has(status)) throw new Error('Invalid Vision status');
    const id = randomUUID();
    const versionId = randomUUID();
    const now = new Date().toISOString();
    const contentJson = canonicalJson(content);
    const contentHash = hash(content);
    this.core.transaction(db => {
      db.prepare(`INSERT INTO planning_visions
        (id, project_id, current_version_id, status, aggregate_version, created_at, updated_at)
        VALUES (?, ?, ?, ?, 1, ?, ?)`).run(id, projectId, versionId, status, now, now);
      db.prepare(`INSERT INTO planning_vision_versions
        (id, vision_id, version_no, content_json, source_ref, content_hash, created_at)
        VALUES (?, ?, 1, ?, ?, ?, ?)`).run(versionId, id, contentJson, sourceRef, contentHash, now);
    });
    return this.getVision(id)!;
  }

  getVision(id: string): VisionRecord | null {
    const row = this.core.read(db => db.prepare(`SELECT v.id, v.project_id AS projectId,
      v.current_version_id AS currentVersionId, v.status, v.aggregate_version AS aggregateVersion,
      version.version_no AS versionNo, version.content_json AS contentJson, version.source_ref AS sourceRef,
      version.content_hash AS contentHash, version.created_at AS createdAt
      FROM planning_visions v JOIN planning_vision_versions version ON version.id = v.current_version_id
      WHERE v.id = ?`).get(id)) as Record<string, unknown> | undefined;
    return row ? mapVision(row) : null;
  }

  listVisionVersions(id: string): VisionVersionRecord[] {
    const rows = this.core.read(db => db.prepare(`SELECT id, vision_id AS visionId, version_no AS versionNo,
      content_json AS contentJson, source_ref AS sourceRef, content_hash AS contentHash, created_at AS createdAt
      FROM planning_vision_versions WHERE vision_id = ? ORDER BY version_no`).all(id)) as Array<Record<string, unknown>>;
    return rows.map(row => ({
      id: String(row.id), visionId: String(row.visionId), versionNo: Number(row.versionNo),
      content: parseJson(String(row.contentJson)), sourceRef: row.sourceRef === null ? null : String(row.sourceRef),
      contentHash: String(row.contentHash), createdAt: String(row.createdAt)
    }));
  }

  listVisions(projectId: string): VisionRecord[] {
    const rows = this.core.read(db => db.prepare(`SELECT v.id, v.project_id AS projectId,
      v.current_version_id AS currentVersionId, v.status, v.aggregate_version AS aggregateVersion,
      version.version_no AS versionNo, version.content_json AS contentJson, version.source_ref AS sourceRef,
      version.content_hash AS contentHash, version.created_at AS createdAt
      FROM planning_visions v JOIN planning_vision_versions version ON version.id = v.current_version_id
      WHERE v.project_id = ? ORDER BY v.created_at, v.id`).all(projectId)) as Array<Record<string, unknown>>;
    return rows.map(mapVision);
  }

  reviseVision(id: string, expectedVersion: number, content: JsonObject, sourceRef: string | null = null): boolean {
    validateJsonObject(content, 'Vision content');
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Vision version');
    const versionId = randomUUID();
    const now = new Date().toISOString();
    const contentJson = canonicalJson(content);
    const contentHash = hash(content);
    return this.core.transaction(db => {
      const current = db.prepare('SELECT aggregate_version FROM planning_visions WHERE id = ?').get(id) as { aggregate_version: number } | undefined;
      if (!current || current.aggregate_version !== expectedVersion) return false;
      const versionNo = Number((db.prepare('SELECT coalesce(max(version_no), 0) + 1 AS next FROM planning_vision_versions WHERE vision_id = ?').get(id) as { next: number }).next);
      db.prepare(`INSERT INTO planning_vision_versions (id, vision_id, version_no, content_json, source_ref, content_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(versionId, id, versionNo, contentJson, sourceRef, contentHash, now);
      return db.prepare(`UPDATE planning_visions SET current_version_id = ?, aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE id = ? AND aggregate_version = ?`).run(versionId, now, id, expectedVersion).changes === 1;
    });
  }

  setVisionStatus(id: string, expectedVersion: number, status: VisionStatus): boolean {
    if (!visionStatuses.has(status)) throw new Error('Invalid Vision status');
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Vision version');
    if (status === 'approved_main') return this.approveMainVision(id, expectedVersion);
    return this.core.transaction(db => {
      const current = db.prepare('SELECT status, aggregate_version FROM planning_visions WHERE id = ?').get(id) as
        { status: VisionStatus; aggregate_version: number } | undefined;
      if (!current || current.aggregate_version !== expectedVersion) return false;
      if (current.status === 'approved_main') throw new Error('Use approveMainVision to replace the current main Vision');
      return db.prepare(`UPDATE planning_visions SET status = ?, aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE id = ? AND aggregate_version = ?`).run(status, new Date().toISOString(), id, expectedVersion).changes === 1;
    });
  }

  approveMainVision(id: string, expectedVersion: number): boolean {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Vision version');
    return this.core.transaction(db => {
      const target = db.prepare('SELECT project_id, status, aggregate_version FROM planning_visions WHERE id = ?').get(id) as
        { project_id: string; status: VisionStatus; aggregate_version: number } | undefined;
      if (!target || target.aggregate_version !== expectedVersion || target.status === 'archived') return false;
      if (target.status === 'approved_main') return true;
      const now = new Date().toISOString();
      db.prepare(`UPDATE planning_visions SET status = 'archived', aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE project_id = ? AND status = 'approved_main'`).run(now, target.project_id);
      return db.prepare(`UPDATE planning_visions SET status = 'approved_main', aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE id = ? AND aggregate_version = ? AND status = 'candidate'`)
        .run(now, id, expectedVersion).changes === 1;
    });
  }

  createGoal(input: {
    projectId: string; visionId?: string | null; parentGoalId?: string | null; kind: GoalKind;
    maturity?: GoalMaturity; executionStatus?: GoalExecutionStatus; version: GoalVersionInput;
  }): GoalRecord {
    const version = normalizeGoalVersionInput(input.version);
    this.validateGoalInput(input.kind, version);
    const id = randomUUID();
    const versionId = randomUUID();
    const now = new Date().toISOString();
    const contentHash = hash(version);
    this.core.transaction(db => {
      if (input.parentGoalId) {
        const parent = db.prepare('SELECT project_id FROM planning_goals WHERE id = ?').get(input.parentGoalId) as { project_id: string } | undefined;
        if (!parent || parent.project_id !== input.projectId) throw new Error('Parent Goal must belong to the same Project');
      }
      db.prepare(`INSERT INTO planning_goals
        (id, project_id, vision_id, parent_goal_id, goal_kind, maturity, execution_status,
         current_version_id, aggregate_version, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
        .run(id, input.projectId, input.visionId ?? null, input.parentGoalId ?? null, input.kind,
          input.maturity ?? 'unexplored', input.executionStatus ?? 'proposed', versionId, now, now);
      this.insertGoalVersion(db, id, versionId, 1, version, contentHash, now);
    });
    return this.getGoal(id)!;
  }

  getGoal(id: string): GoalRecord | null {
    const row = this.core.read(db => goalRow(db, id));
    return row ? mapGoal(row) : null;
  }

  listGoalVersions(id: string): GoalVersionRecord[] {
    const rows = this.core.read(db => db.prepare(`SELECT id, goal_id AS goalId, version_no AS versionNo, title, description,
      acceptance_json AS acceptanceJson, assumptions_json AS assumptionsJson, entry_criteria_json AS entryCriteriaJson,
      exit_criteria_json AS exitCriteriaJson, planned_window_json AS plannedWindowJson, content_hash AS contentHash, created_at AS createdAt
      FROM planning_goal_versions WHERE goal_id = ? ORDER BY version_no`).all(id)) as Array<Record<string, unknown>>;
    return rows.map(row => ({
      id: String(row.id), goalId: String(row.goalId), versionNo: Number(row.versionNo), title: String(row.title),
      description: String(row.description), acceptance: parseJson(String(row.acceptanceJson)),
      assumptions: parseJson(String(row.assumptionsJson)), entryCriteria: parseJson(String(row.entryCriteriaJson)),
      exitCriteria: parseJson(String(row.exitCriteriaJson)), plannedWindow: parseJson(String(row.plannedWindowJson)),
      contentHash: String(row.contentHash), createdAt: String(row.createdAt)
    }));
  }

  listGoals(projectId: string): GoalRecord[] {
    const ids = this.core.read(db => db.prepare('SELECT id FROM planning_goals WHERE project_id = ? ORDER BY created_at, id').all(projectId)) as Array<{ id: string }>;
    return ids.map(({ id }) => this.getGoal(id)!).filter(Boolean);
  }

  reviseGoal(id: string, expectedVersion: number, version: GoalVersionInput): boolean {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Goal version');
    const normalizedVersion = normalizeGoalVersionInput(version);
    const now = new Date().toISOString();
    const nextVersionId = randomUUID();
    const contentHash = hash(normalizedVersion);
    return this.core.transaction(db => {
      const current = goalRow(db, id);
      if (!current || current.aggregateVersion !== expectedVersion) return false;
      this.validateGoalInput(current.goalKind as GoalKind, normalizedVersion);
      const nextVersionNo = Number((db.prepare('SELECT coalesce(max(version_no), 0) + 1 AS next FROM planning_goal_versions WHERE goal_id = ?').get(id) as { next: number }).next);
      this.insertGoalVersion(db, id, nextVersionId, nextVersionNo, normalizedVersion, contentHash, now);
      return db.prepare(`UPDATE planning_goals SET current_version_id = ?, aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE id = ? AND aggregate_version = ?`).run(nextVersionId, now, id, expectedVersion).changes === 1;
    });
  }

  moveGoal(id: string, expectedVersion: number, parentGoalId: string | null): boolean {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Goal version');
    return this.core.transaction(db => {
      const goal = db.prepare('SELECT project_id, aggregate_version FROM planning_goals WHERE id = ?').get(id) as { project_id: string; aggregate_version: number } | undefined;
      if (!goal || goal.aggregate_version !== expectedVersion) return false;
      if (parentGoalId !== null) {
        const parent = db.prepare('SELECT project_id FROM planning_goals WHERE id = ?').get(parentGoalId) as { project_id: string } | undefined;
        if (!parent || parent.project_id !== goal.project_id) throw new Error('Parent Goal must belong to the same Project');
        const cycle = db.prepare(`WITH RECURSIVE ancestors(id, parent_goal_id) AS (
          SELECT id, parent_goal_id FROM planning_goals WHERE id = ?
          UNION
          SELECT p.id, p.parent_goal_id FROM planning_goals p JOIN ancestors a ON a.parent_goal_id = p.id
        ) SELECT 1 AS cycle FROM ancestors WHERE id = ? LIMIT 1`).get(parentGoalId, id);
        if (cycle) throw new Error('Goal parent change would create a cycle');
      }
      return db.prepare(`UPDATE planning_goals SET parent_goal_id = ?, aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE id = ? AND aggregate_version = ?`).run(parentGoalId, new Date().toISOString(), id, expectedVersion).changes === 1;
    });
  }

  observeRequirement(input: {
    projectId: string; sourceSystem: string; externalId: string; snapshot: RequirementSnapshotInput;
  }): RequirementSnapshotRecord {
    validateText(input.sourceSystem, 'Requirement source system');
    validateText(input.externalId, 'Requirement external ID');
    const snapshot: RequirementSnapshotInput = {
      ...input.snapshot,
      observedAt: normalizeObservedAt(input.snapshot.observedAt)
    };
    this.validateRequirementSnapshot(snapshot);
    const sourceSystem = input.sourceSystem.trim().toLowerCase();
    const externalId = input.externalId.trim();
    const payloadHash = hash({ sourceVersion: snapshot.sourceVersion, lifecycle: snapshot.lifecycle,
      verification: snapshot.verification, acceptance: snapshot.acceptance, snapshot: snapshot.snapshot });
    return this.core.transaction(db => {
      let reference = db.prepare(`SELECT id FROM planning_requirement_references
        WHERE project_id = ? AND source_system = ? AND external_id = ?`).get(input.projectId, sourceSystem, externalId) as { id: string } | undefined;
      if (!reference) {
        const id = randomUUID();
        db.prepare(`INSERT INTO planning_requirement_references (id, project_id, source_system, external_id, created_at)
          VALUES (?, ?, ?, ?, ?)`).run(id, input.projectId, sourceSystem, externalId, new Date().toISOString());
        reference = { id };
      }
      const existing = snapshot.sourceVersion === null
        ? db.prepare(`SELECT * FROM planning_requirement_snapshots WHERE requirement_reference_id = ? AND source_version IS NULL AND payload_hash = ? LIMIT 1`)
          .get(reference.id, payloadHash) as Record<string, unknown> | undefined
        : db.prepare(`SELECT * FROM planning_requirement_snapshots WHERE requirement_reference_id = ? AND source_version = ?`)
          .get(reference.id, snapshot.sourceVersion) as Record<string, unknown> | undefined;
      if (existing) {
        if (existing.payload_hash !== payloadHash) throw new Error('Requirement source version conflicts with an existing snapshot');
        return this.mapRequirementSnapshot(existing);
      }
      const id = randomUUID();
      const observedAt = snapshot.observedAt!;
      db.prepare(`INSERT INTO planning_requirement_snapshots
        (id, requirement_reference_id, source_version, lifecycle_observed, verification_status_observed,
         acceptance_snapshot_json, snapshot_json, payload_hash, observed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, reference.id, snapshot.sourceVersion, snapshot.lifecycle, snapshot.verification,
          canonicalJson(snapshot.acceptance), canonicalJson(snapshot.snapshot), payloadHash, observedAt);
      return { id, requirementReferenceId: reference.id, ...snapshot, payloadHash, observedAt };
    });
  }

  listRequirementSnapshots(projectId: string, sourceSystem: string, externalId: string): RequirementSnapshotRecord[] {
    const rows = this.core.read(db => db.prepare(`SELECT s.* FROM planning_requirement_snapshots s
      JOIN planning_requirement_references r ON r.id = s.requirement_reference_id
      WHERE r.project_id = ? AND r.source_system = ? AND r.external_id = ? ORDER BY s.observed_at, s.id`)
      .all(projectId, sourceSystem.trim().toLowerCase(), externalId.trim())) as Array<Record<string, unknown>>;
    return rows.map(row => this.mapRequirementSnapshot(row));
  }

  linkGoalRequirement(goalId: string, requirementReferenceId: string, relation: GoalRequirementRelation): void {
    if (!relations.has(relation)) throw new Error('Invalid Goal-Requirement relation type');
    this.core.transaction(db => {
      const goal = db.prepare('SELECT project_id FROM planning_goals WHERE id = ?').get(goalId) as { project_id: string } | undefined;
      const reference = db.prepare('SELECT project_id FROM planning_requirement_references WHERE id = ?').get(requirementReferenceId) as { project_id: string } | undefined;
      if (!goal || !reference || goal.project_id !== reference.project_id) throw new Error('Goal and Requirement Reference must belong to the same Project');
      db.prepare(`INSERT INTO planning_goal_requirements (id, project_id, goal_id, requirement_reference_id, relation_type, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`).run(randomUUID(), goal.project_id, goalId, requirementReferenceId, relation, new Date().toISOString());
    });
  }

  private validateGoalInput(kind: GoalKind, input: GoalVersionInput): void {
    if (!goalKinds.has(kind)) throw new Error('Invalid Goal kind');
    validateText(input.title, 'Goal title');
    if (typeof input.description !== 'string') throw new Error('Goal description must be text');
    validateJsonObject(input.acceptance, 'Goal acceptance criteria');
    validateJsonObject(input.assumptions, 'Goal assumptions');
    validateJsonObject(input.entryCriteria, 'Goal entry criteria');
    validateJsonObject(input.exitCriteria, 'Goal exit criteria');
    validateJsonObject(input.plannedWindow, 'Goal planned window');
    if (kind === 'stage' && typeof input.plannedWindow.scheduled !== 'boolean') {
      throw new Error('Stage Goal planned window must declare whether it is scheduled');
    }
    this.validateAcceptanceCriteria(input.acceptance, 'Goal acceptance criteria');
  }

  private validateRequirementSnapshot(snapshot: RequirementSnapshotInput): void {
    if (!requirementLifecycles.has(snapshot.lifecycle)) throw new Error('Invalid observed Requirement lifecycle');
    if (!requirementVerifications.has(snapshot.verification)) throw new Error('Invalid observed Requirement verification status');
    validateJsonObject(snapshot.acceptance, 'Requirement acceptance snapshot');
    validateJsonObject(snapshot.snapshot, 'Requirement snapshot');
    this.validateAcceptanceCriteria(snapshot.acceptance, 'Requirement acceptance snapshot');
    if (snapshot.sourceVersion !== null) validateText(snapshot.sourceVersion, 'Requirement source version');
    normalizeObservedAt(snapshot.observedAt);
  }

  private validateAcceptanceCriteria(value: JsonObject, field: string): void {
    const criteria = value.criteria;
    if (!Array.isArray(criteria) || criteria.some(item => !item || typeof item !== 'object' || Array.isArray(item)
      || typeof (item as { id?: unknown }).id !== 'string' || !(item as { id: string }).id.trim()
      || typeof (item as { text?: unknown }).text !== 'string' || !(item as { text: string }).text.trim())) {
      throw new Error(`${field} must contain entries with non-empty IDs and text`);
    }
    if (new Set(criteria.map(item => (item as { id: string }).id)).size !== criteria.length) {
      throw new Error(`${field} IDs must be unique`);
    }
  }

  private insertGoalVersion(db: Database.Database, goalId: string, versionId: string, versionNo: number,
    input: GoalVersionInput, contentHash: string, createdAt: string): void {
    db.prepare(`INSERT INTO planning_goal_versions
      (id, goal_id, version_no, title, description, acceptance_json, assumptions_json,
       entry_criteria_json, exit_criteria_json, planned_window_json, content_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(versionId, goalId, versionNo, input.title.trim(), input.description,
        canonicalJson(input.acceptance), canonicalJson(input.assumptions), canonicalJson(input.entryCriteria),
        canonicalJson(input.exitCriteria), canonicalJson(input.plannedWindow), contentHash, createdAt);
  }

  private mapRequirementSnapshot(row: Record<string, unknown>): RequirementSnapshotRecord {
    return {
      id: String(row.id), requirementReferenceId: String(row.requirement_reference_id),
      sourceVersion: row.source_version === null ? null : String(row.source_version),
      lifecycle: row.lifecycle_observed as RequirementLifecycle,
      verification: row.verification_status_observed as RequirementVerification,
      acceptance: parseJson(String(row.acceptance_snapshot_json)), snapshot: parseJson(String(row.snapshot_json)),
      payloadHash: String(row.payload_hash), observedAt: String(row.observed_at)
    };
  }
}
