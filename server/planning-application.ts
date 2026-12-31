import { applicabilityAuthority } from './applicability-trust.js';
import { issueEvidenceProof } from './evidence-trust.js';
import { randomUUID } from 'node:crypto';
import type { ProjectRepository } from './core-database.js';
import { DomainEventPersistenceError, type DomainEventContext, type DomainEventPage, type DomainEventQuery } from './domain-events.js';
import {
  PlanningRepository,
  isTaskStatus,
  type GoalKind,
  type GoalDependencyType,
  type GoalMaturity,
  type GoalRecord,
  type GoalDependencyGraph,
  type GoalRequirementRelation,
  type GoalVersionInput,
  type JsonObject,
  type RequirementLifecycle,
  type RequirementReferenceRecord,
  type RequirementSnapshotInput,
  type RequirementVerification,
  type TaskRecord,
  type TaskProgressState,
  type TaskDependencyCondition,
  type TaskDependencyRecord,
  type TaskStatus,
  type TaskVersionInput,
  type VisionRecord
} from './planning-repository.js';
import {
  EvidenceRegistryRepository,
  type ArtifactObservationInput,
  type ArtifactReferenceInput,
  type EvidencePage,
  type EvidenceQuery,
  type EvidenceRecord,
  type EvidenceVersionPage,
  type EvidenceVersionInput
} from './evidence-registry.js';
import {
  AcceptanceEngineRepository,
  type AcceptanceDecisionInput,
  type AcceptanceEvaluationInput
} from './acceptance-engine.js';

export type PlanningPermission =
  | 'vision:read' | 'vision:write' | 'goal:read' | 'goal:write' | 'requirement:read' | 'requirement:write' | 'event:read'
  | 'task:read' | 'task:write'
  | 'intervention:read' | 'intervention:write'
  | 'membership:read' | 'membership:manage'
  | 'run:read' | 'run:write' | 'run:observe'
  | 'evidence:read' | 'evidence:write' | 'evidence:verify'
  | 'acceptance:read' | 'acceptance:evaluate' | 'acceptance:decide'
  | 'project:read' | 'project:create' | 'project:write' | 'project:delete' | 'project:repository:bind'
  | 'workspace:read' | 'maef:read'
  | 'agent:read' | 'agent:create' | 'agent:write' | 'agent:start' | 'agent:stop' | 'agent:delegate'
  | 'resource:read' | 'resource:write' | 'resource:delete'
  | 'delegation:read' | 'delegation:create' | 'delegation:execute' | 'delegation:cancel';

export interface ProjectContext {
  principalId: string;
  principalKind?: import('./principal-contract.js').PrincipalKind;
  projectId: string;
  correlationId?: string;
  causationId?: string | null;
}

export interface PlanningAuthorization {
  assertAllowed(context: ProjectContext, permission: PlanningPermission): void;
}

export class PlanningError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) {
    super(message);
    this.name = 'PlanningError';
  }
}

function fail(code: string, status: number, message: string): never {
  throw new PlanningError(code, status, message);
}

function object(value: unknown, field: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_INPUT', 400, `${field} must be an object`);
}

function text(value: unknown, field: string, max = 200): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail('INVALID_INPUT', 400, `${field} is invalid`);
}

function version(value: unknown): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) fail('INVALID_INPUT', 400, 'expectedVersion must be a positive integer');
}

function jsonObject(value: unknown, field: string): asserts value is JsonObject {
  object(value, field);
  if (value.schema_version !== 1) fail('INVALID_INPUT', 400, `${field}.schema_version must be 1`);
  let encoded: string;
  try { encoded = JSON.stringify(value); } catch { fail('INVALID_INPUT', 400, `${field} must be JSON serializable`); }
  if (encoded.length > 32_000) fail('INVALID_INPUT', 400, `${field} exceeds the size limit`);
}

function mapRepositoryError(error: unknown): never {
  if (error instanceof DomainEventPersistenceError) fail('INTERNAL_ERROR', 500, 'Business change could not be recorded');
  const message = error instanceof Error ? error.message : '';
  const code = (error as { code?: string } | null)?.code ?? '';
  if (/UNIQUE|constraint/i.test(code) || /already exists|conflicts with an existing/i.test(message)) {
    fail('CONFLICT', 409, 'The operation conflicts with existing project data');
  }
  if (/same Project|same project|belong to the same/i.test(message)) fail('NOT_FOUND', 404, 'Project resource not found');
  if (/not found/i.test(message)) fail('NOT_FOUND', 404, 'Planning resource not found');
  if (/cycle|archived|transition|stale|idempotency|request key|dependency|queueing|already revoked|Acceptance requires trusted|Task completion requires/i.test(message)) fail('CONFLICT', 409, 'The operation conflicts with the current planning state');
  if (/required|invalid|must be|expected|non-empty|IDs must/i.test(message)) fail('INVALID_INPUT', 400, 'Planning input is invalid');
  throw error;
}

export abstract class PlanningService {
  constructor(protected readonly projects: ProjectRepository, protected readonly planning: PlanningRepository,
    protected readonly authorization: PlanningAuthorization) {}

  protected context(context: ProjectContext, permission: PlanningPermission): void {
    if (!context || typeof context.principalId !== 'string' || !context.principalId.trim() ||
        typeof context.projectId !== 'string' || !context.projectId.trim()) fail('UNAUTHENTICATED', 401, 'Trusted project context is required');
    this.authorization.assertAllowed(context, permission);
    if (!this.projects.get(context.projectId)) fail('NOT_FOUND', 404, 'Project not found');
  }

