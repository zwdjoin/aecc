import { trustedEvidence } from './evidence-registry.js';
import { evidenceSupportsGoal } from './acceptance-engine.js';
import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { CoreDatabase } from './core-database.js';
import { appendDomainEvent, DomainEventRepository, type DomainEventContext, type DomainEventPage, type DomainEventQuery } from './domain-events.js';

export type JsonObject = Record<string, unknown> & { schema_version: 1 };
export type VisionStatus = 'candidate' | 'approved_main' | 'archived';
export type GoalKind = 'strategic' | 'stage' | 'capability' | 'milestone' | 'operational';
export type GoalMaturity = 'unexplored' | 'exploring' | 'refining' | 'defined';
export type GoalExecutionStatus = 'proposed' | 'active' | 'paused' | 'blocked' | 'achieved' | 'cancelled';
export type RequirementLifecycle = 'draft' | 'proposed' | 'baselined' | 'implementing' | 'superseded' | 'rejected' | 'cancelled';
export type RequirementVerification = 'unverified' | 'partially_verified' | 'verified' | 'disputed' | 'not_applicable';
export type GoalRequirementRelation = 'supports' | 'constrains' | 'informs';
export type GoalDependencyType = 'prerequisite' | 'blocking' | 'collaboration' | 'outcome';
export type TaskStatus = 'proposed' | 'approved' | 'ready' | 'queued' | 'in_progress' | 'awaiting_decision' | 'blocked' | 'reviewing' | 'completed' | 'failed' | 'cancelled' | 'reconciliation_required';
export type TaskWorkType = 'product' | 'engineering' | 'research' | 'review' | 'operations';
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface TaskGoalLink { goalId: string; relation: 'supports' | 'constrains' | 'informs' }
export interface TaskRequirementLink { requirementReferenceId: string; relation: 'implements' | 'constrains' | 'informs' }
export interface TaskVersionInput {
  title: string; description: string; workType: TaskWorkType; priority: TaskPriority;
  scope: JsonObject; definitionOfDone: JsonObject; acceptanceCriteria: JsonObject;
  goalLinks?: TaskGoalLink[]; requirementLinks?: TaskRequirementLink[];
}
export interface TaskVersionRecord extends TaskVersionInput {
  id: string; taskId: string; versionNo: number; contentHash: string; createdAt: string;
  goalLinks: TaskGoalLink[]; requirementLinks: TaskRequirementLink[];
}
export interface TaskRecord {
  id: string; projectId: string; status: TaskStatus; currentVersionId: string; aggregateVersion: number;
  versionNo: number; title: string; description: string; workType: TaskWorkType; priority: TaskPriority;
  scope: JsonObject; definitionOfDone: JsonObject; acceptanceCriteria: JsonObject;
  goalLinks: TaskGoalLink[]; requirementLinks: TaskRequirementLink[]; contentHash: string;
  createdAt: string; updatedAt: string;
}

export interface TaskProgressState {
  id: string;
  status: TaskStatus;
  goalIds: string[];
  hasUnsatisfiedDependency: boolean;
}

export type TaskDependencyCondition = 'approved' | 'ready';
function dependencySatisfied(condition: TaskDependencyCondition, status: TaskStatus): boolean {
  return condition === 'approved'
    ? ['approved', 'ready', 'queued', 'in_progress', 'awaiting_decision', 'reviewing', 'completed'].includes(status)
    : ['ready', 'queued', 'in_progress', 'awaiting_decision', 'reviewing', 'completed'].includes(status);
}
export interface TaskDependencyRecord {
  id: string; projectId: string; dependentTaskId: string; prerequisiteTaskId: string;
  condition: TaskDependencyCondition; prerequisiteStatus: TaskStatus; satisfied: boolean; createdAt: string;
}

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
  archivedAt: string | null;
  siblingOrder: number;
  versionNo: number;
  contentHash: string;
  createdAt: string;
}

export interface RequirementReferenceRecord {
  id: string;
  projectId: string;
  sourceSystem: string;
  externalId: string;
  metadata: JsonObject;
  aggregateVersion: number;
  createdAt: string;
}

export interface GoalRequirementLinkRecord {
  id: string;
  projectId: string;
  goalId: string;
  requirementReferenceId: string;
  relation: GoalRequirementRelation;
  createdAt: string;
}

export interface GoalDependencyRecord {
  id: string;
  projectId: string;
  predecessorGoalId: string;
  successorGoalId: string;
  type: GoalDependencyType;
  condition: JsonObject;
  satisfaction: 'unknown';
  createdAt: string;
}

export interface GoalDependencyGraph {
  projectId: string;
  graphVersion: number;
  nodes: Array<Pick<GoalRecord, 'id' | 'title' | 'kind' | 'parentGoalId' | 'executionStatus'>>;
  dependencies: GoalDependencyRecord[];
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
const dependencyTypes = new Set<GoalDependencyType>(['prerequisite', 'blocking', 'collaboration', 'outcome']);
const taskStatuses = new Set<TaskStatus>(['proposed','approved','ready','queued','in_progress','awaiting_decision','blocked','reviewing','completed','failed','cancelled','reconciliation_required']);
export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && taskStatuses.has(value as TaskStatus);
}
const taskWorkTypes = new Set<TaskWorkType>(['product','engineering','research','review','operations']);
const taskPriorities = new Set<TaskPriority>(['low','normal','high','urgent']);
const taskTransitions: Record<TaskStatus, ReadonlySet<TaskStatus>> = {
  proposed: new Set(['approved','cancelled']), approved: new Set(['ready','awaiting_decision','cancelled']),
  ready: new Set(['queued','blocked','cancelled']), queued: new Set(['in_progress','blocked','cancelled']),
  in_progress: new Set(['awaiting_decision','blocked','reviewing','failed','reconciliation_required','cancelled']),
  awaiting_decision: new Set(['in_progress','blocked','cancelled']), blocked: new Set(['ready','in_progress','cancelled']),
  reviewing: new Set(['in_progress','blocked']), completed: new Set(), failed: new Set(['ready','cancelled']),
  cancelled: new Set(), reconciliation_required: new Set(['in_progress','reviewing','failed','cancelled'])
};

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

function normalizeTaskVersionInput(input: TaskVersionInput): TaskVersionInput {
  if (!input || typeof input !== 'object') throw new Error('Task Version input is required');
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title || title.length > 200) throw new Error('Task title is required and must be at most 200 characters');
  if (typeof input.description !== 'string' || input.description.trim().length > 20_000) throw new Error('Task description is invalid');
  if (!taskWorkTypes.has(input.workType)) throw new Error('Invalid Task work type');
  if (!taskPriorities.has(input.priority)) throw new Error('Invalid Task priority');
  validateJsonObject(input.scope, 'Task scope');
  validateJsonObject(input.definitionOfDone, 'Task Definition of Done');
  validateJsonObject(input.acceptanceCriteria, 'Task acceptance criteria');
  const goalLinks = (input.goalLinks ?? []).map(link => {
    if (!link || typeof link.goalId !== 'string' || !link.goalId.trim() || !['supports','constrains','informs'].includes(link.relation)) throw new Error('Invalid Task Goal link');
    return { goalId: link.goalId.trim(), relation: link.relation };
  }).sort((a, b) => a.goalId.localeCompare(b.goalId) || a.relation.localeCompare(b.relation));
  const requirementLinks = (input.requirementLinks ?? []).map(link => {
    if (!link || typeof link.requirementReferenceId !== 'string' || !link.requirementReferenceId.trim() || !['implements','constrains','informs'].includes(link.relation)) throw new Error('Invalid Task Requirement link');
    return { requirementReferenceId: link.requirementReferenceId.trim(), relation: link.relation };
  }).sort((a, b) => a.requirementReferenceId.localeCompare(b.requirementReferenceId) || a.relation.localeCompare(b.relation));
  const unique = <T>(items: T[], key: (item: T) => string, label: string) => {
    if (new Set(items.map(key)).size !== items.length) throw new Error(`${label} must be unique`);
  };
  unique(goalLinks, link => `${link.goalId}\0${link.relation}`, 'Task Goal links');
  unique(requirementLinks, link => `${link.requirementReferenceId}\0${link.relation}`, 'Task Requirement links');
  return { title, description: input.description.trim(), workType: input.workType, priority: input.priority,
    scope: input.scope, definitionOfDone: input.definitionOfDone, acceptanceCriteria: input.acceptanceCriteria,
    goalLinks, requirementLinks };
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
    archivedAt: row.archivedAt === null ? null : String(row.archivedAt), siblingOrder: Number(row.siblingOrder),
    versionNo: Number(row.versionNo), title: String(row.title), description: String(row.description),
    acceptance: parseJson(String(row.acceptanceJson)), assumptions: parseJson(String(row.assumptionsJson)),
    entryCriteria: parseJson(String(row.entryCriteriaJson)), exitCriteria: parseJson(String(row.exitCriteriaJson)),
    plannedWindow: parseJson(String(row.plannedWindowJson)), contentHash: String(row.contentHash), createdAt: String(row.createdAt)
  };
}

function mapRequirementReference(row: Record<string, unknown>): RequirementReferenceRecord {
  return {
    id: String(row.id), projectId: String(row.projectId), sourceSystem: String(row.sourceSystem),
    externalId: String(row.externalId), metadata: parseJson(String(row.metadataJson)),
    aggregateVersion: Number(row.aggregateVersion), createdAt: String(row.createdAt)
  };
}

