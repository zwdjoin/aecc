import { consumeApplicabilityAuthority, writeApplicabilityRecord, type ApplicabilityAuthority } from './applicability-trust.js';
import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { trustedEvidence } from './evidence-registry.js';
import { CoreDatabase } from './core-database.js';
import { appendDomainEvent, type DomainEventContext } from './domain-events.js';

// A verified record must also concern this Goal. Task evidence follows the
// current Task version's explicit supporting link; requirement evidence follows
// the Goal's supporting requirement link.
export function evidenceSupportsGoal(db: Database.Database, projectId: string, evidenceId: string, versionNo: number,
  goalId: string, goalVersionNo: number): boolean {
  const subjects = db.prepare(`SELECT subject_type AS type, subject_id AS id, subject_version AS version
    FROM planning_evidence_subjects WHERE project_id=? AND evidence_id=? AND evidence_version_no=?`)
    .all(projectId, evidenceId, versionNo) as Array<{type: string; id: string; version: string | null}>;
  const currentGoal = db.prepare(`SELECT v.version_no AS version FROM planning_goals g
    JOIN planning_goal_versions v ON v.id=g.current_version_id
    WHERE g.project_id=? AND g.id=?`).get(projectId, goalId) as {version: number} | undefined;
  return subjects.some(subject => {
    if (subject.type === 'goal') return subject.id === goalId && currentGoal?.version === goalVersionNo;
    if (subject.type === 'goal_version') return subject.id === goalId && subject.version === String(goalVersionNo);
    if (subject.type === 'task' && currentGoal?.version === goalVersionNo) return !!db.prepare(`SELECT 1 FROM execution_tasks t JOIN execution_task_version_goals g
      ON g.project_id=t.project_id AND g.task_id=t.id AND g.task_version_id=t.current_version_id
      WHERE t.project_id=? AND t.id=? AND g.goal_id=? AND g.relation_type='supports'
      AND (? IS NULL OR t.current_version_id=?)`).get(projectId, subject.id, goalId, subject.version, subject.version);
    if (subject.type === 'requirement_reference' && currentGoal?.version === goalVersionNo) return !!db.prepare(`SELECT 1 FROM planning_goal_requirements
      WHERE project_id=? AND goal_id=? AND requirement_reference_id=? AND relation_type='supports'`)
      .get(projectId, goalId, subject.id);
    if (subject.type === 'requirement_snapshot' && currentGoal?.version === goalVersionNo) return !!db.prepare(`SELECT 1 FROM planning_requirement_snapshots s
      JOIN planning_goal_requirements g ON g.requirement_reference_id=s.requirement_reference_id
      WHERE g.project_id=? AND g.goal_id=? AND s.id=? AND g.relation_type='supports'`).get(projectId, goalId, subject.id);
    return false;
  });
}

export type AcceptanceCriterionOutcome = 'satisfied' | 'not_satisfied' | 'unknown' | 'not_applicable';
export type AcceptanceEvaluationOutcome = 'satisfied' | 'not_satisfied' | 'inconclusive';
export type AcceptanceDecisionOutcome = 'accepted' | 'rejected';

export interface AcceptanceCriterionRecord { id: string; text: string; }

export interface AcceptanceCriteriaSnapshotRecord {
  id: string;
  projectId: string;
  goalId: string;
  goalVersionNo: number;
  criteria: AcceptanceCriterionRecord[];
  criteriaJson: Record<string, unknown>;
  contentHash: string;
  createdAt: string;
}

export interface AcceptanceEvidenceReference { evidenceId: string; versionNo: number; }

export interface AcceptanceCriterionEvaluationInput {
  criterionId: string;
  outcome: AcceptanceCriterionOutcome;
  rationale: string;
  evidence: AcceptanceEvidenceReference[];
}

export interface AcceptanceEvaluationInput {
  goalId: string;
  goalVersionNo: number;
  criteriaSnapshotId: string;
  idempotencyKey: string;
  method: string;
  summary: string;
  evaluatedAt: string;
  results: AcceptanceCriterionEvaluationInput[];
}

export interface AcceptanceEvidenceLinkRecord extends AcceptanceEvidenceReference {
  verificationStatus: 'unverified' | 'verified' | 'rejected' | 'disputed' | 'expired' | 'missing';
  contentHash?: string | null;
  trustStatus?: string;
}

export interface AcceptanceCriterionEvaluationRecord extends AcceptanceCriterionEvaluationInput {
  criterionText: string;
  notApplicableApprovedById: string | null;
  applicabilityApproval?: { goalId: string; goalVersionNo: number; approvedBy: string; reason: string; approvedAt: string } | null;
}

export interface AcceptanceEvaluationRecord {
  id: string;
  commandId: string;
  idempotencyKey: string;
  requestHash: string;
  projectId: string;
  goalId: string;
  goalVersionNo: number;
  criteriaSnapshotId: string;
  evaluatorId: string;
  method: string;
  summary: string;
  outcome: AcceptanceEvaluationOutcome;
  evaluatedAt: string;
  createdAt: string;
  results: AcceptanceCriterionEvaluationRecord[];
}

export interface AcceptanceEvaluationPage {
  evaluations: AcceptanceEvaluationRecord[];
  offset: number;
  limit: number;
  total: number;
  nextOffset: number | null;
}