  protected vision(context: ProjectContext, id: string, write = false): VisionRecord {
    this.context(context, write ? 'vision:write' : 'vision:read');
    text(id, 'visionId', 100);
    const record = this.planning.getVision(id);
    if (!record || record.projectId !== context.projectId) fail('NOT_FOUND', 404, 'Vision not found');
    return record;
  }

  protected goal(context: ProjectContext, id: string, write = false): GoalRecord {
    this.context(context, write ? 'goal:write' : 'goal:read');
    text(id, 'goalId', 100);
    const record = this.planning.getGoal(id);
    if (!record || record.projectId !== context.projectId) fail('NOT_FOUND', 404, 'Goal not found');
    return record;
  }

  protected requirement(context: ProjectContext, id: string, write = false): RequirementReferenceRecord {
    this.context(context, write ? 'requirement:write' : 'requirement:read');
    text(id, 'requirementId', 100);
    const record = this.planning.getRequirementReference(context.projectId, id);
    if (!record) fail('NOT_FOUND', 404, 'Requirement Reference not found');
    return record;
  }

  protected eventContext(context: ProjectContext): DomainEventContext {
    return { actor: { type: 'principal', id: context.principalId },
      correlationId: context.correlationId ?? randomUUID(), causationId: context.causationId ?? null };
  }
}

function eventQuery(query: DomainEventQuery): DomainEventQuery {
  const offset = query.offset ?? 0;
  const limit = query.limit ?? 50;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 100) fail('INVALID_INPUT', 400, 'Event pagination is invalid');
  for (const [field, value] of [['eventType', query.eventType], ['aggregateType', query.aggregateType], ['aggregateId', query.aggregateId], ['taskId', query.taskId], ['requirementId', query.requirementId], ['runId', query.runId]] as const) {
    if (value !== undefined) text(value, field, 160);
  }
  return { ...query, offset, limit };
}

export class DomainEventService extends PlanningService {
  projectActivity(context: ProjectContext, query: DomainEventQuery = {}): DomainEventPage {
    this.context(context, 'event:read');
    return this.planning.listDomainEvents(context.projectId, eventQuery(query));
  }

  aggregateHistory(context: ProjectContext, aggregateType: string, aggregateId: string,
    query: DomainEventQuery = {}): DomainEventPage {
    this.context(context, 'event:read');
    text(aggregateType, 'aggregateType', 160); text(aggregateId, 'aggregateId', 160);
    return this.planning.listAggregateEvents(context.projectId, aggregateType, aggregateId, eventQuery(query));
  }
}

export class EvidenceRegistryService extends PlanningService {
  constructor(projects: ProjectRepository, planning: PlanningRepository, authorization: PlanningAuthorization,
    private readonly evidence: EvidenceRegistryRepository) {
    super(projects, planning, authorization);
  }

  registerArtifact(context: ProjectContext, input: ArtifactReferenceInput) {
    this.context(context, 'evidence:write');
    try { return this.evidence.registerArtifact(context.projectId, input, this.eventContext(context)); }
    catch (error) { return mapRepositoryError(error); }
  }

  observeArtifact(context: ProjectContext, id: string, input: ArtifactObservationInput) {
    this.context(context, 'evidence:verify'); text(id, 'artifactId', 100);
    try {
      const result = this.evidence.recordArtifactObservation(context.projectId, id, context.principalId, input, this.eventContext(context));
      if (!result) fail('NOT_FOUND', 404, 'Artifact Reference not found');
      return result;
    } catch (error) { return mapRepositoryError(error); }
  }

  artifact(context: ProjectContext, id: string, offset = 0, limit = 20) {
    this.context(context, 'evidence:read'); text(id, 'artifactId', 100);
    const result = this.evidence.getArtifact(context.projectId, id, offset, limit);
    if (!result) fail('NOT_FOUND', 404, 'Artifact Reference not found');
    return result;
  }

  artifacts(context: ProjectContext, offset = 0, limit = 50) {
    this.context(context, 'evidence:read');
    try { return this.evidence.listArtifacts(context.projectId, offset, limit); }
    catch (error) { return mapRepositoryError(error); }
  }

  create(context: ProjectContext, input: EvidenceVersionInput): EvidenceRecord {
    this.context(context, 'evidence:write');
    try { return this.evidence.createEvidence(context.projectId, input, this.eventContext(context)); }
    catch (error) { return mapRepositoryError(error); }
  }

  verify(context: ProjectContext, id: string, expectedVersion: number,
    status: 'verified' | 'rejected' | 'disputed' | 'expired', method: string, result: string, observedAt: string): EvidenceRecord {
    this.context(context, 'evidence:verify'); text(id, 'evidenceId', 100); version(expectedVersion);
    if (status === 'verified' || method.startsWith('aecc-provider-')) {
      fail('FORBIDDEN', 403, 'Verified Evidence requires a trusted verifier or explicit human attestation');
    }
    try {
      const record = this.evidence.verifyEvidence(context.projectId, id, expectedVersion, status,
        context.principalId, method, result, observedAt, this.eventContext(context));
      if (!record) fail('CONFLICT', 409, 'Evidence version is stale or unavailable');
      return record;
    } catch (error) { return mapRepositoryError(error); }
  }