function mapGoalRequirement(row: Record<string, unknown>): GoalRequirementLinkRecord {
  return {
    id: String(row.id), projectId: String(row.projectId), goalId: String(row.goalId),
    requirementReferenceId: String(row.requirementReferenceId), relation: row.relationType as GoalRequirementRelation,
    createdAt: String(row.createdAt)
  };
}

function goalRow(database: Database.Database, id: string): Record<string, unknown> | undefined {
  return database.prepare(`SELECT g.id, g.project_id AS projectId, g.vision_id AS visionId,
    g.parent_goal_id AS parentGoalId, g.goal_kind AS goalKind, g.maturity, g.execution_status AS executionStatus,
    g.current_version_id AS currentVersionId, g.aggregate_version AS aggregateVersion,
    g.archived_at AS archivedAt, g.sibling_order AS siblingOrder,
    v.version_no AS versionNo, v.title, v.description, v.acceptance_json AS acceptanceJson,
    v.assumptions_json AS assumptionsJson, v.entry_criteria_json AS entryCriteriaJson,
    v.exit_criteria_json AS exitCriteriaJson, v.planned_window_json AS plannedWindowJson,
    v.content_hash AS contentHash, v.created_at AS createdAt
    FROM planning_goals g JOIN planning_goal_versions v ON v.id = g.current_version_id
    WHERE g.id = ?`).get(id) as Record<string, unknown> | undefined;
}

export class PlanningRepository {
  constructor(private readonly core: CoreDatabase) {}

  getGoalTaskProgressSnapshot(projectId: string): { goals: GoalRecord[]; tasks: TaskProgressState[] } {
    return this.core.readSnapshot(db => {
      const goals = db.prepare(`SELECT g.id, g.project_id AS projectId, g.vision_id AS visionId,
        g.parent_goal_id AS parentGoalId, g.goal_kind AS goalKind, g.maturity, g.execution_status AS executionStatus,
        g.current_version_id AS currentVersionId, g.aggregate_version AS aggregateVersion,
        g.archived_at AS archivedAt, g.sibling_order AS siblingOrder,
        v.version_no AS versionNo, v.title, v.description, v.acceptance_json AS acceptanceJson,
        v.assumptions_json AS assumptionsJson, v.entry_criteria_json AS entryCriteriaJson,
        v.exit_criteria_json AS exitCriteriaJson, v.planned_window_json AS plannedWindowJson,
        v.content_hash AS contentHash, v.created_at AS createdAt
        FROM planning_goals g JOIN planning_goal_versions v ON v.id = g.current_version_id
        WHERE g.project_id = ? ORDER BY g.parent_goal_id, g.sibling_order, g.created_at, g.id`).all(projectId)
        .map(row => mapGoal(row as Record<string, unknown>));
      const rows = db.prepare(`SELECT t.id, t.work_status AS status, vg.goal_id AS goalId,
        EXISTS (SELECT 1 FROM execution_task_dependencies d
          JOIN execution_tasks p ON p.project_id=d.project_id AND p.id=d.prerequisite_task_id
          WHERE d.project_id=t.project_id AND d.dependent_task_id=t.id
            AND ((d.condition='approved' AND p.work_status NOT IN ('approved','ready','queued','in_progress','awaiting_decision','reviewing','completed'))
              OR (d.condition='ready' AND p.work_status NOT IN ('ready','queued','in_progress','awaiting_decision','reviewing','completed')))) AS hasUnsatisfiedDependency
        FROM execution_tasks t
        LEFT JOIN execution_task_version_goals vg
          ON vg.project_id=t.project_id AND vg.task_id=t.id AND vg.task_version_id=t.current_version_id
        WHERE t.project_id=? ORDER BY t.id, vg.goal_id`).all(projectId) as Array<Record<string, unknown>>;
      const byId = new Map<string, TaskProgressState>();
      for (const row of rows) {
        const id = String(row.id);
        let state = byId.get(id);
        if (!state) {
          state = { id, status: row.status as TaskStatus, goalIds: [], hasUnsatisfiedDependency: Number(row.hasUnsatisfiedDependency) === 1 };
          byId.set(id, state);
        }
        if (typeof row.goalId === 'string' && !state.goalIds.includes(row.goalId)) state.goalIds.push(row.goalId);
      }
      return { goals, tasks: [...byId.values()] };
    });
  }

  listTaskDependencies(projectId: string, taskId: string): { taskVersion: number; dependencies: TaskDependencyRecord[] } {
    return this.core.readSnapshot(db => {
      const task = db.prepare('SELECT aggregate_version AS version FROM execution_tasks WHERE project_id=? AND id=?').get(projectId, taskId) as { version: number } | undefined;
      if (!task) throw new Error('Task not found');
      const rows = db.prepare(`SELECT d.id, d.project_id AS projectId, d.dependent_task_id AS dependentTaskId,
        d.prerequisite_task_id AS prerequisiteTaskId, d.condition, p.work_status AS prerequisiteStatus, d.created_at AS createdAt
        FROM execution_task_dependencies d JOIN execution_tasks p ON p.project_id=d.project_id AND p.id=d.prerequisite_task_id
        WHERE d.project_id=? AND d.dependent_task_id=? ORDER BY d.created_at, d.id`).all(projectId, taskId) as Array<Record<string, unknown>>;
      return { taskVersion: Number(task.version), dependencies: rows.map(row => ({ ...row,
        condition: row.condition as TaskDependencyCondition, prerequisiteStatus: row.prerequisiteStatus as TaskStatus,
        satisfied: dependencySatisfied(row.condition as TaskDependencyCondition, row.prerequisiteStatus as TaskStatus) }) as TaskDependencyRecord) };
    });
  }

  addTaskDependency(projectId: string, dependentTaskId: string, prerequisiteTaskId: string, condition: TaskDependencyCondition,
    expectedVersion: number, idempotencyKey: string, eventContext: DomainEventContext): TaskDependencyRecord {
    const result = this.mutateTaskDependency('add', projectId, dependentTaskId, prerequisiteTaskId, condition,
      expectedVersion, idempotencyKey, eventContext);
    if (!result) throw new Error('Task dependency command did not return a result');
    return result;
  }

  removeTaskDependency(projectId: string, dependentTaskId: string, dependencyId: string, expectedVersion: number,
    idempotencyKey: string, eventContext: DomainEventContext): void {
    this.mutateTaskDependency('remove', projectId, dependentTaskId, '', 'approved', expectedVersion, idempotencyKey, eventContext, dependencyId);
  }