export interface AcceptanceDecisionInput {
  goalId: string;
  goalVersionNo: number;
  evaluationId: string;
  idempotencyKey: string;
  expectedDecisionVersion: number;
  outcome: AcceptanceDecisionOutcome;
  reason: string;
  decidedAt: string;
}

export interface AcceptanceDecisionRecord extends AcceptanceDecisionInput {
  id: string;
  commandId: string;
  requestHash: string;
  projectId: string;
  decisionVersion: number;
  deciderId: string;
  createdAt: string;
}

export interface AcceptanceDecisionCurrent {
  projectId: string;
  goalId: string;
  goalVersionNo: number;
  aggregateVersion: number;
  current: AcceptanceDecisionRecord;
}

export interface AcceptanceDecisionPage {
  decisions: AcceptanceDecisionRecord[];
  offset: number;
  limit: number;
  total: number;
  nextOffset: number | null;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
}

function hash(value: unknown): string { return createHash('sha256').update(canonical(value)).digest('hex'); }

function text(value: unknown, name: string, max: number): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`${name} is invalid`);
}

function positiveInteger(value: unknown, name: string): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) throw new Error(`${name} is invalid`);
}

function normalizedTime(value: unknown, name: string): string {
  const match = typeof value === 'string'
    ? /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d{1,9})?(Z|[+-](\d\d):(\d\d))$/.exec(value)
    : null;
  if (!match) {
    throw new Error(`${name} is invalid`);
  }
  const year = Number(match[1]); const month = Number(match[2]); const day = Number(match[3]);
  const hour = Number(match[4]); const minute = Number(match[5]); const second = Number(match[6]);
  const offsetHour = match[8] === undefined ? 0 : Number(match[8]);
  const offsetMinute = match[9] === undefined ? 0 : Number(match[9]);
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day ||
      hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) {
    throw new Error(`${name} is invalid`);
  }
  const date = new Date(value as string);
  if (!Number.isFinite(date.getTime())) throw new Error(`${name} is invalid`);
  return date.toISOString();
}

function parseObject(value: string): Record<string, unknown> {
  return JSON.parse(value) as Record<string, unknown>;
}

function criteriaFromJson(value: Record<string, unknown>): AcceptanceCriterionRecord[] {
  if (value.schema_version !== 1 || !Array.isArray(value.criteria)) throw new Error('Acceptance Criteria are invalid');
  const criteria = value.criteria.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Acceptance Criteria are invalid');
    const candidate = item as Record<string, unknown>;
    text(candidate.id, 'Acceptance criterion ID', 200);
    text(candidate.text, 'Acceptance criterion text', 4000);
    return { id: candidate.id.trim(), text: candidate.text.trim() };
  });
  if (new Set(criteria.map(item => item.id)).size !== criteria.length) throw new Error('Acceptance Criteria IDs must be unique');
  return criteria;
}

function normalizeEvaluationInput(input: AcceptanceEvaluationInput): AcceptanceEvaluationInput {
  text(input.goalId, 'Goal ID', 100); positiveInteger(input.goalVersionNo, 'Goal Version');
  text(input.criteriaSnapshotId, 'Criteria Snapshot ID', 100); text(input.idempotencyKey, 'Idempotency key', 200);
  text(input.method, 'Evaluation method', 500); text(input.summary, 'Evaluation summary', 4000);
  if (!Array.isArray(input.results) || input.results.length > 256) throw new Error('Acceptance criterion results are invalid');
  const results = input.results.map(result => {
    text(result.criterionId, 'Acceptance criterion ID', 200);
    if (!['satisfied', 'not_satisfied', 'unknown', 'not_applicable'].includes(result.outcome)) throw new Error('Acceptance criterion outcome is invalid');
    if (typeof result.rationale !== 'string' || result.rationale.length > 4000) throw new Error('Acceptance criterion rationale is invalid');
    if (!Array.isArray(result.evidence) || result.evidence.length > 128) throw new Error('Acceptance Evidence links are invalid');
    const evidence = result.evidence.map(reference => {
      text(reference.evidenceId, 'Evidence ID', 100); positiveInteger(reference.versionNo, 'Evidence Version');
      return { evidenceId: reference.evidenceId.trim(), versionNo: reference.versionNo };
    }).sort((a, b) => a.evidenceId < b.evidenceId ? -1 : a.evidenceId > b.evidenceId ? 1 : a.versionNo - b.versionNo);
    if (new Set(evidence.map(item => `${item.evidenceId}\0${item.versionNo}`)).size !== evidence.length) {
      throw new Error('Acceptance Evidence links must be unique');
    }
    return { criterionId: result.criterionId.trim(), outcome: result.outcome, rationale: result.rationale.trim(), evidence };
  }).sort((a, b) => a.criterionId < b.criterionId ? -1 : a.criterionId > b.criterionId ? 1 : 0);
  if (new Set(results.map(item => item.criterionId)).size !== results.length) throw new Error('Acceptance criterion results must be unique');
  return { ...input, goalId: input.goalId.trim(), criteriaSnapshotId: input.criteriaSnapshotId.trim(),
    idempotencyKey: input.idempotencyKey.trim(), method: input.method.trim(), summary: input.summary.trim(),
    evaluatedAt: normalizedTime(input.evaluatedAt, 'Evaluation time'), results };
}