  attest(context: ProjectContext, id: string, input: { expectedVersion: number; contentHash: string;
    goalId: string; goalVersion: number; basis: string; confirm: boolean }): EvidenceRecord {
    this.context(context, 'evidence:verify'); text(id, 'evidenceId', 100);
    if (context.principalKind !== 'human_user' || input.confirm !== true) {
      fail('FORBIDDEN', 403, 'Explicit authenticated human confirmation is required');
    }
    version(input.expectedVersion); version(input.goalVersion); text(input.goalId, 'goalId', 100);
    text(input.basis, 'attestation basis', 2000);
    const current = this.evidence.getEvidence(context.projectId, id)?.current;
    if (!current) fail('NOT_FOUND', 404, 'Evidence not found');
    const original = this.evidence.evidenceVersions(context.projectId, id, 0, 1).versions[0];
    if (!original?.createdBy || original.createdBy === context.principalId) {
      fail('FORBIDDEN', 403, 'Evidence creator cannot attest their own Evidence');
    }
    if (current.versionNo !== input.expectedVersion || current.contentHash !== input.contentHash) {
      fail('CONFLICT', 409, 'Evidence version or content is stale');
    }
    if (current.sources.some(s => s.sourceKind === 'other' || s.sourceKind === 'provider' || !s.sourceVersion) ||
        !current.subjects.some(s => s.subjectType === 'goal_version' && s.subjectId === input.goalId &&
          s.subjectVersion === String(input.goalVersion))) {
      fail('FORBIDDEN', 403, 'Human attestation requires versioned known sources and the exact Goal Version');
    }
    const scope = `goal:${input.goalId}:version:${input.goalVersion}`;
    const proof = issueEvidenceProof({ projectId: context.projectId, evidenceId: id, version: input.expectedVersion,
      contentHash: input.contentHash, kind: 'human', verifierId: context.principalId, scope, basis: input.basis });
    try {
      const record = this.evidence.verifyEvidence(context.projectId, id, input.expectedVersion, 'verified',
        context.principalId, 'human-attestation-v1', input.basis, new Date().toISOString(), this.eventContext(context), proof);
      if (!record) fail('CONFLICT', 409, 'Evidence version is stale');
      return record;
    } catch (error) { return mapRepositoryError(error); }
  }

  get(context: ProjectContext, id: string): EvidenceRecord {
    this.context(context, 'evidence:read'); text(id, 'evidenceId', 100);
    const record = this.evidence.getEvidence(context.projectId, id);
    if (!record) fail('NOT_FOUND', 404, 'Evidence not found');
    return record;
  }

  versions(context: ProjectContext, id: string, offset = 0, limit = 50): EvidenceVersionPage {
    this.context(context, 'evidence:read'); text(id, 'evidenceId', 100);
    if (!this.evidence.getEvidence(context.projectId, id)) fail('NOT_FOUND', 404, 'Evidence not found');
    try { return this.evidence.evidenceVersions(context.projectId, id, offset, limit); }
    catch (error) { return mapRepositoryError(error); }
  }

  list(context: ProjectContext, query: EvidenceQuery = {}): EvidencePage {
    this.context(context, 'evidence:read');
    try { return this.evidence.listEvidence(context.projectId, query); }
    catch (error) { return mapRepositoryError(error); }
  }
}

export class AcceptanceEngineService extends PlanningService {
  constructor(projects: ProjectRepository, planning: PlanningRepository, authorization: PlanningAuthorization,
    private readonly acceptance: AcceptanceEngineRepository) {
    super(projects, planning, authorization);
  }

  ensureSnapshot(context: ProjectContext, goalId: string, goalVersionNo: number) {
    this.context(context, 'acceptance:evaluate'); text(goalId, 'goalId', 100);
    if (!Number.isSafeInteger(goalVersionNo) || goalVersionNo < 1) fail('INVALID_INPUT', 400, 'Goal Version is invalid');
    try { return this.acceptance.ensureCriteriaSnapshot(context.projectId, goalId, goalVersionNo, this.eventContext(context)); }
    catch (error) { return mapRepositoryError(error); }
  }

  snapshot(context: ProjectContext, goalId: string, goalVersionNo: number) {
    this.context(context, 'acceptance:read'); text(goalId, 'goalId', 100);
    if (!Number.isSafeInteger(goalVersionNo) || goalVersionNo < 1) fail('INVALID_INPUT', 400, 'Goal Version is invalid');
    const snapshot = this.acceptance.getCriteriaSnapshot(context.projectId, goalId, goalVersionNo);
    if (!snapshot) fail('NOT_FOUND', 404, 'Acceptance Criteria Snapshot not found');
    return snapshot;
  }

  evaluate(context: ProjectContext, input: AcceptanceEvaluationInput) {
    this.context(context, 'acceptance:evaluate');
    const hasException = input.results.some(criterion => criterion.outcome === 'not_applicable');
    if (hasException) this.context(context, 'acceptance:decide');
    const authority = hasException ? applicabilityAuthority(context.projectId, context.principalId, 'approve') : undefined;
    try { return this.acceptance.createEvaluation(context.projectId, input, this.eventContext(context), authority); }
    catch (error) { return mapRepositoryError(error); }
  }

  evaluation(context: ProjectContext, goalId: string, goalVersionNo: number, id: string) {
    this.context(context, 'acceptance:read'); text(goalId, 'goalId', 100); text(id, 'evaluationId', 100);
    if (!Number.isSafeInteger(goalVersionNo) || goalVersionNo < 1) fail('INVALID_INPUT', 400, 'Goal Version is invalid');
    const record = this.acceptance.getEvaluation(context.projectId, id);
    if (!record || record.goalId !== goalId || record.goalVersionNo !== goalVersionNo) fail('NOT_FOUND', 404, 'Acceptance Evaluation not found');
    return record;
  }