  private mutateTaskDependency(action: 'add' | 'remove', projectId: string, dependentTaskId: string, prerequisiteTaskId: string,
    condition: TaskDependencyCondition, expectedVersion: number, idempotencyKey: string, eventContext: DomainEventContext,
    dependencyId?: string): TaskDependencyRecord | void {
    if (!['approved', 'ready'].includes(condition)) throw new Error('Task dependency condition is invalid');
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Task version');
    const key = idempotencyKey.trim(); if (!key || key.length > 200) throw new Error('Idempotency key is invalid');
    const requestHash = hash({ action, dependentTaskId, prerequisiteTaskId, condition, expectedVersion, dependencyId: dependencyId ?? null });
    return this.core.transaction(db => {
      const replay = db.prepare(`SELECT request_hash AS requestHash, result_json AS resultJson FROM execution_task_dependency_commands
        WHERE project_id=? AND dependent_task_id=? AND idempotency_key=?`).get(projectId, dependentTaskId, key) as
        { requestHash: string; resultJson: string } | undefined;
      if (replay) {
        if (replay.requestHash !== requestHash) throw new Error('Idempotency key conflicts with another request');
        const result = JSON.parse(replay.resultJson) as { dependency?: TaskDependencyRecord };
        return result.dependency;
      }
      const current = db.prepare(`SELECT work_status AS status, aggregate_version AS aggregateVersion FROM execution_tasks
        WHERE project_id=? AND id=?`).get(projectId, dependentTaskId) as { status: TaskStatus; aggregateVersion: number } | undefined;
      if (!current) throw new Error('Task not found in the same Project');
      if (Number(current.aggregateVersion) !== expectedVersion) throw new Error('Stale Task version');
      if (!['proposed', 'approved', 'ready', 'blocked'].includes(current.status)) throw new Error('Task dependencies cannot change after queueing');
      let resolvedPrerequisiteTaskId = prerequisiteTaskId;
      if (action === 'remove') {
        const existing = db.prepare(`SELECT prerequisite_task_id AS prerequisiteTaskId FROM execution_task_dependencies
          WHERE project_id=? AND dependent_task_id=? AND id=?`).get(projectId, dependentTaskId, dependencyId) as { prerequisiteTaskId: string } | undefined;
        if (!existing) throw new Error('Task dependency not found');
        resolvedPrerequisiteTaskId = existing.prerequisiteTaskId;
      }
      const prerequisite = db.prepare(`SELECT work_status AS status FROM execution_tasks WHERE project_id=? AND id=?`)
        .get(projectId, resolvedPrerequisiteTaskId) as { status: TaskStatus } | undefined;
      if (!prerequisite) throw new Error('Task not found in the same Project');
      if (action === 'add' && (current.status === 'approved' || current.status === 'ready') &&
          !dependencySatisfied(condition, prerequisite.status)) throw new Error('Unsatisfied dependency requires Task to be blocked');
      if (action === 'add') {
        if (dependentTaskId === prerequisiteTaskId) throw new Error('Task cannot depend on itself');
        const cycle = db.prepare(`WITH RECURSIVE reachable(task_id) AS (
          SELECT prerequisite_task_id FROM execution_task_dependencies WHERE project_id=? AND dependent_task_id=?
          UNION SELECT d.prerequisite_task_id FROM execution_task_dependencies d JOIN reachable r ON d.dependent_task_id=r.task_id
            WHERE d.project_id=?
        ) SELECT 1 FROM reachable WHERE task_id=? LIMIT 1`).get(projectId, prerequisiteTaskId, projectId, dependentTaskId);
        if (cycle) throw new Error('Task dependency cycle detected');
        const id = randomUUID(); const now = new Date().toISOString();
        db.prepare(`INSERT INTO execution_task_dependencies(id, project_id, dependent_task_id, prerequisite_task_id, condition, created_at)
          VALUES (?, ?, ?, ?, ?, ?)`).run(id, projectId, dependentTaskId, prerequisiteTaskId, condition, now);
        const updated = db.prepare(`UPDATE execution_tasks SET aggregate_version=aggregate_version+1, updated_at=?
          WHERE project_id=? AND id=? AND aggregate_version=?`).run(now, projectId, dependentTaskId, expectedVersion);
        if (updated.changes !== 1) throw new Error('Stale Task version');
        appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'Task', aggregateId: dependentTaskId,
          aggregateVersion: expectedVersion + 1, eventType: 'TaskDependencyAdded', payload: { schema_version: 1, dependencyId: id,
            prerequisiteTaskId: resolvedPrerequisiteTaskId, condition } });
        const result = { id, projectId, dependentTaskId, prerequisiteTaskId: resolvedPrerequisiteTaskId, condition,
          prerequisiteStatus: prerequisite.status, satisfied: dependencySatisfied(condition, prerequisite.status), createdAt: now } as TaskDependencyRecord;
        db.prepare(`INSERT INTO execution_task_dependency_commands VALUES (?, ?, ?, ?, ?, ?)`).run(projectId, dependentTaskId, key,
          requestHash, canonicalJson({ schema_version: 1, dependency: result }), now);
        return result;
      }
      const edge = db.prepare(`SELECT id FROM execution_task_dependencies WHERE project_id=? AND dependent_task_id=? AND id=?`)
        .get(projectId, dependentTaskId, dependencyId);
      if (!edge) throw new Error('Task dependency not found');
      const now = new Date().toISOString();
      db.prepare('DELETE FROM execution_task_dependencies WHERE project_id=? AND dependent_task_id=? AND id=?')
        .run(projectId, dependentTaskId, dependencyId);
      const updated = db.prepare(`UPDATE execution_tasks SET aggregate_version=aggregate_version+1, updated_at=?
        WHERE project_id=? AND id=? AND aggregate_version=?`).run(now, projectId, dependentTaskId, expectedVersion);
      if (updated.changes !== 1) throw new Error('Stale Task version');
      appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'Task', aggregateId: dependentTaskId,
        aggregateVersion: expectedVersion + 1, eventType: 'TaskDependencyRemoved', payload: { schema_version: 1, dependencyId,
          prerequisiteTaskId: resolvedPrerequisiteTaskId } });
      db.prepare(`INSERT INTO execution_task_dependency_commands VALUES (?, ?, ?, ?, ?, ?)`).run(projectId, dependentTaskId, key,
        requestHash, canonicalJson({ schema_version: 1 }), now);
    });
  }

  listDomainEvents(projectId: string, query: DomainEventQuery = {}): DomainEventPage {
    return new DomainEventRepository(this.core).listProject(projectId, query);
  }

  listAggregateEvents(projectId: string, aggregateType: string, aggregateId: string, query: DomainEventQuery = {}): DomainEventPage {
    return new DomainEventRepository(this.core).listAggregate(projectId, aggregateType, aggregateId, query);
  }

  getGoalDependencyGraph(projectId: string): GoalDependencyGraph {
    return this.core.read(db => {
      const graph = db.prepare('SELECT graph_version FROM planning_goal_dependency_graphs WHERE project_id = ?').get(projectId) as
        { graph_version: number } | undefined;
      const rows = db.prepare(`SELECT id, project_id AS projectId, from_goal_id AS predecessorGoalId,
        to_goal_id AS successorGoalId, relation_type AS type, condition_json AS conditionJson, created_at AS createdAt
        FROM planning_goal_relations WHERE project_id = ? ORDER BY created_at, id`).all(projectId) as Array<Record<string, unknown>>;
      const nodes = db.prepare(`SELECT g.id, v.title, g.goal_kind AS kind, g.parent_goal_id AS parentGoalId,
        g.execution_status AS executionStatus FROM planning_goals g JOIN planning_goal_versions v
        ON v.id = g.current_version_id WHERE g.project_id = ? AND g.archived_at IS NULL ORDER BY g.sibling_order, g.id`)
        .all(projectId) as Array<Record<string, unknown>>;
      return { projectId, graphVersion: graph ? Number(graph.graph_version) : 1,
        nodes: nodes.map(row => ({ id: String(row.id), title: String(row.title), kind: row.kind as GoalKind,
          parentGoalId: row.parentGoalId === null ? null : String(row.parentGoalId),
          executionStatus: row.executionStatus as GoalExecutionStatus })),
        dependencies: rows.map(row => ({ id: String(row.id), projectId: String(row.projectId),
          predecessorGoalId: String(row.predecessorGoalId), successorGoalId: String(row.successorGoalId),
          type: row.type as GoalDependencyType, condition: parseJson(String(row.conditionJson)),
          satisfaction: 'unknown', createdAt: String(row.createdAt) })) };
    });
  }

  addGoalDependency(projectId: string, predecessorGoalId: string, successorGoalId: string,
    type: GoalDependencyType, condition: JsonObject, expectedGraphVersion: number, eventContext?: DomainEventContext): GoalDependencyGraph | null {
    if (!dependencyTypes.has(type)) throw new Error('Invalid Goal dependency type');
    validateJsonObject(condition, 'Goal dependency condition');
    if (!Number.isSafeInteger(expectedGraphVersion) || expectedGraphVersion < 1) throw new Error('Invalid expected graph version');
    if (predecessorGoalId === successorGoalId) throw new Error('A Goal cannot depend on itself');
    const id = randomUUID();
    const now = new Date().toISOString();
    return this.core.transaction(db => {
      db.prepare(`INSERT OR IGNORE INTO planning_goal_dependency_graphs(project_id, graph_version, updated_at)
        VALUES (?, 1, ?)`).run(projectId, now);
      const graph = db.prepare('SELECT graph_version FROM planning_goal_dependency_graphs WHERE project_id = ?').get(projectId) as
        { graph_version: number };
      if (Number(graph.graph_version) !== expectedGraphVersion) return null;
      const goals = db.prepare('SELECT id FROM planning_goals WHERE project_id = ? AND id IN (?, ?)')
        .all(projectId, predecessorGoalId, successorGoalId) as Array<{ id: string }>;
      if (goals.length !== 2) throw new Error('Goal endpoints must belong to the same Project');
      const path = db.prepare(`WITH RECURSIVE reachable(goal_id) AS (
        SELECT to_goal_id FROM planning_goal_relations WHERE project_id = ? AND from_goal_id = ?
        UNION
        SELECT dependency.to_goal_id FROM planning_goal_relations dependency
          JOIN reachable ON dependency.from_goal_id = reachable.goal_id WHERE dependency.project_id = ?
      ) SELECT 1 AS found FROM reachable WHERE goal_id = ? LIMIT 1`).get(projectId, successorGoalId, projectId, predecessorGoalId);
      if (path) throw new Error('Goal dependency cycle detected');
      db.prepare(`INSERT INTO planning_goal_relations
        (id, project_id, from_goal_id, to_goal_id, relation_type, condition_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, projectId, predecessorGoalId, successorGoalId, type, canonicalJson(condition), now);
      db.prepare(`UPDATE planning_goal_dependency_graphs SET graph_version = graph_version + 1, updated_at = ?
        WHERE project_id = ? AND graph_version = ?`).run(now, projectId, expectedGraphVersion);
      if (eventContext) appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'GoalDependencyGraph',
        aggregateId: projectId, aggregateVersion: expectedGraphVersion + 1, eventType: 'GoalDependencyAdded',
        payload: { schema_version: 1, predecessorGoalId, successorGoalId, type, condition } });
      return this.readGoalDependencyGraph(db, projectId);
    });
  }

  removeGoalDependency(projectId: string, dependencyId: string, expectedGraphVersion: number, eventContext?: DomainEventContext): GoalDependencyGraph | null {
    if (!Number.isSafeInteger(expectedGraphVersion) || expectedGraphVersion < 1) throw new Error('Invalid expected graph version');
    return this.core.transaction(db => {
      db.prepare(`INSERT OR IGNORE INTO planning_goal_dependency_graphs(project_id, graph_version, updated_at)
        VALUES (?, 1, ?)`).run(projectId, new Date().toISOString());
      const graph = db.prepare('SELECT graph_version FROM planning_goal_dependency_graphs WHERE project_id = ?').get(projectId) as
        { graph_version: number };
      if (Number(graph.graph_version) !== expectedGraphVersion) return null;
      const existing = db.prepare(`SELECT from_goal_id AS predecessorGoalId, to_goal_id AS successorGoalId,
        relation_type AS type FROM planning_goal_relations WHERE project_id = ? AND id = ?`)
        .get(projectId, dependencyId) as Record<string, unknown> | undefined;
      if (!existing) throw new Error('Goal dependency not found');
      const removed = db.prepare('DELETE FROM planning_goal_relations WHERE project_id = ? AND id = ?').run(projectId, dependencyId);
      if (removed.changes !== 1) throw new Error('Goal dependency not found');
      db.prepare(`UPDATE planning_goal_dependency_graphs SET graph_version = graph_version + 1, updated_at = ?
        WHERE project_id = ? AND graph_version = ?`).run(new Date().toISOString(), projectId, expectedGraphVersion);
      if (eventContext) appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'GoalDependencyGraph',
        aggregateId: projectId, aggregateVersion: expectedGraphVersion + 1, eventType: 'GoalDependencyRemoved',
        payload: { schema_version: 1, dependencyId, predecessorGoalId: String(existing.predecessorGoalId),
          successorGoalId: String(existing.successorGoalId), type: existing.type as GoalDependencyType } });
      return this.readGoalDependencyGraph(db, projectId);
    });
  }

  private readGoalDependencyGraph(db: Database.Database, projectId: string): GoalDependencyGraph {
    const graph = db.prepare('SELECT graph_version FROM planning_goal_dependency_graphs WHERE project_id = ?').get(projectId) as
      { graph_version: number };
    const rows = db.prepare(`SELECT id, project_id AS projectId, from_goal_id AS predecessorGoalId,
      to_goal_id AS successorGoalId, relation_type AS type, condition_json AS conditionJson, created_at AS createdAt
      FROM planning_goal_relations WHERE project_id = ? ORDER BY created_at, id`).all(projectId) as Array<Record<string, unknown>>;
    const nodes = db.prepare(`SELECT g.id, v.title, g.goal_kind AS kind, g.parent_goal_id AS parentGoalId,
      g.execution_status AS executionStatus FROM planning_goals g JOIN planning_goal_versions v
      ON v.id = g.current_version_id WHERE g.project_id = ? AND g.archived_at IS NULL ORDER BY g.sibling_order, g.id`)
      .all(projectId) as Array<Record<string, unknown>>;
    return { projectId, graphVersion: Number(graph.graph_version),
      nodes: nodes.map(row => ({ id: String(row.id), title: String(row.title), kind: row.kind as GoalKind,
        parentGoalId: row.parentGoalId === null ? null : String(row.parentGoalId),
        executionStatus: row.executionStatus as GoalExecutionStatus })), dependencies: rows.map(row => ({
      id: String(row.id), projectId: String(row.projectId), predecessorGoalId: String(row.predecessorGoalId),
      successorGoalId: String(row.successorGoalId), type: row.type as GoalDependencyType,
      condition: parseJson(String(row.conditionJson)), satisfaction: 'unknown', createdAt: String(row.createdAt)
    })) };
  }

  createVision(projectId: string, content: JsonObject, status: VisionStatus = 'candidate', sourceRef: string | null = null,
    eventContext?: DomainEventContext): VisionRecord {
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
      if (eventContext) appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'Vision', aggregateId: id,
        aggregateVersion: 1, eventType: 'VisionCreated', payload: { schema_version: 1, status, versionId, contentHash } });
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

  reviseVision(id: string, expectedVersion: number, content: JsonObject, sourceRef: string | null = null,
    eventContext?: DomainEventContext): boolean {
    validateJsonObject(content, 'Vision content');
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Vision version');
    const versionId = randomUUID();
    const now = new Date().toISOString();
    const contentJson = canonicalJson(content);
    const contentHash = hash(content);
    return this.core.transaction(db => {
      const current = db.prepare('SELECT project_id, aggregate_version FROM planning_visions WHERE id = ?').get(id) as
        { project_id: string; aggregate_version: number } | undefined;
      if (!current || current.aggregate_version !== expectedVersion) return false;
      const versionNo = Number((db.prepare('SELECT coalesce(max(version_no), 0) + 1 AS next FROM planning_vision_versions WHERE vision_id = ?').get(id) as { next: number }).next);
      db.prepare(`INSERT INTO planning_vision_versions (id, vision_id, version_no, content_json, source_ref, content_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(versionId, id, versionNo, contentJson, sourceRef, contentHash, now);
      const updated = db.prepare(`UPDATE planning_visions SET current_version_id = ?, aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE id = ? AND aggregate_version = ?`).run(versionId, now, id, expectedVersion).changes === 1;
      if (updated && eventContext) appendDomainEvent(db, { ...eventContext, projectId: current.project_id,
        aggregateType: 'Vision', aggregateId: id, aggregateVersion: expectedVersion + 1, eventType: 'VisionVersionCreated',
        payload: { schema_version: 1, versionId, contentHash } });
      return updated;
    });
  }

  setVisionStatus(id: string, expectedVersion: number, status: VisionStatus, eventContext?: DomainEventContext): boolean {
    if (!visionStatuses.has(status)) throw new Error('Invalid Vision status');
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Vision version');
    if (status === 'approved_main') return this.approveMainVision(id, expectedVersion, eventContext);
    return this.core.transaction(db => {
      const current = db.prepare('SELECT status, aggregate_version FROM planning_visions WHERE id = ?').get(id) as
        { status: VisionStatus; aggregate_version: number } | undefined;
      if (!current || current.aggregate_version !== expectedVersion) return false;
      if (current.status === 'approved_main') throw new Error('Use approveMainVision to replace the current main Vision');
      const updated = db.prepare(`UPDATE planning_visions SET status = ?, aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE id = ? AND aggregate_version = ?`).run(status, new Date().toISOString(), id, expectedVersion).changes === 1;
      if (updated && eventContext) appendDomainEvent(db, { ...eventContext,
        projectId: String((db.prepare('SELECT project_id FROM planning_visions WHERE id = ?').get(id) as { project_id: string }).project_id),
        aggregateType: 'Vision', aggregateId: id, aggregateVersion: expectedVersion + 1, eventType: 'VisionStatusChanged',
        payload: { schema_version: 1, previousStatus: current.status, status } });
      return updated;
    });
  }

  approveMainVision(id: string, expectedVersion: number, eventContext?: DomainEventContext): boolean {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Vision version');
    return this.core.transaction(db => {
      const target = db.prepare('SELECT project_id, status, aggregate_version FROM planning_visions WHERE id = ?').get(id) as
        { project_id: string; status: VisionStatus; aggregate_version: number } | undefined;
      if (!target || target.aggregate_version !== expectedVersion || target.status === 'archived') return false;
      if (target.status === 'approved_main') return true;
      const now = new Date().toISOString();
      const previous = db.prepare('SELECT id, aggregate_version FROM planning_visions WHERE project_id = ? AND status = \'approved_main\'')
        .get(target.project_id) as { id: string; aggregate_version: number } | undefined;
      if (previous) {
        db.prepare(`UPDATE planning_visions SET status = 'archived', aggregate_version = aggregate_version + 1,
          updated_at = ? WHERE project_id = ? AND status = 'approved_main'`).run(now, target.project_id);
        if (eventContext) appendDomainEvent(db, { ...eventContext, projectId: String(target.project_id),
          aggregateType: 'Vision', aggregateId: previous.id, aggregateVersion: Number(previous.aggregate_version) + 1,
          eventType: 'VisionStatusChanged', payload: { schema_version: 1, previousStatus: 'approved_main', status: 'archived' } });
      }
      const updated = db.prepare(`UPDATE planning_visions SET status = 'approved_main', aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE id = ? AND aggregate_version = ? AND status = 'candidate'`)
        .run(now, id, expectedVersion).changes === 1;
      if (updated && eventContext) appendDomainEvent(db, { ...eventContext, projectId: String(target.project_id),
        aggregateType: 'Vision', aggregateId: id, aggregateVersion: expectedVersion + 1, eventType: 'VisionStatusChanged',
        payload: { schema_version: 1, previousStatus: 'candidate', status: 'approved_main' } });
      return updated;
    });
  }

  createGoal(input: {
    projectId: string; visionId?: string | null; parentGoalId?: string | null; kind: GoalKind;
    maturity?: GoalMaturity; executionStatus?: GoalExecutionStatus; version: GoalVersionInput; eventContext?: DomainEventContext;
  }): GoalRecord {
    const version = normalizeGoalVersionInput(input.version);
    this.validateGoalInput(input.kind, version);
    const id = randomUUID();
    const versionId = randomUUID();
    const now = new Date().toISOString();
    const contentHash = hash(version);
    this.core.transaction(db => {
      if (input.parentGoalId) {
        const parent = db.prepare('SELECT project_id, archived_at FROM planning_goals WHERE id = ?').get(input.parentGoalId) as { project_id: string; archived_at: string | null } | undefined;
        if (!parent || parent.project_id !== input.projectId) throw new Error('Parent Goal must belong to the same Project');
        if (parent.archived_at !== null) throw new Error('Parent Goal is archived');
      }
      const nextOrder = Number((db.prepare(`SELECT coalesce(max(sibling_order), -1) + 1 AS next
        FROM planning_goals WHERE project_id = ? AND parent_goal_id IS ?`).get(input.projectId, input.parentGoalId ?? null) as { next: number }).next);
      db.prepare(`INSERT INTO planning_goals
        (id, project_id, vision_id, parent_goal_id, goal_kind, maturity, execution_status,
         current_version_id, aggregate_version, created_at, updated_at, sibling_order)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
        .run(id, input.projectId, input.visionId ?? null, input.parentGoalId ?? null, input.kind,
          input.maturity ?? 'unexplored', input.executionStatus ?? 'proposed', versionId, now, now, nextOrder);
      this.insertGoalVersion(db, id, versionId, 1, version, contentHash, now);
      if (input.eventContext) appendDomainEvent(db, { ...input.eventContext, projectId: input.projectId,
        aggregateType: 'Goal', aggregateId: id, aggregateVersion: 1, eventType: 'GoalCreated',
        payload: { schema_version: 1, kind: input.kind, visionId: input.visionId ?? null,
          parentGoalId: input.parentGoalId ?? null, versionId, contentHash } });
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
    return this.core.readSnapshot(db => db.prepare(`SELECT g.id, g.project_id AS projectId, g.vision_id AS visionId,
      g.parent_goal_id AS parentGoalId, g.goal_kind AS goalKind, g.maturity, g.execution_status AS executionStatus,
      g.current_version_id AS currentVersionId, g.aggregate_version AS aggregateVersion,
      g.archived_at AS archivedAt, g.sibling_order AS siblingOrder,
      v.version_no AS versionNo, v.title, v.description, v.acceptance_json AS acceptanceJson,
      v.assumptions_json AS assumptionsJson, v.entry_criteria_json AS entryCriteriaJson,
      v.exit_criteria_json AS exitCriteriaJson, v.planned_window_json AS plannedWindowJson,
      v.content_hash AS contentHash, v.created_at AS createdAt
      FROM planning_goals g JOIN planning_goal_versions v ON v.id = g.current_version_id
      WHERE g.project_id = ? ORDER BY g.parent_goal_id, g.sibling_order, g.created_at, g.id`).all(projectId)
      .map(row => mapGoal(row as Record<string, unknown>)));
  }

  createTask(projectId: string, versionInput: TaskVersionInput, eventContext?: DomainEventContext): TaskRecord {
    const version = normalizeTaskVersionInput(versionInput);
    const taskId = randomUUID(); const versionId = randomUUID(); const now = new Date().toISOString();
    const contentHash = hash(version);
    this.core.transaction(db => {
      db.prepare(`INSERT INTO execution_tasks (id, project_id, work_status, current_version_id, aggregate_version, created_at, updated_at)
        VALUES (?, ?, 'proposed', ?, 1, ?, ?)`).run(taskId, projectId, versionId, now, now);
      this.insertTaskVersion(db, projectId, taskId, versionId, 1, version, contentHash, now);
      if (eventContext) appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'Task', aggregateId: taskId,
        aggregateVersion: 1, eventType: 'TaskCreated', payload: { schema_version: 1, versionId, contentHash, status: 'proposed' } });
    });
    return this.getTask(projectId, taskId)!;
  }

  getTask(projectId: string, taskId: string): TaskRecord | null {
    return this.core.read(db => {
      const row = db.prepare(`SELECT t.id, t.project_id AS projectId, t.work_status AS status,
        t.current_version_id AS currentVersionId, t.aggregate_version AS aggregateVersion,
        t.created_at AS taskCreatedAt, t.updated_at AS updatedAt, v.version_no AS versionNo,
        v.title, v.description, v.work_type AS workType, v.priority,
        v.scope_json AS scopeJson, v.definition_of_done_json AS definitionOfDoneJson,
        v.acceptance_criteria_json AS acceptanceCriteriaJson, v.content_hash AS contentHash,
        v.created_at AS versionCreatedAt
        FROM execution_tasks t JOIN execution_task_versions v
        ON v.project_id = t.project_id AND v.task_id = t.id AND v.id = t.current_version_id
        WHERE t.project_id = ? AND t.id = ?`).get(projectId, taskId) as Record<string, unknown> | undefined;
      return row ? this.mapTask(db, row) : null;
    });
  }

  listTasks(projectId: string, offset = 0, limit = 50, status?: TaskStatus): { tasks: TaskRecord[]; total: number; nextOffset: number | null } {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid Task pagination');
    if (status !== undefined && !taskStatuses.has(status)) throw new Error('Invalid Task status filter');
    return this.core.readSnapshot(db => {
      const total = Number((db.prepare(`SELECT count(*) AS count FROM execution_tasks
        WHERE project_id = ? AND (? IS NULL OR work_status = ?)`).get(projectId, status ?? null, status ?? null) as { count: number }).count);
      const ids = db.prepare(`SELECT id FROM execution_tasks WHERE project_id = ? AND (? IS NULL OR work_status = ?)
        ORDER BY updated_at DESC, id LIMIT ? OFFSET ?`).all(projectId, status ?? null, status ?? null, limit, offset) as Array<{ id: string }>;
      const tasks = ids.map(({ id }) => {
        const row = db.prepare(`SELECT t.id, t.project_id AS projectId, t.work_status AS status,
          t.current_version_id AS currentVersionId, t.aggregate_version AS aggregateVersion,
          t.created_at AS taskCreatedAt, t.updated_at AS updatedAt, v.version_no AS versionNo,
          v.title, v.description, v.work_type AS workType, v.priority,
          v.scope_json AS scopeJson, v.definition_of_done_json AS definitionOfDoneJson,
          v.acceptance_criteria_json AS acceptanceCriteriaJson, v.content_hash AS contentHash,
          v.created_at AS versionCreatedAt
          FROM execution_tasks t JOIN execution_task_versions v ON v.project_id=t.project_id AND v.task_id=t.id AND v.id=t.current_version_id
          WHERE t.project_id=? AND t.id=?`).get(projectId, id) as Record<string, unknown>;
        return this.mapTask(db, row);
      });
      return { tasks, total, nextOffset: offset + tasks.length < total ? offset + tasks.length : null };
    });
  }

  listTaskVersions(projectId: string, taskId: string): TaskVersionRecord[] {
    return this.core.readSnapshot(db => {
      const rows = db.prepare(`SELECT id, task_id AS taskId, version_no AS versionNo, title, description,
        work_type AS workType, priority, scope_json AS scopeJson, definition_of_done_json AS definitionOfDoneJson,
        acceptance_criteria_json AS acceptanceCriteriaJson, content_hash AS contentHash, created_at AS versionCreatedAt
        FROM execution_task_versions WHERE project_id=? AND task_id=? ORDER BY version_no`).all(projectId, taskId) as Array<Record<string, unknown>>;
      return rows.map(row => this.mapTaskVersion(db, row));
    });
  }

  reviseTask(projectId: string, taskId: string, expectedVersion: number, versionInput: TaskVersionInput,
    eventContext?: DomainEventContext): boolean {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Task version');
    const version = normalizeTaskVersionInput(versionInput); const nextVersionId = randomUUID(); const now = new Date().toISOString();
    const contentHash = hash(version);
    return this.core.transaction(db => {
      const current = db.prepare(`SELECT aggregate_version AS aggregateVersion, work_status AS status,
        current_version_id AS currentVersionId FROM execution_tasks WHERE project_id=? AND id=?`).get(projectId, taskId) as
        { aggregateVersion: number; status: TaskStatus; currentVersionId: string } | undefined;
      if (!current || Number(current.aggregateVersion) !== expectedVersion) return false;
      if (current.status === 'cancelled' || current.status === 'completed') throw new Error('Terminal Task cannot be revised');
      const versionNo = Number((db.prepare('SELECT max(version_no) AS versionNo FROM execution_task_versions WHERE project_id=? AND task_id=?').get(projectId, taskId) as { versionNo: number }).versionNo) + 1;
      this.insertTaskVersion(db, projectId, taskId, nextVersionId, versionNo, version, contentHash, now);
      const updated = db.prepare(`UPDATE execution_tasks SET current_version_id=?, aggregate_version=aggregate_version+1, updated_at=?
        WHERE project_id=? AND id=? AND aggregate_version=?`).run(nextVersionId, now, projectId, taskId, expectedVersion).changes === 1;
      if (!updated) return false;
      if (eventContext) appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'Task', aggregateId: taskId,
        aggregateVersion: expectedVersion + 1, eventType: 'TaskVersionCreated', payload: { schema_version: 1,
          previousVersionId: current.currentVersionId, versionId: nextVersionId, versionNo, contentHash } });
      return true;
    });
  }

  /** Explicit completion requires a current accepted Goal decision and task-version evidence
   * for every Task criterion. A successful Run alone cannot complete a Task. */
  completeTask(projectId: string, taskId: string, expectedVersion: number, decisionId: string,
    criterionEvidence: Array<{criterionId: string; evidenceId: string; versionNo: number}>, reason: string,
    eventContext: DomainEventContext): TaskRecord | null {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || !decisionId ||
        typeof reason !== 'string' || !reason.trim() || reason.length > 2000 ||
        !Array.isArray(criterionEvidence) || criterionEvidence.length > 128 ||
        criterionEvidence.some(e=>!e || typeof e.criterionId!=='string' || !e.criterionId.trim() ||
          typeof e.evidenceId!=='string' || !e.evidenceId.trim() || !Number.isSafeInteger(e.versionNo) || e.versionNo<1)) {
      throw Error('Task completion input is invalid');
    }
    return this.core.transaction(db => {
      const task=db.prepare(`SELECT t.work_status AS status,t.current_version_id AS versionId,t.aggregate_version AS version,
        v.acceptance_criteria_json AS criteria FROM execution_tasks t JOIN execution_task_versions v ON v.id=t.current_version_id
        WHERE t.project_id=? AND t.id=?`).get(projectId,taskId) as {status:string;versionId:string;version:number;criteria:string} | undefined;
      if (!task || task.version !== expectedVersion) return null;
      if (task.status !== 'reviewing') throw Error('Task completion transition is invalid');
      const blocked=db.prepare(`SELECT 1 FROM execution_task_dependencies d JOIN execution_tasks p
        ON p.project_id=d.project_id AND p.id=d.prerequisite_task_id WHERE d.project_id=? AND d.dependent_task_id=?
        AND ((d.condition='approved' AND p.work_status NOT IN ('approved','ready','queued','in_progress','awaiting_decision','reviewing','completed'))
          OR (d.condition='ready' AND p.work_status NOT IN ('ready','queued','in_progress','awaiting_decision','reviewing','completed'))) LIMIT 1`)
        .get(projectId,taskId);
      if (blocked) throw Error('Task has unsatisfied blocking dependencies');
      const decision=db.prepare(`SELECT r.goal_id AS goalId,r.goal_version_no AS goalVersion,r.evaluation_id AS evaluationId
        FROM planning_acceptance_records r JOIN planning_acceptance_decision_heads h
          ON h.project_id=r.project_id AND h.current_record_id=r.id
        JOIN planning_goals g ON g.project_id=r.project_id AND g.id=r.goal_id
        JOIN planning_goal_versions gv ON gv.id=g.current_version_id AND gv.version_no=r.goal_version_no
        JOIN execution_task_version_goals l ON l.project_id=r.project_id AND l.task_id=?
          AND l.task_version_id=? AND l.goal_id=r.goal_id AND l.relation_type='supports'
        WHERE r.project_id=? AND r.id=? AND r.outcome='accepted'`)
        .get(taskId,task.versionId,projectId,decisionId) as {goalId:string;goalVersion:number;evaluationId:string} | undefined;
      if (!decision) throw Error('Task completion requires a current linked accepted decision');
      const revoked=db.prepare(`SELECT 1 FROM planning_acceptance_applicability_revocations
        WHERE project_id=? AND evaluation_id=? LIMIT 1`).get(projectId,decision.evaluationId);
      if (revoked) throw Error('Task completion acceptance is stale');
      const links=db.prepare(`SELECT evidence_id AS id,evidence_version_no AS version FROM planning_acceptance_evidence_links
        WHERE project_id=? AND evaluation_id=?`).all(projectId,decision.evaluationId) as Array<{id:string;version:number}>;
      if (links.some(l=>!trustedEvidence(db,projectId,l.id,l.version,decision.goalId,decision.goalVersion) ||
          !evidenceSupportsGoal(db,projectId,l.id,l.version,decision.goalId,decision.goalVersion))) {
        throw Error('Task completion Evidence is stale');
      }
      const criteria=(JSON.parse(task.criteria) as {criteria?:Array<{id:string}>}).criteria;
      if (!Array.isArray(criteria) || !criteria.length || criteria.length !== criterionEvidence.length ||
          new Set(criterionEvidence.map(c=>c.criterionId)).size !== criteria.length ||
          criteria.some(c=>!criterionEvidence.some(e=>e.criterionId===c.id))) throw Error('Task completion criteria are invalid');
      for (const item of criterionEvidence) {
        if (!links.some(l=>l.id===item.evidenceId && l.version===item.versionNo) ||
            !db.prepare(`SELECT 1 FROM planning_evidence_subjects WHERE project_id=? AND evidence_id=?
              AND evidence_version_no=? AND subject_type='task' AND subject_id=? AND subject_version=?`)
              .get(projectId,item.evidenceId,item.versionNo,taskId,task.versionId)) {
          throw Error('Task completion Evidence must match the Task Version and accepted decision');
        }
      }
      db.prepare("UPDATE execution_tasks SET work_status='completed',aggregate_version=aggregate_version+1,updated_at=? WHERE project_id=? AND id=? AND aggregate_version=?")
        .run(new Date().toISOString(),projectId,taskId,expectedVersion);
      appendDomainEvent(db,{...eventContext,projectId,aggregateType:'Task',aggregateId:taskId,aggregateVersion:expectedVersion+1,
        eventType:'TaskStatusChanged',payload:{schema_version:1,previousStatus:'reviewing',status:'completed',
          reason:reason.trim(),decisionId,taskVersionId:task.versionId,criterionEvidence}});
      return this.getTask(projectId,taskId);
    });
  }

  changeTaskStatus(projectId: string, taskId: string, expectedVersion: number, status: TaskStatus,
    reason: string, eventContext?: DomainEventContext): boolean {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Task version');
    if (!taskStatuses.has(status)) throw new Error('Invalid Task status');
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 2000) throw new Error('Task status reason is required');
    if (status === 'completed') throw new Error('Task completion evidence contract is not available');
    return this.core.transaction(db => {
      const current = db.prepare(`SELECT work_status AS status FROM execution_tasks WHERE project_id=? AND id=? AND aggregate_version=?`)
        .get(projectId, taskId, expectedVersion) as { status: TaskStatus } | undefined;
      if (!current) return false;
      if (!taskTransitions[current.status].has(status)) throw new Error('Invalid Task status transition');
      if (['approved', 'ready', 'queued', 'in_progress'].includes(status)) {
        const blocked = db.prepare(`SELECT 1 FROM execution_task_dependencies d JOIN execution_tasks p
          ON p.project_id=d.project_id AND p.id=d.prerequisite_task_id WHERE d.project_id=? AND d.dependent_task_id=?
          AND ((d.condition='approved' AND p.work_status NOT IN ('approved','ready','queued','in_progress','awaiting_decision','reviewing','completed'))
            OR (d.condition='ready' AND p.work_status NOT IN ('ready','queued','in_progress','awaiting_decision','reviewing','completed'))) LIMIT 1`)
          .get(projectId, taskId);
        if (blocked) throw new Error('Task has unsatisfied blocking dependencies');
      }
      const updated = db.prepare(`UPDATE execution_tasks SET work_status=?, aggregate_version=aggregate_version+1, updated_at=?
        WHERE project_id=? AND id=? AND aggregate_version=? AND work_status=?`)
        .run(status, new Date().toISOString(), projectId, taskId, expectedVersion, current.status).changes === 1;
      if (updated && eventContext) appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'Task', aggregateId: taskId,
        aggregateVersion: expectedVersion + 1, eventType: 'TaskStatusChanged', payload: { schema_version: 1,
          previousStatus: current.status, status, reason: reason.trim() } });
      return updated;
    });
  }

  private insertTaskVersion(db: Database.Database, projectId: string, taskId: string, versionId: string, versionNo: number,
    version: TaskVersionInput, contentHash: string, createdAt: string): void {
    db.prepare(`INSERT INTO execution_task_versions
      (id, project_id, task_id, version_no, title, description, work_type, priority, scope_json,
       definition_of_done_json, acceptance_criteria_json, content_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(versionId, projectId, taskId, versionNo, version.title, version.description, version.workType, version.priority,
        canonicalJson(version.scope), canonicalJson(version.definitionOfDone), canonicalJson(version.acceptanceCriteria), contentHash, createdAt);
    const goal = db.prepare(`INSERT INTO execution_task_version_goals(project_id, task_id, task_version_id, goal_id, relation_type)
      VALUES (?, ?, ?, ?, ?)`);
    for (const link of version.goalLinks ?? []) goal.run(projectId, taskId, versionId, link.goalId, link.relation);
    const requirement = db.prepare(`INSERT INTO execution_task_version_requirements(project_id, task_id, task_version_id, requirement_reference_id, relation_type)
      VALUES (?, ?, ?, ?, ?)`);
    for (const link of version.requirementLinks ?? []) requirement.run(projectId, taskId, versionId, link.requirementReferenceId, link.relation);
  }

  private mapTask(db: Database.Database, row: Record<string, unknown>): TaskRecord {
    const version = this.mapTaskVersion(db, { ...row, id: row.currentVersionId, taskId: row.id });
    return { ...version, id: String(row.id), projectId: String(row.projectId), status: row.status as TaskStatus,
      currentVersionId: String(row.currentVersionId), aggregateVersion: Number(row.aggregateVersion),
      createdAt: String(row.taskCreatedAt), updatedAt: String(row.updatedAt) };
  }

  private mapTaskVersion(db: Database.Database, row: Record<string, unknown>): TaskVersionRecord {
    const taskId = String(row.taskId); const versionId = String(row.id);
    const goalLinks = db.prepare(`SELECT goal_id AS goalId, relation_type AS relation FROM execution_task_version_goals
      WHERE task_id=? AND task_version_id=? ORDER BY goal_id, relation_type`).all(taskId, versionId) as Array<Record<string, unknown>>;
    const requirementLinks = db.prepare(`SELECT requirement_reference_id AS requirementReferenceId, relation_type AS relation
      FROM execution_task_version_requirements WHERE task_id=? AND task_version_id=? ORDER BY requirement_reference_id, relation_type`).all(taskId, versionId) as Array<Record<string, unknown>>;
    const version = { id: versionId, taskId, versionNo: Number(row.versionNo), title: String(row.title),
      description: String(row.description), workType: row.workType as TaskWorkType, priority: row.priority as TaskPriority,
      scope: parseJson(String(row.scopeJson)), definitionOfDone: parseJson(String(row.definitionOfDoneJson)),
      acceptanceCriteria: parseJson(String(row.acceptanceCriteriaJson)), goalLinks: goalLinks.map(link => ({ goalId: String(link.goalId), relation: link.relation as TaskGoalLink['relation'] })),
      requirementLinks: requirementLinks.map(link => ({ requirementReferenceId: String(link.requirementReferenceId), relation: link.relation as TaskRequirementLink['relation'] })),
      contentHash: String(row.contentHash), createdAt: String(row.versionCreatedAt) };
    return version;
  }

  reviseGoal(id: string, expectedVersion: number, version: GoalVersionInput, eventContext?: DomainEventContext): boolean {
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
      const updated = db.prepare(`UPDATE planning_goals SET current_version_id = ?, aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE id = ? AND aggregate_version = ?`).run(nextVersionId, now, id, expectedVersion).changes === 1;
      if (updated && eventContext) appendDomainEvent(db, { ...eventContext, projectId: String(current.projectId),
        aggregateType: 'Goal', aggregateId: id, aggregateVersion: expectedVersion + 1, eventType: 'GoalRefined',
        payload: { schema_version: 1, versionId: nextVersionId, versionNo: nextVersionNo, contentHash } });
      return updated;
    });
  }

  moveGoal(id: string, expectedVersion: number, parentGoalId: string | null): boolean {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Goal version');
    const goal = this.getGoal(id);
    if (!goal || goal.aggregateVersion !== expectedVersion) return false;
    if (parentGoalId !== null) {
      const parent = this.getGoal(parentGoalId);
      if (!parent || parent.projectId !== goal.projectId) throw new Error('Parent Goal must belong to the same Project');
    }
    const all = this.listGoals(goal.projectId);
    const source = all.filter(item => item.parentGoalId === goal.parentGoalId);
    const target = all.filter(item => item.parentGoalId === parentGoalId);
    return this.moveGoalBetweenSiblings({
      id, expectedVersion, parentGoalId,
      sourceGoalIds: source.map(item => item.id), sourceExpectedVersions: Object.fromEntries(source.map(item => [item.id, item.aggregateVersion])),
      targetGoalIds: target.map(item => item.id), targetExpectedVersions: Object.fromEntries(target.map(item => [item.id, item.aggregateVersion]))
    }) === 'moved';
  }

  archiveGoal(id: string, expectedVersion: number, eventContext?: DomainEventContext): boolean {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Goal version');
    return this.core.transaction(db => {
      const current = db.prepare('SELECT project_id, aggregate_version, archived_at FROM planning_goals WHERE id = ?').get(id) as
        { project_id: string; aggregate_version: number; archived_at: string | null } | undefined;
      if (!current || current.archived_at !== null) return false;
      if (current.aggregate_version !== expectedVersion) return false;
      const now = new Date().toISOString();
      const updated = db.prepare(`UPDATE planning_goals SET archived_at = ?, aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE id = ? AND aggregate_version = ? AND archived_at IS NULL`)
        .run(now, now, id, expectedVersion).changes === 1;
      if (updated && eventContext) appendDomainEvent(db, { ...eventContext, projectId: current.project_id,
        aggregateType: 'Goal', aggregateId: id, aggregateVersion: expectedVersion + 1, eventType: 'GoalArchived',
        payload: { schema_version: 1 } });
      return updated;
    });
  }

  moveGoalBetweenSiblings(input: {
    id: string; expectedVersion: number; parentGoalId: string | null;
    sourceGoalIds: string[]; sourceExpectedVersions: Record<string, number>;
    targetGoalIds: string[]; targetExpectedVersions: Record<string, number>;
    eventContext?: DomainEventContext;
  }): 'moved' | 'conflict' | 'not_found' {
    if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1) throw new Error('Invalid expected Goal version');
    return this.core.transaction(db => {
      const row = db.prepare(`SELECT project_id, parent_goal_id, aggregate_version, archived_at
        FROM planning_goals WHERE id = ?`).get(input.id) as
        { project_id: string; parent_goal_id: string | null; aggregate_version: number; archived_at: string | null } | undefined;
      if (!row) return 'not_found';
      if (row.aggregate_version !== input.expectedVersion || row.archived_at !== null) return 'conflict';
      if (row.parent_goal_id === input.parentGoalId) return 'moved';
      if (input.parentGoalId !== null) {
        const parent = db.prepare('SELECT project_id, archived_at FROM planning_goals WHERE id = ?').get(input.parentGoalId) as
          { project_id: string; archived_at: string | null } | undefined;
        if (!parent || parent.project_id !== row.project_id) return 'not_found';
        if (parent.archived_at !== null) throw new Error('Parent Goal is archived');
        const cycle = db.prepare(`WITH RECURSIVE ancestors(id, parent_goal_id) AS (
          SELECT id, parent_goal_id FROM planning_goals WHERE id = ?
          UNION SELECT p.id, p.parent_goal_id FROM planning_goals p JOIN ancestors a ON a.parent_goal_id = p.id
        ) SELECT 1 FROM ancestors WHERE id = ? LIMIT 1`).get(input.parentGoalId, input.id);
        if (cycle) throw new Error('Goal parent change would create a cycle');
      }
      const siblings = (parentId: string | null) => db.prepare(`SELECT id, aggregate_version, sibling_order
        FROM planning_goals WHERE project_id = ? AND parent_goal_id IS ? ORDER BY sibling_order, created_at, id`).all(row.project_id, parentId) as
        Array<{ id: string; aggregate_version: number; sibling_order: number }>;
      const source = siblings(row.parent_goal_id);
      const target = siblings(input.parentGoalId);
      const sameIds = (actual: string[], supplied: string[]) => actual.length === supplied.length && actual.every((id, index) => id === supplied[index]);
      if (!sameIds(source.map(item => item.id), input.sourceGoalIds) || !sameIds(target.map(item => item.id), input.targetGoalIds)) return 'conflict';
      for (const item of [...source, ...target]) {
        const versions = source.some(sourceItem => sourceItem.id === item.id) ? input.sourceExpectedVersions : input.targetExpectedVersions;
        if (versions[item.id] !== item.aggregate_version) return 'conflict';
      }
      if (input.sourceExpectedVersions[input.id] !== input.expectedVersion) return 'conflict';
      const now = new Date().toISOString();
      const update = db.prepare(`UPDATE planning_goals SET parent_goal_id = ?, sibling_order = ?,
        aggregate_version = aggregate_version + 1, updated_at = ? WHERE id = ? AND aggregate_version = ?`);
      for (const [index, item] of source.filter(item => item.id !== input.id).entries()) {
        if (update.run(row.parent_goal_id, index, now, item.id, item.aggregate_version).changes !== 1) return 'conflict';
        if (input.eventContext) appendDomainEvent(db, { ...input.eventContext, projectId: row.project_id,
          aggregateType: 'Goal', aggregateId: item.id, aggregateVersion: item.aggregate_version + 1,
          eventType: 'GoalSiblingOrderChanged', payload: { schema_version: 1, parentGoalId: row.parent_goal_id,
            previousSiblingOrder: item.sibling_order, siblingOrder: index } });
      }
      for (const [index, item] of target.entries()) {
        if (update.run(input.parentGoalId, index, now, item.id, item.aggregate_version).changes !== 1) return 'conflict';
        if (input.eventContext) appendDomainEvent(db, { ...input.eventContext, projectId: row.project_id,
          aggregateType: 'Goal', aggregateId: item.id, aggregateVersion: item.aggregate_version + 1,
          eventType: 'GoalSiblingOrderChanged', payload: { schema_version: 1, parentGoalId: input.parentGoalId,
            previousSiblingOrder: item.sibling_order, siblingOrder: index } });
      }
      if (update.run(input.parentGoalId, target.length, now, input.id, input.expectedVersion).changes !== 1) return 'conflict';
      if (input.eventContext) appendDomainEvent(db, { ...input.eventContext, projectId: row.project_id,
        aggregateType: 'Goal', aggregateId: input.id, aggregateVersion: input.expectedVersion + 1, eventType: 'GoalMoved',
        payload: { schema_version: 1, previousParentGoalId: row.parent_goal_id,
          parentGoalId: input.parentGoalId, siblingOrder: target.length } });
      return 'moved';
    });
  }

  reorderSiblings(input: {
    projectId: string; parentGoalId: string | null; orderedGoalIds: string[]; expectedVersions: Record<string, number>;
    eventContext?: DomainEventContext;
  }): 'updated' | 'unchanged' | 'conflict' {
    return this.core.transaction(db => {
      const current = db.prepare(`SELECT id, aggregate_version, sibling_order FROM planning_goals
        WHERE project_id = ? AND parent_goal_id IS ? ORDER BY sibling_order, created_at, id`).all(input.projectId, input.parentGoalId) as
        Array<{ id: string; aggregate_version: number; sibling_order: number }>;
      if (current.length !== input.orderedGoalIds.length || current.some(item => !input.orderedGoalIds.includes(item.id)) ||
          new Set(input.orderedGoalIds).size !== input.orderedGoalIds.length) return 'conflict';
      if (current.some(item => input.expectedVersions[item.id] !== item.aggregate_version)) return 'conflict';
      const changed = input.orderedGoalIds.some((id, index) => current.find(item => item.id === id)?.sibling_order !== index);
      if (!changed) return 'unchanged';
      const update = db.prepare(`UPDATE planning_goals SET sibling_order = ?, aggregate_version = aggregate_version + 1,
        updated_at = ? WHERE id = ? AND aggregate_version = ?`);
      const now = new Date().toISOString();
      for (const [index, id] of input.orderedGoalIds.entries()) {
        const item = current.find(candidate => candidate.id === id)!;
        if (item.sibling_order === index) continue;
        if (update.run(index, now, id, item.aggregate_version).changes !== 1) return 'conflict';
        if (input.eventContext) appendDomainEvent(db, { ...input.eventContext, projectId: input.projectId,
          aggregateType: 'Goal', aggregateId: id, aggregateVersion: item.aggregate_version + 1,
          eventType: 'GoalSiblingOrderChanged', payload: { schema_version: 1, parentGoalId: input.parentGoalId, siblingOrder: index } });
      }
      return 'updated';
    });
  }

  observeRequirement(input: {
    projectId: string; sourceSystem: string; externalId: string; snapshot: RequirementSnapshotInput; eventContext?: DomainEventContext;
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
        if (input.eventContext) appendDomainEvent(db, { ...input.eventContext, projectId: input.projectId,
          aggregateType: 'RequirementReference', aggregateId: id, aggregateVersion: 1,
          eventType: 'RequirementReferenceCreated', payload: { schema_version: 1, sourceSystem, externalId } });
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
      if (input.eventContext) appendDomainEvent(db, { ...input.eventContext, projectId: input.projectId,
        aggregateType: 'RequirementSnapshot', aggregateId: id, aggregateVersion: 1,
        eventType: 'RequirementObserved', occurredAt: observedAt,
        payload: { schema_version: 1, requirementReferenceId: reference.id, sourceVersion: snapshot.sourceVersion, payloadHash } });
      return { id, requirementReferenceId: reference.id, ...snapshot, payloadHash, observedAt };
    });
  }

  createRequirementReference(projectId: string, sourceSystem: string, externalId: string, metadata: JsonObject,
    eventContext?: DomainEventContext): RequirementReferenceRecord {
    validateText(sourceSystem, 'Requirement source system');
    validateText(externalId, 'Requirement external ID');
    validateJsonObject(metadata, 'Requirement metadata');
    const normalizedSystem = sourceSystem.trim().toLowerCase();
    const normalizedExternalId = externalId.trim();
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.core.transaction(db => {
      db.prepare(`INSERT INTO planning_requirement_references
        (id, project_id, source_system, external_id, metadata_json, aggregate_version, created_at)
        VALUES (?, ?, ?, ?, ?, 1, ?)`)
        .run(id, projectId, normalizedSystem, normalizedExternalId, canonicalJson(metadata), createdAt);
      if (eventContext) appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'RequirementReference',
        aggregateId: id, aggregateVersion: 1, eventType: 'RequirementReferenceCreated',
        payload: { schema_version: 1, sourceSystem: normalizedSystem, externalId: normalizedExternalId } });
    });
    return this.getRequirementReference(projectId, id)!;
  }

  listRequirementSnapshots(projectId: string, sourceSystem: string, externalId: string): RequirementSnapshotRecord[] {
    const rows = this.core.read(db => db.prepare(`SELECT s.* FROM planning_requirement_snapshots s
      JOIN planning_requirement_references r ON r.id = s.requirement_reference_id
      WHERE r.project_id = ? AND r.source_system = ? AND r.external_id = ? ORDER BY s.observed_at, s.id`)
      .all(projectId, sourceSystem.trim().toLowerCase(), externalId.trim())) as Array<Record<string, unknown>>;
    return rows.map(row => this.mapRequirementSnapshot(row));
  }

  getRequirementReference(projectId: string, id: string): RequirementReferenceRecord | null {
    const row = this.core.read(db => db.prepare(`SELECT id, project_id AS projectId, source_system AS sourceSystem,
      external_id AS externalId, metadata_json AS metadataJson, aggregate_version AS aggregateVersion,
      created_at AS createdAt FROM planning_requirement_references WHERE project_id = ? AND id = ?`).get(projectId, id)) as
      Record<string, unknown> | undefined;
    return row ? mapRequirementReference(row) : null;
  }

  listRequirementReferences(projectId: string): RequirementReferenceRecord[] {
    return this.core.read(db => db.prepare(`SELECT id, project_id AS projectId, source_system AS sourceSystem,
      external_id AS externalId, metadata_json AS metadataJson, aggregate_version AS aggregateVersion,
      created_at AS createdAt FROM planning_requirement_references WHERE project_id = ?
      ORDER BY source_system, external_id, id`).all(projectId).map(row => mapRequirementReference(row as Record<string, unknown>)));
  }

  updateRequirementMetadata(projectId: string, id: string, expectedVersion: number, metadata: JsonObject,
    eventContext?: DomainEventContext):
    { status: 'not_found' | 'conflict' | 'unchanged' | 'updated'; reference?: RequirementReferenceRecord } {
    validateJsonObject(metadata, 'Requirement metadata');
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid expected Requirement version');
    return this.core.transaction(db => {
      const current = db.prepare(`SELECT id, project_id AS projectId, source_system AS sourceSystem,
        external_id AS externalId, metadata_json AS metadataJson, aggregate_version AS aggregateVersion,
        created_at AS createdAt FROM planning_requirement_references WHERE project_id = ? AND id = ?`)
        .get(projectId, id) as Record<string, unknown> | undefined;
      if (!current) return { status: 'not_found' };
      if (Number(current.aggregateVersion) !== expectedVersion) return { status: 'conflict' };
      if (canonicalJson(parseJson(String(current.metadataJson))) === canonicalJson(metadata)) {
        return { status: 'unchanged', reference: mapRequirementReference(current) };
      }
      const result = db.prepare(`UPDATE planning_requirement_references SET metadata_json = ?,
        aggregate_version = aggregate_version + 1 WHERE project_id = ? AND id = ? AND aggregate_version = ?`)
        .run(canonicalJson(metadata), projectId, id, expectedVersion);
      if (result.changes !== 1) return { status: 'conflict' };
      const updated = db.prepare(`SELECT id, project_id AS projectId, source_system AS sourceSystem,
        external_id AS externalId, metadata_json AS metadataJson, aggregate_version AS aggregateVersion,
        created_at AS createdAt FROM planning_requirement_references WHERE project_id = ? AND id = ?`).get(projectId, id) as Record<string, unknown>;
      if (eventContext) appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'RequirementReference',
        aggregateId: id, aggregateVersion: expectedVersion + 1, eventType: 'RequirementReferenceMetadataUpdated',
        payload: { schema_version: 1, metadata: parseJson(String(updated.metadataJson)) } });
      return { status: 'updated', reference: mapRequirementReference(updated) };
    });
  }

  listRequirementSnapshotsForReference(projectId: string, referenceId: string): RequirementSnapshotRecord[] {
    const rows = this.core.read(db => db.prepare(`SELECT s.* FROM planning_requirement_snapshots s
      JOIN planning_requirement_references r ON r.id = s.requirement_reference_id
      WHERE r.project_id = ? AND r.id = ? ORDER BY s.observed_at, s.id`).all(projectId, referenceId)) as Array<Record<string, unknown>>;
    return rows.map(row => this.mapRequirementSnapshot(row));
  }

  linkGoalRequirement(goalId: string, requirementReferenceId: string, relation: GoalRequirementRelation, eventContext?: DomainEventContext): void {
    if (!relations.has(relation)) throw new Error('Invalid Goal-Requirement relation type');
    this.core.transaction(db => {
      const goal = db.prepare('SELECT project_id FROM planning_goals WHERE id = ?').get(goalId) as { project_id: string } | undefined;
      const reference = db.prepare('SELECT project_id FROM planning_requirement_references WHERE id = ?').get(requirementReferenceId) as { project_id: string } | undefined;
      if (!goal || !reference || goal.project_id !== reference.project_id) throw new Error('Goal and Requirement Reference must belong to the same Project');
      const id = randomUUID();
      db.prepare(`INSERT INTO planning_goal_requirements (id, project_id, goal_id, requirement_reference_id, relation_type, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`).run(id, goal.project_id, goalId, requirementReferenceId, relation, new Date().toISOString());
      if (eventContext) appendDomainEvent(db, { ...eventContext, projectId: String(goal.project_id),
        aggregateType: 'GoalRequirementLink', aggregateId: id, aggregateVersion: 1, eventType: 'GoalRequirementLinked',
        payload: { schema_version: 1, goalId, requirementReferenceId, relation } });
    });
  }

  unlinkGoalRequirement(projectId: string, goalId: string, requirementReferenceId: string, relation: GoalRequirementRelation,
    eventContext?: DomainEventContext): boolean {
    if (!relations.has(relation)) throw new Error('Invalid Goal-Requirement relation type');
    return this.core.transaction(db => {
      const current = db.prepare(`SELECT id FROM planning_goal_requirements
        WHERE project_id = ? AND goal_id = ? AND requirement_reference_id = ? AND relation_type = ?`)
        .get(projectId, goalId, requirementReferenceId, relation) as { id: string } | undefined;
      if (!current) return false;
      const removed = db.prepare(`DELETE FROM planning_goal_requirements
        WHERE project_id = ? AND goal_id = ? AND requirement_reference_id = ? AND relation_type = ?`)
        .run(projectId, goalId, requirementReferenceId, relation).changes === 1;
      if (removed && eventContext) appendDomainEvent(db, { ...eventContext, projectId, aggregateType: 'GoalRequirementLink',
        aggregateId: current.id, aggregateVersion: 2, eventType: 'GoalRequirementUnlinked',
        payload: { schema_version: 1, goalId, requirementReferenceId, relation } });
      return removed;
    });
  }

  listGoalRequirementLinks(projectId: string, goalId: string): GoalRequirementLinkRecord[] {
    const rows = this.core.read(db => db.prepare(`SELECT id, project_id AS projectId, goal_id AS goalId,
      requirement_reference_id AS requirementReferenceId, relation_type AS relationType, created_at AS createdAt
      FROM planning_goal_requirements WHERE project_id = ? AND goal_id = ? ORDER BY created_at, id`).all(projectId, goalId)) as
      Array<Record<string, unknown>>;
    return rows.map(mapGoalRequirement);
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