function normalizeDecisionInput(input: AcceptanceDecisionInput): AcceptanceDecisionInput {
  text(input.goalId, 'Goal ID', 100); positiveInteger(input.goalVersionNo, 'Goal Version');
  text(input.evaluationId, 'Evaluation ID', 100); text(input.idempotencyKey, 'Idempotency key', 200);
  if (!Number.isSafeInteger(input.expectedDecisionVersion) || input.expectedDecisionVersion < 0) throw new Error('Expected decision version is invalid');
  if (!['accepted', 'rejected'].includes(input.outcome)) throw new Error('Acceptance decision outcome is invalid');
  text(input.reason, 'Acceptance decision reason', 4000);
  return { ...input, goalId: input.goalId.trim(), evaluationId: input.evaluationId.trim(),
    idempotencyKey: input.idempotencyKey.trim(), reason: input.reason.trim(), decidedAt: normalizedTime(input.decidedAt, 'Decision time') };
}

const snapshotSelection = `id, project_id AS projectId, goal_id AS goalId, goal_version_no AS goalVersionNo,
  criteria_json AS criteriaJson, content_hash AS contentHash, created_at AS createdAt`;
const evaluationSelection = `id, project_id AS projectId, goal_id AS goalId, goal_version_no AS goalVersionNo,
  criteria_snapshot_id AS criteriaSnapshotId, command_id AS commandId, idempotency_key AS idempotencyKey,
  request_hash AS requestHash, evaluator_id AS evaluatorId, method, summary, outcome, evaluated_at AS evaluatedAt,
  created_at AS createdAt`;
const decisionSelection = `id, command_id AS commandId, idempotency_key AS idempotencyKey, request_hash AS requestHash,
  project_id AS projectId, goal_id AS goalId, goal_version_no AS goalVersionNo, evaluation_id AS evaluationId,
  decision_version AS decisionVersion, outcome, decider_id AS deciderId, reason, decided_at AS decidedAt, created_at AS createdAt`;

function mapSnapshot(row: Record<string, unknown>): AcceptanceCriteriaSnapshotRecord {
  const criteriaJson = parseObject(String(row.criteriaJson));
  return { id: String(row.id), projectId: String(row.projectId), goalId: String(row.goalId),
    goalVersionNo: Number(row.goalVersionNo), criteria: criteriaFromJson(criteriaJson), criteriaJson,
    contentHash: String(row.contentHash), createdAt: String(row.createdAt) };
}

function mapDecision(row: Record<string, unknown>): AcceptanceDecisionRecord {
  return { id: String(row.id), commandId: String(row.commandId), idempotencyKey: String(row.idempotencyKey),
    requestHash: String(row.requestHash), projectId: String(row.projectId), goalId: String(row.goalId),
    goalVersionNo: Number(row.goalVersionNo), evaluationId: String(row.evaluationId),
    expectedDecisionVersion: Number(row.decisionVersion) - 1, outcome: String(row.outcome) as AcceptanceDecisionOutcome,
    reason: String(row.reason), decidedAt: String(row.decidedAt), decisionVersion: Number(row.decisionVersion),
    deciderId: String(row.deciderId), createdAt: String(row.createdAt) };
}

export class AcceptanceEngineRepository {
  constructor(private readonly core: CoreDatabase) {}