  evaluations(context: ProjectContext, goalId: string, goalVersionNo: number, offset = 0, limit = 50) {
    this.context(context, 'acceptance:read'); text(goalId, 'goalId', 100);
    if (!Number.isSafeInteger(goalVersionNo) || goalVersionNo < 1) fail('INVALID_INPUT', 400, 'Goal Version is invalid');
    try { return this.acceptance.listEvaluations(context.projectId, goalId, goalVersionNo, offset, limit); }
    catch (error) { return mapRepositoryError(error); }
  }

  revokeApplicability(context: ProjectContext, goalId: string, goalVersionNo: number, evaluationId: string, criterionId: string, reason: string) {
    this.context(context, 'acceptance:decide');
    const authority = applicabilityAuthority(context.projectId, context.principalId, 'revoke');
    try {
      return this.acceptance.revokeApplicability(context.projectId, goalId, goalVersionNo, evaluationId, criterionId,
        reason, this.eventContext(context), authority);
    } catch (error) { return mapRepositoryError(error); }
  }

  decide(context: ProjectContext, input: AcceptanceDecisionInput) {
    this.context(context, 'acceptance:decide');
    if (!Number.isSafeInteger(input.expectedDecisionVersion) || input.expectedDecisionVersion < 0) {
      fail('INVALID_INPUT', 400, 'Expected decision version is invalid');
    }
    try {
      const record = this.acceptance.createAcceptanceDecision(context.projectId, input, this.eventContext(context));
      if (!record) fail('CONFLICT', 409, 'Acceptance decision version is stale or unavailable');
      return record;
    } catch (error) { return mapRepositoryError(error); }
  }

  currentDecision(context: ProjectContext, goalId: string, goalVersionNo: number) {
    this.context(context, 'acceptance:read'); text(goalId, 'goalId', 100);
    if (!Number.isSafeInteger(goalVersionNo) || goalVersionNo < 1) fail('INVALID_INPUT', 400, 'Goal Version is invalid');
    return this.acceptance.getCurrentAcceptanceDecision(context.projectId, goalId, goalVersionNo);
  }

  decisions(context: ProjectContext, goalId: string, goalVersionNo: number, offset = 0, limit = 50) {
    this.context(context, 'acceptance:read'); text(goalId, 'goalId', 100);
    if (!Number.isSafeInteger(goalVersionNo) || goalVersionNo < 1) fail('INVALID_INPUT', 400, 'Goal Version is invalid');
    try { return this.acceptance.listAcceptanceDecisions(context.projectId, goalId, goalVersionNo, offset, limit); }
    catch (error) { return mapRepositoryError(error); }
  }
}

export class VisionService extends PlanningService {
  create(context: ProjectContext, input: { content: JsonObject; status?: 'candidate' | 'approved_main'; sourceRef?: string | null }): VisionRecord {
    this.context(context, 'vision:write');
    jsonObject(input?.content, 'content');
    if (input.status !== undefined && !['candidate', 'approved_main'].includes(input.status)) fail('INVALID_INPUT', 400, 'Vision status is invalid');
    if (input.sourceRef !== undefined && input.sourceRef !== null) text(input.sourceRef, 'sourceRef', 1000);
    try { return this.planning.createVision(context.projectId, input.content, input.status, input.sourceRef ?? null, this.eventContext(context)); }
    catch (error) { return mapRepositoryError(error); }
  }

  get(context: ProjectContext, id: string): VisionRecord { return this.vision(context, id); }
  list(context: ProjectContext): VisionRecord[] { this.context(context, 'vision:read'); return this.planning.listVisions(context.projectId); }

  revise(context: ProjectContext, id: string, expectedVersion: number, content: JsonObject, sourceRef: string | null = null): VisionRecord {
    const current = this.vision(context, id, true); version(expectedVersion); jsonObject(content, 'content');
    if (current.status === 'archived') fail('CONFLICT', 409, 'Archived Vision cannot be revised');
    try {
      if (!this.planning.reviseVision(id, expectedVersion, content, sourceRef, this.eventContext(context))) fail('CONFLICT', 409, 'Vision version conflict');
      return this.planning.getVision(id)!;
    } catch (error) { return mapRepositoryError(error); }
  }

  archive(context: ProjectContext, id: string, expectedVersion: number): VisionRecord {
    const current = this.vision(context, id, true); version(expectedVersion);
    if (current.status === 'archived') return current;
    if (current.status === 'approved_main') fail('CONFLICT', 409, 'Approve another Vision before archiving the current main Vision');
    if (!this.planning.setVisionStatus(id, expectedVersion, 'archived', this.eventContext(context))) fail('CONFLICT', 409, 'Vision version conflict');
    return this.planning.getVision(id)!;
  }

  approveMain(context: ProjectContext, id: string, expectedVersion: number): VisionRecord {
    this.vision(context, id, true); version(expectedVersion);
    if (!this.planning.approveMainVision(id, expectedVersion, this.eventContext(context))) fail('CONFLICT', 409, 'Vision version conflict');
    return this.planning.getVision(id)!;
  }

  versions(context: ProjectContext, id: string) { this.vision(context, id); return this.planning.listVisionVersions(id); }
}

export interface CreateGoalInput {
  visionId?: string | null;
  parentGoalId?: string | null;
  kind: GoalKind;
  maturity?: GoalMaturity;
  executionStatus?: GoalRecord['executionStatus'];
  version: GoalVersionInput;
}

export class GoalService extends PlanningService {
  create(context: ProjectContext, input: CreateGoalInput): GoalRecord {
    this.context(context, 'goal:write');
    object(input, 'goal'); object(input.version, 'version');
    if (input.visionId) this.vision(context, input.visionId);
    if (input.parentGoalId) this.goal(context, input.parentGoalId);
    try { return this.planning.createGoal({ ...input, projectId: context.projectId, eventContext: this.eventContext(context) }); }
    catch (error) { return mapRepositoryError(error); }
  }

  get(context: ProjectContext, id: string): GoalRecord { return this.goal(context, id); }
  list(context: ProjectContext): GoalRecord[] { this.context(context, 'goal:read'); return this.planning.listGoals(context.projectId); }

  revise(context: ProjectContext, id: string, expectedVersion: number, input: GoalVersionInput): GoalRecord {
    const current = this.goal(context, id, true); version(expectedVersion); object(input, 'version');
    if (current.archivedAt !== null) fail('CONFLICT', 409, 'Archived Goal cannot be revised');
    try {
      if (!this.planning.reviseGoal(id, expectedVersion, input, this.eventContext(context))) fail('CONFLICT', 409, 'Goal version conflict');
      return this.planning.getGoal(id)!;
    } catch (error) { return mapRepositoryError(error); }
  }

  archive(context: ProjectContext, id: string, expectedVersion: number): GoalRecord {
    const current = this.goal(context, id, true); version(expectedVersion);
    if (current.archivedAt !== null) return current;
    if (!this.planning.archiveGoal(id, expectedVersion, this.eventContext(context))) fail('CONFLICT', 409, 'Goal version conflict');
    return this.planning.getGoal(id)!;
  }

  versions(context: ProjectContext, id: string) { this.goal(context, id); return this.planning.listGoalVersions(id); }
}

export class TaskService extends PlanningService {
  private task(context: ProjectContext, id: string, write = false): TaskRecord {
    this.context(context, write ? 'task:write' : 'task:read'); text(id, 'taskId', 100);
    const record = this.planning.getTask(context.projectId, id);
    if (!record) fail('NOT_FOUND', 404, 'Task not found');
    return record;
  }

  private validateVersion(context: ProjectContext, input: TaskVersionInput): void {
    object(input, 'task version'); text(input.title, 'task title');
    if (typeof input.description !== 'string' || input.description.length > 20_000) fail('INVALID_INPUT', 400, 'task description is invalid');
    jsonObject(input.scope, 'scope'); jsonObject(input.definitionOfDone, 'definitionOfDone'); jsonObject(input.acceptanceCriteria, 'acceptanceCriteria');
    if (input.goalLinks !== undefined) {
      if (!Array.isArray(input.goalLinks) || input.goalLinks.length > 100) fail('INVALID_INPUT', 400, 'goalLinks is invalid');
      for (const link of input.goalLinks) { object(link, 'goal link'); this.goal(context, link.goalId); }
    }
    if (input.requirementLinks !== undefined) {
      if (!Array.isArray(input.requirementLinks) || input.requirementLinks.length > 100) fail('INVALID_INPUT', 400, 'requirementLinks is invalid');
      for (const link of input.requirementLinks) { object(link, 'requirement link'); this.requirement(context, link.requirementReferenceId); }
    }
  }

  create(context: ProjectContext, input: TaskVersionInput): TaskRecord {
    this.context(context, 'task:write'); this.validateVersion(context, input);
    try { return this.planning.createTask(context.projectId, input, this.eventContext(context)); }
    catch (error) { return mapRepositoryError(error); }
  }

  get(context: ProjectContext, id: string): TaskRecord { return this.task(context, id); }
  list(context: ProjectContext, offset = 0, limit = 50, status?: string) {
    this.context(context, 'task:read');
    if (status !== undefined && !isTaskStatus(status)) fail('INVALID_INPUT', 400, 'Task status filter is invalid');
    try { return this.planning.listTasks(context.projectId, offset, limit, status); }
    catch (error) { return mapRepositoryError(error); }
  }

  revise(context: ProjectContext, id: string, expectedVersion: number, input: TaskVersionInput): TaskRecord {
    this.task(context, id, true); version(expectedVersion); this.validateVersion(context, input);
    try {
      if (!this.planning.reviseTask(context.projectId, id, expectedVersion, input, this.eventContext(context))) fail('CONFLICT', 409, 'Task version conflict');
      return this.planning.getTask(context.projectId, id)!;
    } catch (error) { return mapRepositoryError(error); }
  }

  complete(context: ProjectContext, id: string, expectedVersion: number, decisionId: string,
    criterionEvidence: Array<{criterionId: string; evidenceId: string; versionNo: number}>, reason: string) {
    this.task(context,id,true); this.context(context,'acceptance:decide'); this.context(context,'evidence:read');
    version(expectedVersion);
    try {
      const result=this.planning.completeTask(context.projectId,id,expectedVersion,decisionId,criterionEvidence,reason,this.eventContext(context));
      if (!result) fail('CONFLICT',409,'Task version is stale');
      return result;
    } catch(error) { return mapRepositoryError(error); }
  }

  changeStatus(context: ProjectContext, id: string, expectedVersion: number, status: TaskStatus, reason: string): TaskRecord {
    this.task(context, id, true); version(expectedVersion);
    try {
      if (!this.planning.changeTaskStatus(context.projectId, id, expectedVersion, status, reason, this.eventContext(context))) fail('CONFLICT', 409, 'Task version conflict');
      return this.planning.getTask(context.projectId, id)!;
    } catch (error) { return mapRepositoryError(error); }
  }