  ensureCriteriaSnapshot(projectId: string, goalId: string, goalVersionNo: number,
    event: DomainEventContext): AcceptanceCriteriaSnapshotRecord {
    text(projectId, 'Project ID', 100); text(goalId, 'Goal ID', 100); positiveInteger(goalVersionNo, 'Goal Version');
    text(event.actor?.id, 'Acceptance snapshot actor', 200); text(event.correlationId, 'Correlation ID', 200);
    return this.core.transaction(db => {
      const source = db.prepare(`SELECT v.acceptance_json AS acceptanceJson
        FROM planning_goal_versions v JOIN planning_goals g ON g.id = v.goal_id
        WHERE g.project_id = ? AND v.goal_id = ? AND v.version_no = ?`).get(projectId, goalId, goalVersionNo) as
        { acceptanceJson: string } | undefined;
      if (!source) throw new Error('Goal Version not found in Project');
      const criteriaJson = parseObject(source.acceptanceJson);
      criteriaFromJson(criteriaJson);
      const criteriaText = canonical(criteriaJson);
      const contentHash = hash(criteriaJson);
      const existing = db.prepare(`SELECT ${snapshotSelection} FROM planning_acceptance_criteria_snapshots
        WHERE project_id = ? AND goal_id = ? AND goal_version_no = ?`).get(projectId, goalId, goalVersionNo) as
        Record<string, unknown> | undefined;
      if (existing) {
        if (String(existing.criteriaJson) !== criteriaText || String(existing.contentHash) !== contentHash) {
          throw new Error('Acceptance Criteria Snapshot does not match its immutable Goal Version');
        }
        return mapSnapshot(existing);
      }
      const id = randomUUID(); const commandId = randomUUID(); const now = new Date().toISOString();
      db.prepare(`INSERT INTO planning_acceptance_criteria_snapshots
        (id, project_id, goal_id, goal_version_no, criteria_json, content_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, projectId, goalId, goalVersionNo, criteriaText, contentHash, now);
      appendDomainEvent(db, { ...event, projectId, causationId: event.causationId ?? commandId,
        aggregateType: 'AcceptanceCriteriaSnapshot', aggregateId: id, aggregateVersion: 1,
        eventType: 'AcceptanceCriteriaSnapshotted', payload: { schema_version: 1, goalId, goalVersionNo, contentHash } });
      return mapSnapshot(db.prepare(`SELECT ${snapshotSelection} FROM planning_acceptance_criteria_snapshots WHERE project_id = ? AND id = ?`)
        .get(projectId, id) as Record<string, unknown>);
    });
  }

  getCriteriaSnapshot(projectId: string, goalId: string, goalVersionNo: number): AcceptanceCriteriaSnapshotRecord | null {
    return this.core.read(db => {
      const row = db.prepare(`SELECT ${snapshotSelection} FROM planning_acceptance_criteria_snapshots
        WHERE project_id = ? AND goal_id = ? AND goal_version_no = ?`).get(projectId, goalId, goalVersionNo) as Record<string, unknown> | undefined;
      return row ? mapSnapshot(row) : null;
    });
  }

  createEvaluation(projectId: string, input: AcceptanceEvaluationInput, event: DomainEventContext, authority?: ApplicabilityAuthority): AcceptanceEvaluationRecord {
    text(projectId, 'Project ID', 100); text(event.actor?.id, 'Evaluator', 200); text(event.correlationId, 'Correlation ID', 200);
    const normalized = normalizeEvaluationInput(input);
    const requestHash = hash({ projectId, commandType: 'evaluation', actorId: event.actor.id,
      goalId: normalized.goalId, goalVersionNo: normalized.goalVersionNo,
      criteriaSnapshotId: normalized.criteriaSnapshotId, method: normalized.method, summary: normalized.summary,
      evaluatedAt: normalized.evaluatedAt, results: normalized.results });
    return this.core.transaction(db => {
      const duplicate = db.prepare(`SELECT id, request_hash AS requestHash FROM planning_acceptance_evaluations
        WHERE project_id = ? AND idempotency_key = ?`).get(projectId, normalized.idempotencyKey) as
        { id: string; requestHash: string } | undefined;
      if (duplicate) {
        if (duplicate.requestHash !== requestHash) throw new Error('Idempotency key reused with different request');
        return this.getEvaluation(projectId, duplicate.id, db)!;
      }
      const snapshotRow = db.prepare(`SELECT ${snapshotSelection} FROM planning_acceptance_criteria_snapshots
        WHERE project_id = ? AND id = ? AND goal_id = ? AND goal_version_no = ?`)
        .get(projectId, normalized.criteriaSnapshotId, normalized.goalId, normalized.goalVersionNo) as Record<string, unknown> | undefined;
      if (!snapshotRow) throw new Error('Acceptance Criteria Snapshot not found for Goal Version');
      const snapshot = mapSnapshot(snapshotRow);
      if (snapshot.criteria.length === 0) throw new Error('Acceptance Evaluation requires at least one criterion');
      if (normalized.results.length !== snapshot.criteria.length ||
        normalized.results.some((result, index) => result.criterionId !== [...snapshot.criteria].sort((a,b)=>a.id < b.id ? -1 : a.id > b.id ? 1 : 0)[index]?.id)) {
        throw new Error('Acceptance Evaluation must include exactly one result for every criterion');
      }
      const criteriaById = new Map(snapshot.criteria.map(criterion => [criterion.id, criterion]));
      let approved = false;
      if (authority) {
        consumeApplicabilityAuthority(authority, projectId, event.actor.id, 'approve');
        approved = true;
      }
      const assessments = new Map<string, Array<Record<string, unknown>>>();
      let hasNotSatisfied = false; let allSatisfied = true;
      for (const result of normalized.results) {
        if (result.outcome === 'not_satisfied') hasNotSatisfied = true;
        if (result.outcome === 'unknown') allSatisfied = false;
        const statuses = result.evidence.map(reference => {
          const row = db.prepare(`SELECT v.verification_status AS verificationStatus, v.content_hash AS contentHash,
            e.current_version_no AS currentVersion
            FROM planning_evidence_versions v JOIN planning_evidence e ON e.project_id=v.project_id AND e.id=v.evidence_id
            WHERE v.project_id = ? AND v.evidence_id = ? AND v.version_no = ?`).get(projectId, reference.evidenceId, reference.versionNo) as
            { verificationStatus: string; currentVersion: number; contentHash: string } | undefined;
          const status = !row ? 'missing' : row.currentVersion !== reference.versionNo ? 'expired' :
            row.verificationStatus !== 'verified' ? row.verificationStatus :
            !trustedEvidence(db, projectId, reference.evidenceId, reference.versionNo, normalized.goalId, normalized.goalVersionNo) ? 'untrusted' :
            !evidenceSupportsGoal(db, projectId, reference.evidenceId, reference.versionNo, normalized.goalId, normalized.goalVersionNo) ? 'unrelated' : 'verified';
          const receipt = db.prepare(`SELECT kind, verifier_id AS verifierId, verified_at AS verifiedAt, scope, basis
            FROM planning_evidence_attestations WHERE project_id=? AND evidence_id=? AND version_no=?`)
            .get(projectId, reference.evidenceId, reference.versionNo) ?? null;
          const entries = assessments.get(result.criterionId) ?? [];
          entries.push({ ...reference, verificationStatus: row?.verificationStatus ?? 'missing',
            contentHash: row?.contentHash ?? null, trustStatus: status, receipt });
          assessments.set(result.criterionId, entries);
          return status;
        });
        if (result.outcome === 'satisfied' && !statuses.includes('verified')) allSatisfied = false;
        // Conflicting or unverified sources cannot support a satisfied evaluation.
        if (result.outcome === 'satisfied' && statuses.some(status => status !== 'verified')) allSatisfied = false;
        if (result.outcome !== 'satisfied' && result.evidence.length > 0 && statuses.length !== result.evidence.length) {
          throw new Error('Acceptance Evidence links are invalid');
        }
        if (result.outcome !== 'satisfied' &&
            !(result.outcome === 'not_applicable' && approved && result.rationale.trim() && result.evidence.length === 0)) allSatisfied = false;
        if (!criteriaById.has(result.criterionId)) throw new Error('Acceptance Evaluation includes an unknown criterion');
      }
      const outcome: AcceptanceEvaluationOutcome = hasNotSatisfied ? 'not_satisfied' : allSatisfied ? 'satisfied' : 'inconclusive';
      const id = randomUUID(); const commandId = randomUUID(); const createdAt = new Date().toISOString();
      db.prepare(`INSERT INTO planning_acceptance_command_ids (command_id, project_id, command_type, created_at)
        VALUES (?, ?, 'evaluation', ?)`).run(commandId, projectId, createdAt);
      db.prepare(`INSERT INTO planning_acceptance_evaluations
        (id, project_id, goal_id, goal_version_no, criteria_snapshot_id, command_id, idempotency_key, request_hash,
         evaluator_id, method, summary, outcome, evaluated_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, projectId, normalized.goalId, normalized.goalVersionNo,
        normalized.criteriaSnapshotId, commandId, normalized.idempotencyKey, requestHash, event.actor.id.trim(),
        normalized.method, normalized.summary, outcome, normalized.evaluatedAt, createdAt);
      const addResult = db.prepare(`INSERT INTO planning_acceptance_criterion_results
        (project_id, evaluation_id, criterion_id, criterion_text, outcome, rationale, not_applicable_approved_by_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)`);
      const addEvidence = db.prepare(`INSERT INTO planning_acceptance_evidence_links
        (project_id, evaluation_id, criterion_id, evidence_id, evidence_version_no) VALUES (?, ?, ?, ?, ?)`);
      for (const result of normalized.results) {
        const criterion = criteriaById.get(result.criterionId)!;
        const validApproval = result.outcome === 'not_applicable' && approved && !!result.rationale.trim() && result.evidence.length === 0;
        const storedOutcome = result.outcome === 'not_applicable' && !validApproval ? 'unknown' : result.outcome;
        addResult.run(projectId, id, result.criterionId, criterion.text, storedOutcome, result.rationale,
          storedOutcome === 'not_applicable' ? event.actor.id.trim() : null);
        if (validApproval) {
          writeApplicabilityRecord(db, () => db.prepare(`INSERT INTO planning_acceptance_applicability_approvals
            (project_id,evaluation_id,criterion_id,goal_id,goal_version_no,approved_by,reason,approved_at)
            VALUES (?,?,?,?,?,?,?,?)`).run(projectId,id,result.criterionId,normalized.goalId,normalized.goalVersionNo,
              event.actor.id.trim(),result.rationale,createdAt));
        }
        for (const assessment of assessments.get(result.criterionId) ?? []) {
          if (assessment.verificationStatus !== 'missing') addEvidence.run(projectId, id, result.criterionId, assessment.evidenceId, assessment.versionNo);
          db.prepare(`INSERT INTO planning_acceptance_evidence_assessments
            (project_id,evaluation_id,criterion_id,evidence_id,version_no,assessment_json) VALUES (?,?,?,?,?,?)`)
            .run(projectId, id, result.criterionId, assessment.evidenceId, assessment.versionNo, JSON.stringify(assessment));
        }
      }
      appendDomainEvent(db, { ...event, projectId, causationId: commandId, aggregateType: 'AcceptanceEvaluation',
        aggregateId: id, aggregateVersion: 1, eventType: 'AcceptanceEvaluated',
        payload: { schema_version: 1, commandId, goalId: normalized.goalId, goalVersionNo: normalized.goalVersionNo,
          criteriaSnapshotId: normalized.criteriaSnapshotId, outcome, requestHash } });
      return this.getEvaluation(projectId, id, db)!;
    });
  }

  getEvaluation(projectId: string, evaluationId: string, database?: Database.Database): AcceptanceEvaluationRecord | null {
    const read = (db: Database.Database): AcceptanceEvaluationRecord | null => {
      const row = db.prepare(`SELECT ${evaluationSelection} FROM planning_acceptance_evaluations WHERE project_id = ? AND id = ?`)
        .get(projectId, evaluationId) as Record<string, unknown> | undefined;
      if (!row) return null;
      const results = db.prepare(`SELECT criterion_id AS criterionId, criterion_text AS criterionText, outcome, rationale,
        not_applicable_approved_by_id AS notApplicableApprovedById FROM planning_acceptance_criterion_results
        WHERE project_id = ? AND evaluation_id = ? ORDER BY criterion_id`).all(projectId, evaluationId) as Array<Record<string, unknown>>;
      return { id: String(row.id), projectId: String(row.projectId), goalId: String(row.goalId), goalVersionNo: Number(row.goalVersionNo),
        criteriaSnapshotId: String(row.criteriaSnapshotId), commandId: String(row.commandId), idempotencyKey: String(row.idempotencyKey),
        requestHash: String(row.requestHash), evaluatorId: String(row.evaluatorId), method: String(row.method), summary: String(row.summary),
        outcome: String(row.outcome) as AcceptanceEvaluationOutcome, evaluatedAt: String(row.evaluatedAt), createdAt: String(row.createdAt),
        results: results.map(result => {
          const saved = db.prepare(`SELECT assessment_json AS json FROM planning_acceptance_evidence_assessments
            WHERE project_id=? AND evaluation_id=? AND criterion_id=? ORDER BY evidence_id,version_no`)
            .all(projectId, evaluationId, String(result.criterionId)) as Array<{json: string}>;
          const evidence = saved.length ? saved.map(item => JSON.parse(item.json) as AcceptanceEvidenceLinkRecord) :
            db.prepare(`SELECT l.evidence_id AS evidenceId, l.evidence_version_no AS versionNo,
              v.verification_status AS verificationStatus FROM planning_acceptance_evidence_links l
              JOIN planning_evidence_versions v ON v.project_id=l.project_id AND v.evidence_id=l.evidence_id
                AND v.version_no=l.evidence_version_no WHERE l.project_id=? AND l.evaluation_id=? AND l.criterion_id=?
              ORDER BY l.evidence_id,l.evidence_version_no`).all(projectId, evaluationId, String(result.criterionId)) as AcceptanceEvidenceLinkRecord[];
          const approval = db.prepare(`SELECT goal_id AS goalId, goal_version_no AS goalVersionNo, approved_by AS approvedBy,
            reason, approved_at AS approvedAt FROM planning_acceptance_applicability_approvals
            WHERE project_id=? AND evaluation_id=? AND criterion_id=?`)
            .get(projectId,evaluationId,String(result.criterionId)) as AcceptanceCriterionEvaluationRecord['applicabilityApproval'] | undefined;
          return { criterionId: String(result.criterionId), criterionText: String(result.criterionText), applicabilityApproval: approval ?? null,
            outcome: String(result.outcome) as AcceptanceCriterionOutcome, rationale: String(result.rationale),
            notApplicableApprovedById: result.notApplicableApprovedById === null ? null : String(result.notApplicableApprovedById),
            evidence };
        }) };
    };
    return database ? read(database) : this.core.read(read);
  }

  listEvaluations(projectId: string, goalId: string, goalVersionNo: number, offset = 0, limit = 50): AcceptanceEvaluationPage {
    validatePage(offset, limit, 'Acceptance Evaluation');
    positiveInteger(goalVersionNo, 'Goal Version');
    return this.core.read(db => {
      const total = Number((db.prepare(`SELECT count(*) AS count FROM planning_acceptance_evaluations
        WHERE project_id = ? AND goal_id = ? AND goal_version_no = ?`).get(projectId, goalId, goalVersionNo) as { count: number }).count);
      const rows = db.prepare(`SELECT id FROM planning_acceptance_evaluations WHERE project_id = ? AND goal_id = ? AND goal_version_no = ?
        ORDER BY evaluated_at DESC, id DESC LIMIT ? OFFSET ?`).all(projectId, goalId, goalVersionNo, limit, offset) as Array<{ id: string }>;
      return { evaluations: rows.map(row => this.getEvaluation(projectId, row.id, db)!), offset, limit, total,
        nextOffset: offset + rows.length < total ? offset + rows.length : null };
    });
  }

  revokeApplicability(projectId: string, goalId: string, goalVersionNo: number, evaluationId: string,
    criterionId: string, reason: string, event: DomainEventContext, authority?: ApplicabilityAuthority) {
    text(projectId, 'Project ID', 100); text(goalId, 'Goal ID', 100); positiveInteger(goalVersionNo, 'Goal Version');
    text(evaluationId, 'Evaluation ID', 100); text(criterionId, 'Criterion ID', 200); text(reason, 'Revocation reason', 4000);
    consumeApplicabilityAuthority(authority, projectId, event.actor.id, 'revoke');
    return this.core.transaction(db => {
      const approval = db.prepare(`SELECT 1 FROM planning_acceptance_applicability_approvals
        WHERE project_id=? AND goal_id=? AND goal_version_no=? AND evaluation_id=? AND criterion_id=?`)
        .get(projectId,goalId,goalVersionNo,evaluationId,criterionId);
      if (!approval) throw Error('Applicability approval not found for Goal Version');
      if (db.prepare(`SELECT 1 FROM planning_acceptance_applicability_revocations
        WHERE project_id=? AND evaluation_id=? AND criterion_id=?`).get(projectId,evaluationId,criterionId)) {
        throw Error('Applicability approval already revoked');
      }
      const revokedAt = new Date().toISOString();
      writeApplicabilityRecord(db, () => db.prepare(`INSERT INTO planning_acceptance_applicability_revocations
        (project_id,evaluation_id,criterion_id,revoked_by,reason,revoked_at) VALUES (?,?,?,?,?,?)`)
        .run(projectId,evaluationId,criterionId,event.actor.id,reason.trim(),revokedAt));
      const id = randomUUID();
      appendDomainEvent(db, { ...event, projectId, aggregateType:'AcceptanceApplicabilityRevocation', aggregateId:id,
        aggregateVersion:1, eventType:'ApplicabilityRevoked',
        payload:{schema_version:1, evaluationId, criterionId, goalId, goalVersionNo, reason:reason.trim()} });
      return {evaluationId, criterionId, revokedBy:event.actor.id, reason:reason.trim(), revokedAt};
    });
  }

  createAcceptanceDecision(projectId: string, input: AcceptanceDecisionInput, event: DomainEventContext): AcceptanceDecisionRecord | null {
    text(projectId, 'Project ID', 100); text(event.actor?.id, 'Acceptance decider', 200); text(event.correlationId, 'Correlation ID', 200);
    const normalized = normalizeDecisionInput(input);
    const requestHash = hash({ projectId, commandType: 'decision', actorId: event.actor.id,
      expectedDecisionVersion: normalized.expectedDecisionVersion, goalId: normalized.goalId,
      goalVersionNo: normalized.goalVersionNo, evaluationId: normalized.evaluationId,
      outcome: normalized.outcome, reason: normalized.reason, decidedAt: normalized.decidedAt });
    return this.core.transaction(db => {
      const duplicate = db.prepare(`SELECT id, request_hash AS requestHash FROM planning_acceptance_records
        WHERE project_id = ? AND idempotency_key = ?`).get(projectId, normalized.idempotencyKey) as
        { id: string; requestHash: string } | undefined;
      if (duplicate) {
        if (duplicate.requestHash !== requestHash) throw new Error('Idempotency key reused with different request');
        return this.getDecisionById(projectId, duplicate.id, db)!;
      }
      const evaluation = db.prepare(`SELECT outcome FROM planning_acceptance_evaluations
        WHERE project_id = ? AND id = ? AND goal_id = ? AND goal_version_no = ?`).get(projectId, normalized.evaluationId,
        normalized.goalId, normalized.goalVersionNo) as { outcome: AcceptanceEvaluationOutcome } | undefined;
      if (!evaluation) throw new Error('Acceptance Evaluation not found for Goal Version');
      if (normalized.outcome === 'accepted' && evaluation.outcome !== 'satisfied') {
        throw new Error('Accepted decision requires a satisfied Evaluation');
      }
      if (normalized.outcome === 'accepted') {
        const unsupported = db.prepare(`SELECT 1 FROM planning_acceptance_criterion_results r
          WHERE r.project_id=? AND r.evaluation_id=? AND NOT (
            (r.outcome='satisfied' AND EXISTS (
              SELECT 1 FROM planning_acceptance_evidence_links l WHERE l.project_id=r.project_id
                AND l.evaluation_id=r.evaluation_id AND l.criterion_id=r.criterion_id))
            OR (r.outcome='not_applicable' AND EXISTS (
              SELECT 1 FROM planning_acceptance_applicability_approvals a WHERE a.project_id=r.project_id
                AND a.evaluation_id=r.evaluation_id AND a.criterion_id=r.criterion_id
                AND a.goal_id=? AND a.goal_version_no=? AND NOT EXISTS (
                  SELECT 1 FROM planning_acceptance_applicability_revocations x WHERE x.project_id=a.project_id
                    AND x.evaluation_id=a.evaluation_id AND x.criterion_id=a.criterion_id)))) LIMIT 1`)
          .get(projectId, normalized.evaluationId, normalized.goalId, normalized.goalVersionNo);
        if (unsupported) throw Error('Acceptance requires trusted Evidence or active applicability approval; evaluate again');
        const invalid = db.prepare(`SELECT 1 FROM planning_acceptance_evidence_links l
          JOIN planning_evidence e ON e.project_id=l.project_id AND e.id=l.evidence_id
          JOIN planning_evidence_versions v ON v.project_id=l.project_id AND v.evidence_id=l.evidence_id
            AND v.version_no=l.evidence_version_no
          WHERE l.project_id=? AND l.evaluation_id=? AND
            (e.current_version_no <> l.evidence_version_no OR v.verification_status <> 'verified') LIMIT 1`)
          .get(projectId, normalized.evaluationId);
        if (invalid) throw Error('Acceptance Evidence changed or is no longer verified; evaluate again');
        const links = db.prepare(`SELECT evidence_id AS id, evidence_version_no AS version FROM planning_acceptance_evidence_links
          WHERE project_id=? AND evaluation_id=?`).all(projectId, normalized.evaluationId) as Array<{id: string; version: number}>;
        if (links.some(link => !trustedEvidence(db, projectId, link.id, link.version, normalized.goalId, normalized.goalVersionNo) || !evidenceSupportsGoal(db, projectId, link.id, link.version, normalized.goalId, normalized.goalVersionNo))) {
          throw Error('Acceptance Evidence no longer supports the Goal; evaluate again');
        }
      }
      const head = db.prepare(`SELECT decision_version AS decisionVersion FROM planning_acceptance_decision_heads
        WHERE project_id = ? AND goal_id = ? AND goal_version_no = ?`).get(projectId, normalized.goalId, normalized.goalVersionNo) as
        { decisionVersion: number } | undefined;
      const currentVersion = head?.decisionVersion ?? 0;
      if (currentVersion !== normalized.expectedDecisionVersion) return null;
      const next = currentVersion + 1; const id = randomUUID(); const commandId = randomUUID(); const now = new Date().toISOString();
      db.prepare(`INSERT INTO planning_acceptance_command_ids (command_id, project_id, command_type, created_at)
        VALUES (?, ?, 'decision', ?)`).run(commandId, projectId, now);
      db.prepare(`INSERT INTO planning_acceptance_records
        (id, project_id, goal_id, goal_version_no, decision_version, evaluation_id, outcome, decider_id, reason,
         decided_at, created_at, command_id, idempotency_key, request_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, projectId, normalized.goalId, normalized.goalVersionNo,
        next, normalized.evaluationId, normalized.outcome, event.actor.id.trim(), normalized.reason,
        normalized.decidedAt, now, commandId, normalized.idempotencyKey, requestHash);
      if (head) {
        const changed = db.prepare(`UPDATE planning_acceptance_decision_heads SET decision_version = ?, current_record_id = ?, updated_at = ?
          WHERE project_id = ? AND goal_id = ? AND goal_version_no = ? AND decision_version = ?`)
          .run(next, id, now, projectId, normalized.goalId, normalized.goalVersionNo, currentVersion).changes;
        if (changed !== 1) throw new Error('Acceptance decision version is stale');
      } else {
        db.prepare(`INSERT INTO planning_acceptance_decision_heads
          (project_id, goal_id, goal_version_no, decision_version, current_record_id, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
          .run(projectId, normalized.goalId, normalized.goalVersionNo, next, id, now);
      }
      appendDomainEvent(db, { ...event, projectId, causationId: commandId, aggregateType: 'AcceptanceDecision',
        aggregateId: `${normalized.goalId}:${normalized.goalVersionNo}`, aggregateVersion: next,
        eventType: normalized.outcome === 'accepted' ? 'AcceptanceRecorded' : 'AcceptanceRejected',
        payload: { schema_version: 1, commandId, goalId: normalized.goalId, goalVersionNo: normalized.goalVersionNo,
          evaluationId: normalized.evaluationId, decisionVersion: next, outcome: normalized.outcome, requestHash } });
      return this.getDecisionById(projectId, id, db)!;
    });
  }

  getCurrentAcceptanceDecision(projectId: string, goalId: string, goalVersionNo: number): AcceptanceDecisionCurrent | null {
    positiveInteger(goalVersionNo, 'Goal Version');
    return this.core.read(db => {
      const row = db.prepare(`SELECT h.decision_version AS aggregateVersion, r.id FROM planning_acceptance_decision_heads h
        JOIN planning_acceptance_records r ON r.project_id = h.project_id AND r.goal_id = h.goal_id
          AND r.goal_version_no = h.goal_version_no AND r.id = h.current_record_id
        WHERE h.project_id = ? AND h.goal_id = ? AND h.goal_version_no = ?`).get(projectId, goalId, goalVersionNo) as
        { aggregateVersion: number; id: string } | undefined;
      if (!row) return null;
      const current = this.getDecisionById(projectId, row.id, db)!;
      return { projectId, goalId, goalVersionNo, aggregateVersion: Number(row.aggregateVersion), current };
    });
  }

  listAcceptanceDecisions(projectId: string, goalId: string, goalVersionNo: number, offset = 0, limit = 50): AcceptanceDecisionPage {
    validatePage(offset, limit, 'Acceptance Decision'); positiveInteger(goalVersionNo, 'Goal Version');
    return this.core.read(db => {
      const total = Number((db.prepare(`SELECT count(*) AS count FROM planning_acceptance_records
        WHERE project_id = ? AND goal_id = ? AND goal_version_no = ?`).get(projectId, goalId, goalVersionNo) as { count: number }).count);
      const rows = db.prepare(`SELECT id FROM planning_acceptance_records WHERE project_id = ? AND goal_id = ? AND goal_version_no = ?
        ORDER BY decision_version DESC LIMIT ? OFFSET ?`).all(projectId, goalId, goalVersionNo, limit, offset) as Array<{ id: string }>;
      return { decisions: rows.map(row => this.getDecisionById(projectId, row.id, db)!), offset, limit, total,
        nextOffset: offset + rows.length < total ? offset + rows.length : null };
    });
  }

  private getDecisionById(projectId: string, id: string, database: Database.Database): AcceptanceDecisionRecord | null {
    const row = database.prepare(`SELECT ${decisionSelection} FROM planning_acceptance_records WHERE project_id = ? AND id = ?`)
      .get(projectId, id) as Record<string, unknown> | undefined;
    return row ? mapDecision(row) : null;
  }
}

function validatePage(offset: number, limit: number, label: string): void {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new Error(`${label} pagination is invalid`);
  }
}