  versions(context: ProjectContext, id: string) { this.task(context, id); return this.planning.listTaskVersions(context.projectId, id); }

  dependencies(context: ProjectContext, id: string) {
    this.task(context, id);
    try { return this.planning.listTaskDependencies(context.projectId, id); }
    catch (error) { return mapRepositoryError(error); }
  }

  addDependency(context: ProjectContext, id: string, input: { prerequisiteTaskId: string; condition: TaskDependencyCondition;
    expectedVersion: number; idempotencyKey: string }): TaskDependencyRecord {
    this.task(context, id, true); text(input.prerequisiteTaskId, 'prerequisiteTaskId', 100); version(input.expectedVersion);
    text(input.idempotencyKey, 'idempotencyKey', 200);
    if (!['approved', 'ready'].includes(input.condition)) fail('INVALID_INPUT', 400, 'Dependency condition is invalid');
    try { return this.planning.addTaskDependency(context.projectId, id, input.prerequisiteTaskId, input.condition,
      input.expectedVersion, input.idempotencyKey, this.eventContext(context)); }
    catch (error) { return mapRepositoryError(error); }
  }

  removeDependency(context: ProjectContext, id: string, dependencyId: string, expectedVersion: number, idempotencyKey: string): void {
    this.task(context, id, true); text(dependencyId, 'dependencyId', 100); version(expectedVersion); text(idempotencyKey, 'idempotencyKey', 200);
    try { this.planning.removeTaskDependency(context.projectId, id, dependencyId, expectedVersion, idempotencyKey, this.eventContext(context)); }
    catch (error) { return mapRepositoryError(error); }
  }
}

export class GoalDependencyService extends PlanningService {
  graph(context: ProjectContext): GoalDependencyGraph {
    this.context(context, 'goal:read');
    return this.planning.getGoalDependencyGraph(context.projectId);
  }

  add(context: ProjectContext, input: { predecessorGoalId: string; successorGoalId: string; type: GoalDependencyType;
    condition?: JsonObject; expectedGraphVersion: number }): GoalDependencyGraph {
    this.context(context, 'goal:write');
    text(input?.predecessorGoalId, 'predecessorGoalId', 100);
    text(input?.successorGoalId, 'successorGoalId', 100);
    version(input.expectedGraphVersion);
    jsonObject(input.condition ?? { schema_version: 1 }, 'condition');
    if (input.predecessorGoalId === input.successorGoalId) fail('INVALID_INPUT', 400, 'A Goal cannot depend on itself');
    if (!['prerequisite', 'blocking', 'collaboration', 'outcome'].includes(input.type)) fail('INVALID_INPUT', 400, 'Dependency type is invalid');
    try {
      const graph = this.planning.addGoalDependency(context.projectId, input.predecessorGoalId,
        input.successorGoalId, input.type, input.condition ?? { schema_version: 1 }, input.expectedGraphVersion, this.eventContext(context));
      if (!graph) fail('CONFLICT', 409, 'Goal dependency graph version conflict');
      return graph;
    } catch (error) { return mapRepositoryError(error); }
  }

  remove(context: ProjectContext, dependencyId: string, expectedGraphVersion: number): GoalDependencyGraph {
    this.context(context, 'goal:write');
    text(dependencyId, 'dependencyId', 100);
    version(expectedGraphVersion);
    try {
      const graph = this.planning.removeGoalDependency(context.projectId, dependencyId, expectedGraphVersion, this.eventContext(context));
      if (!graph) fail('CONFLICT', 409, 'Goal dependency graph version conflict');
      return graph;
    } catch (error) { return mapRepositoryError(error); }
  }
}

export interface GoalTreeNode extends GoalRecord { children: GoalTreeNode[] }

export interface GoalProgressSummary {
  totalTasks: number;
  completedTasks: number;
  activeTasks: number;
  blockedTasks: number;
  failedTasks: number;
  reconciliationRequiredTasks: number;
  cancelledTasks: number;
  proposedTasks: number;
  blockingTaskIds: string[];
}
export interface GoalProgressTreeNode extends GoalTreeNode {
  progress: { direct: GoalProgressSummary; subtree: GoalProgressSummary };
  children: GoalProgressTreeNode[];
}

function summarizeTaskProgress(tasks: TaskProgressState[]): GoalProgressSummary {
  const blocksProgress = (task: TaskProgressState) => task.status === 'blocked' ||
    (task.hasUnsatisfiedDependency && !['completed', 'failed', 'cancelled'].includes(task.status));
  return {
    totalTasks: tasks.length,
    completedTasks: tasks.filter(task => task.status === 'completed').length,
    activeTasks: tasks.filter(task => ['approved', 'ready', 'queued', 'in_progress', 'awaiting_decision', 'reviewing'].includes(task.status)).length,
    blockedTasks: tasks.filter(blocksProgress).length,
    failedTasks: tasks.filter(task => task.status === 'failed').length,
    reconciliationRequiredTasks: tasks.filter(task => task.status === 'reconciliation_required').length,
    cancelledTasks: tasks.filter(task => task.status === 'cancelled').length,
    proposedTasks: tasks.filter(task => task.status === 'proposed').length,
    blockingTaskIds: tasks.filter(blocksProgress).map(task => task.id).sort()
  };
}

function buildGoalTree(records: GoalRecord[], rootGoalId?: string, depth?: number): GoalTreeNode[] {
  if (depth !== undefined && (!Number.isSafeInteger(depth) || depth < 0 || depth > 100)) fail('INVALID_INPUT', 400, 'depth is invalid');
  if (rootGoalId && !records.some(item => item.id === rootGoalId)) fail('NOT_FOUND', 404, 'Goal not found');
  const byParent = new Map<string | null, GoalRecord[]>();
  for (const item of records) byParent.set(item.parentGoalId, [...(byParent.get(item.parentGoalId) ?? []), item]);
  const build = (item: GoalRecord, level: number, path: Set<string>): GoalTreeNode => {
    if (path.has(item.id)) fail('CONFLICT', 409, 'Stored Goal tree contains a cycle');
    const next = new Set(path).add(item.id);
    return { ...item, children: depth !== undefined && level >= depth ? [] :
      (byParent.get(item.id) ?? []).map(child => build(child, level + 1, next)) };
  };
  const roots = rootGoalId ? [records.find(item => item.id === rootGoalId)!] : byParent.get(null) ?? [];
  return roots.map(item => build(item, 0, new Set()));
}

export class GoalTreeService extends PlanningService {
  tree(context: ProjectContext, rootGoalId?: string, depth?: number): GoalTreeNode[] {
    this.context(context, 'goal:read');
    return buildGoalTree(this.planning.listGoals(context.projectId), rootGoalId, depth);
  }

  progress(context: ProjectContext, rootGoalId?: string, depth?: number): GoalProgressTreeNode[] {
    this.context(context, 'goal:read');
    this.context(context, 'task:read');
    if (depth !== undefined && (!Number.isSafeInteger(depth) || depth < 0 || depth > 100)) fail('INVALID_INPUT', 400, 'depth is invalid');
    const snapshot = this.planning.getGoalTaskProgressSnapshot(context.projectId);
    const states = snapshot.tasks;
    const stateById = new Map(states.map(state => [state.id, state]));
    const attach = (node: GoalTreeNode): { value: GoalProgressTreeNode; ids: Set<string> } => {
      const childResults = node.children.map(attach);
      const subtreeIds = new Set<string>();
      for (const state of states) if (state.goalIds.includes(node.id)) subtreeIds.add(state.id);
      for (const child of childResults) for (const id of child.ids) subtreeIds.add(id);
      const direct = states.filter(state => state.goalIds.includes(node.id));
      const subtree = [...subtreeIds].map(id => stateById.get(id)!).filter(Boolean);
      return { value: { ...node, children: childResults.map(child => child.value),
        progress: { direct: summarizeTaskProgress(direct), subtree: summarizeTaskProgress(subtree) } }, ids: subtreeIds };
    };
    const summarized = buildGoalTree(snapshot.goals, rootGoalId).map(attach).map(result => result.value);
    const limitDepth = (node: GoalProgressTreeNode, level: number): GoalProgressTreeNode => ({ ...node,
      children: depth !== undefined && level >= depth ? [] : node.children.map(child => limitDepth(child, level + 1)) });
    return summarized.map(node => limitDepth(node, 0));
  }

  children(context: ProjectContext, id: string): GoalRecord[] {
    this.context(context, 'goal:read');
    const goals = this.planning.listGoals(context.projectId);
    if (!goals.some(item => item.id === id)) fail('NOT_FOUND', 404, 'Goal not found');
    return goals.filter(item => item.parentGoalId === id);
  }

  ancestors(context: ProjectContext, id: string): GoalRecord[] {
    this.context(context, 'goal:read');
    const all = this.planning.listGoals(context.projectId);
    let current = all.find(item => item.id === id);
    if (!current) fail('NOT_FOUND', 404, 'Goal not found');
    const byId = new Map(all.map(item => [item.id, item]));
    const result: GoalRecord[] = [];
    const seen = new Set([current.id]);
    while (current.parentGoalId) {
      const parent = byId.get(current.parentGoalId);
      if (!parent || seen.has(parent.id)) fail('CONFLICT', 409, 'Stored Goal tree is incomplete or cyclic');
      result.push(parent); seen.add(parent.id); current = parent;
    }
    return result;
  }

  leaves(context: ProjectContext, rootGoalId?: string): GoalRecord[] {
    const tree = this.tree(context, rootGoalId);
    const leaves: GoalRecord[] = [];
    const visit = (node: GoalTreeNode) => { if (!node.children.length) leaves.push(node); else node.children.forEach(visit); };
    tree.forEach(visit);
    return leaves;
  }

  move(context: ProjectContext, id: string, input: {
    expectedVersion: number; parentGoalId: string | null; sourceGoalIds: string[];
    sourceExpectedVersions: Record<string, number>; targetGoalIds: string[]; targetExpectedVersions: Record<string, number>;
  }): GoalRecord {
    const current = this.goal(context, id, true); version(input.expectedVersion);
    if (input.parentGoalId !== null) this.goal(context, input.parentGoalId, true);
    for (const list of [input.sourceGoalIds, input.targetGoalIds]) {
      if (!Array.isArray(list) || list.some(value => typeof value !== 'string') || new Set(list).size !== list.length) fail('INVALID_INPUT', 400, 'Sibling Goal list is invalid');
    }
    object(input.sourceExpectedVersions, 'sourceExpectedVersions'); object(input.targetExpectedVersions, 'targetExpectedVersions');
    try {
      const result = this.planning.moveGoalBetweenSiblings({ id, ...input, eventContext: this.eventContext(context) });
      if (result === 'not_found') fail('NOT_FOUND', 404, 'Goal or parent Goal not found');
      if (result === 'conflict') fail('CONFLICT', 409, 'Goal tree version or sibling set conflict');
      return this.planning.getGoal(current.id)!;
    } catch (error) { return mapRepositoryError(error); }
  }

  reorder(context: ProjectContext, parentGoalId: string | null, orderedGoalIds: string[], expectedVersions: Record<string, number>): GoalRecord[] {
    this.context(context, 'goal:write');
    if (parentGoalId !== null) this.goal(context, parentGoalId, true);
    if (!Array.isArray(orderedGoalIds) || orderedGoalIds.some(id => typeof id !== 'string') || new Set(orderedGoalIds).size !== orderedGoalIds.length) {
      fail('INVALID_INPUT', 400, 'orderedGoalIds is invalid');
    }
    object(expectedVersions, 'expectedVersions');
    const result = this.planning.reorderSiblings({ projectId: context.projectId, parentGoalId, orderedGoalIds, expectedVersions,
      eventContext: this.eventContext(context) });
    if (result === 'conflict') fail('CONFLICT', 409, 'Goal tree version or sibling set conflict');
    return this.planning.listGoals(context.projectId).filter(item => item.parentGoalId === parentGoalId);
  }
}

export interface RequirementObservationProvider {
  observe(context: ProjectContext, reference: RequirementReferenceRecord): Promise<{
    sourceSystem: string;
    snapshot: RequirementSnapshotInput;
  }>;
}

export interface RequirementObservationPolicy {
  allows(context: ProjectContext, reference: RequirementReferenceRecord): boolean;
}

export class RequirementService extends PlanningService {
  constructor(projects: ProjectRepository, planning: PlanningRepository, authorization: PlanningAuthorization,
    private readonly observationProvider?: RequirementObservationProvider,
    private readonly observationPolicy?: RequirementObservationPolicy) { super(projects, planning, authorization); }

  create(context: ProjectContext, input: { sourceSystem: string; externalId: string; metadata: JsonObject }): RequirementReferenceRecord {
    this.context(context, 'requirement:write');
    text(input?.sourceSystem, 'sourceSystem', 100); text(input?.externalId, 'externalId', 300); jsonObject(input?.metadata, 'metadata');
    try { return this.planning.createRequirementReference(context.projectId, input.sourceSystem, input.externalId, input.metadata, this.eventContext(context)); }
    catch (error) { return mapRepositoryError(error); }
  }

  get(context: ProjectContext, id: string): RequirementReferenceRecord { return this.requirement(context, id); }
  list(context: ProjectContext): RequirementReferenceRecord[] { this.context(context, 'requirement:read'); return this.planning.listRequirementReferences(context.projectId); }

  updateMetadata(context: ProjectContext, id: string, expectedVersion: number, metadata: JsonObject): RequirementReferenceRecord {
    this.requirement(context, id, true); version(expectedVersion); jsonObject(metadata, 'metadata');
    const result = this.planning.updateRequirementMetadata(context.projectId, id, expectedVersion, metadata, this.eventContext(context));
    if (result.status === 'not_found') fail('NOT_FOUND', 404, 'Requirement Reference not found');
    if (result.status === 'conflict') fail('CONFLICT', 409, 'Requirement Reference version conflict');
    return result.reference!;
  }

  async observe(context: ProjectContext, id: string) {
    const reference = this.requirement(context, id, true);
    if (!this.observationPolicy || !this.observationProvider) fail('TRUST_POLICY_REQUIRED', 503, 'Trusted Requirement source policy is not configured');
    if (!this.observationPolicy.allows(context, reference)) fail('FORBIDDEN', 403, 'Requirement source is not authorized');
    const observed = await this.observationProvider.observe(context, reference);
    if (!observed || typeof observed.sourceSystem !== 'string' || !observed.snapshot || typeof observed.snapshot !== 'object') {
      fail('INTERNAL_ERROR', 502, 'Trusted Requirement provider returned an invalid observation');
    }
    if (observed.sourceSystem.trim().toLowerCase() !== reference.sourceSystem) fail('FORBIDDEN', 403, 'Observation source does not match the Requirement authority');
    try {
      const snapshot = this.planning.observeRequirement({ projectId: context.projectId, sourceSystem: reference.sourceSystem,
        externalId: reference.externalId, snapshot: observed.snapshot, eventContext: this.eventContext(context) });
      return { reference: this.planning.getRequirementReference(context.projectId, id)!, snapshot };
    } catch (error) { return mapRepositoryError(error); }
  }

  snapshots(context: ProjectContext, id: string) { this.requirement(context, id); return this.planning.listRequirementSnapshotsForReference(context.projectId, id); }
  acceptance(context: ProjectContext, id: string) { return this.snapshots(context, id).at(-1)?.acceptance ?? null; }

  link(context: ProjectContext, goalId: string, requirementId: string, relation: GoalRequirementRelation): void {
    this.context(context, 'requirement:write'); this.goal(context, goalId); this.requirement(context, requirementId, true);
    try { this.planning.linkGoalRequirement(goalId, requirementId, relation, this.eventContext(context)); }
    catch (error) { mapRepositoryError(error); }
  }

  unlink(context: ProjectContext, goalId: string, requirementId: string, relation: GoalRequirementRelation): boolean {
    this.context(context, 'requirement:write'); this.goal(context, goalId); this.requirement(context, requirementId, true);
    return this.planning.unlinkGoalRequirement(context.projectId, goalId, requirementId, relation, this.eventContext(context));
  }

  links(context: ProjectContext, goalId: string) { this.goal(context, goalId); this.context(context, 'requirement:read'); return this.planning.listGoalRequirementLinks(context.projectId, goalId); }
}
