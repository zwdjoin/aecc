import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { CoreDatabase } from './core-database.js';
import { appendDomainEvent, type DomainEventContext } from './domain-events.js';
import { consumeEvidenceProof, persistEvidenceAttestation, type EvidenceProof } from './evidence-trust.js';
import type { JsonObject } from './planning-repository.js';

export type EvidenceSourceKind = 'git' | 'github' | 'ci' | 'test_report' | 'maef' | 'manual' | 'provider' | 'other';
export type ArtifactLocatorKind = 'repo_path' | 'commit' | 'url' | 'run_id' | 'record_id' | 'opaque';
export type ArtifactObservationOutcome = 'read' | 'unavailable' | 'hash_matched' | 'hash_mismatched';
export type EvidenceVerificationStatus = 'unverified' | 'verified' | 'rejected' | 'disputed' | 'expired';

export interface ArtifactReferenceInput {
  sourceKind: EvidenceSourceKind;
  locatorKind: ArtifactLocatorKind;
  locator: string;
  sourceVersion?: string | null;
  mediaType?: string | null;
  contentSummary?: string | null;
  claimedSha256?: string | null;
  producedAt?: string | null;
  observedAt?: string;
}

export interface EvidenceSourceInput {
  sourceKind: EvidenceSourceKind;
  sourceRef: string;
  sourceVersion?: string | null;
  observedAt?: string | null;
}

export interface EvidenceSubjectInput {
  subjectType: 'goal' | 'goal_version' | 'requirement_reference' | 'requirement_snapshot' |
    'task' | 'git_commit' | 'pull_request' | 'ci_run' | 'test_report' | 'maef_record';
  subjectId: string;
  subjectVersion?: string | null;
  relation: string;
}

export interface EvidenceArtifactInput { artifactId: string; relation: string; }

export interface EvidenceVersionInput {
  claim: string;
  sources: EvidenceSourceInput[];
  subjects?: EvidenceSubjectInput[];
  artifacts?: EvidenceArtifactInput[];
  producedAt?: string | null;
  observedAt?: string;
}

export interface ArtifactObservationInput {
  outcome: ArtifactObservationOutcome;
  method: string;
  observedSha256?: string | null;
  detail?: JsonObject;
  observedAt?: string;
}

export interface ArtifactObservationRecord extends ArtifactObservationInput {
  id: string;
  projectId: string;
  artifactId: string;
  observerId: string;
  observedSha256: string | null;
  detail: JsonObject;
  observedAt: string;
}

export interface ArtifactReferenceRecord extends ArtifactReferenceInput {
  id: string;
  projectId: string;
  sourceVersion: string | null;
  mediaType: string | null;
  contentSummary: string | null;
  claimedSha256: string | null;
  producedAt: string | null;
  observedAt: string;
  registeredAt: string;
  everRead: boolean;
  latestObservation: ArtifactObservationRecord | null;
  observations: ArtifactObservationRecord[];
  observationsTotal: number;
  observationsNextOffset: number | null;
}

export interface EvidenceSourceRecord extends EvidenceSourceInput {
  sourceVersion: string | null;
  observedAt: string | null;
}

export interface EvidenceSubjectRecord extends EvidenceSubjectInput { subjectVersion: string | null; }
export interface EvidenceArtifactRecord extends EvidenceArtifactInput {}

export interface EvidenceVersionRecord extends EvidenceVersionInput {
  id: string;
  evidenceId: string;
  projectId: string;
  versionNo: number;
  verificationStatus: EvidenceVerificationStatus;
  verifierId: string | null;
  verificationMethod: string | null;
  verificationResult: string | null;
  contentHash: string;
  createdAt: string;
  createdBy: string | null;
  attestation: { kind: 'provider' | 'human'; verifierId: string; verifiedAt: string; scope: string; basis: string } | null;
  producedAt: string | null;
  observedAt: string;
  sources: EvidenceSourceRecord[];
  subjects: EvidenceSubjectRecord[];
  artifacts: EvidenceArtifactRecord[];
}

export interface EvidenceRecord {
  id: string;
  projectId: string;
  aggregateVersion: number;
  currentVersionNo: number;
  createdAt: string;
  updatedAt: string;
  current: EvidenceVersionRecord;
}

export interface EvidencePage {
  evidence: EvidenceRecord[];
  offset: number;
  limit: number;
  total: number;
  nextOffset: number | null;
}

export interface EvidenceVersionPage {
  versions: EvidenceVersionRecord[];
  offset: number;
  limit: number;
  total: number;
  nextOffset: number | null;
}

export interface EvidenceQuery {
  offset?: number;
  limit?: number;
  verificationStatus?: EvidenceVerificationStatus;
  subjectType?: EvidenceSubjectInput['subjectType'];
  subjectId?: string;
  sourceKind?: EvidenceSourceKind;
}

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${stable(object[key])}`).join(',')}}`;
}

function hash(value: unknown): string { return createHash('sha256').update(stable(value)).digest('hex'); }
function compareText(a: string, b: string): number { return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')); }

function containsCredentialParameter(url: URL): boolean {
  const credentialNames = new Set(['token', 'secret', 'password', 'passwd', 'key', 'code', 'sig', 'signature',
    'authorization', 'auth', 'credential', 'jwt', 'bearer', 'session']);
  return [...url.searchParams.keys()].some(name => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase().split(/[_-]+/).some(part => credentialNames.has(part)));
}

function text(value: unknown, name: string, max: number): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`${name} is invalid`);
}

function optionalText(value: unknown, name: string, max: number): void {
  if (value !== undefined && value !== null && (typeof value !== 'string' || value.length > max)) throw new Error(`${name} is invalid`);
}

export function normalizeEvidenceTime(value: string | null | undefined, required = true): string | null {
  if (value === undefined || value === null) {
    if (required) throw new Error('Evidence time is required');
    return null;
  }
  if (typeof value !== 'string' || !value.trim()) throw new Error('Evidence time is invalid');
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new Error('Evidence time is invalid');
  return parsed.toISOString();
}

function objectJson(value: JsonObject | undefined, name: string): JsonObject {
  const result = value ?? { schema_version: 1 };
  if (!result || typeof result !== 'object' || Array.isArray(result) || result.schema_version !== 1) throw new Error(`${name} is invalid`);
  if (Buffer.byteLength(stable(result), 'utf8') > 16_000) throw new Error(`${name} is too large`);
  return result;
}

function validateArtifactInput(input: ArtifactReferenceInput): void {
  if (!['git', 'github', 'ci', 'test_report', 'maef', 'manual', 'provider', 'other'].includes(input.sourceKind)) throw new Error('Artifact source kind is invalid');
  if (!['repo_path', 'commit', 'url', 'run_id', 'record_id', 'opaque'].includes(input.locatorKind)) throw new Error('Artifact locator kind is invalid');
  text(input.locator, 'Artifact locator', 2048);
  if (input.locatorKind === 'url') {
    let url: URL;
    try { url = new URL(input.locator); } catch { throw new Error('Artifact URL is invalid'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || containsCredentialParameter(url)) {
      throw new Error('Artifact URL must not contain credentials or fragments');
    }
  }
  optionalText(input.sourceVersion, 'Artifact source version', 500);
  optionalText(input.mediaType, 'Artifact media type', 255);
  optionalText(input.contentSummary, 'Artifact summary', 2000);
  if (input.claimedSha256 !== undefined && input.claimedSha256 !== null && !/^[a-f0-9]{64}$/.test(input.claimedSha256)) throw new Error('Artifact SHA-256 is invalid');
  normalizeEvidenceTime(input.producedAt, false);
  normalizeEvidenceTime(input.observedAt, false);
}

function normalizeVersionInput(input: EvidenceVersionInput): EvidenceVersionInput {
  text(input.claim, 'Evidence claim', 8000);
  if (!Array.isArray(input.sources) || input.sources.length < 1 || input.sources.length > 32) throw new Error('Evidence requires 1 to 32 sources');
  if (!Array.isArray(input.subjects ?? []) || (input.subjects?.length ?? 0) > 64) throw new Error('Evidence subjects are invalid');
  if (!Array.isArray(input.artifacts ?? []) || (input.artifacts?.length ?? 0) > 64) throw new Error('Evidence artifacts are invalid');
  const sources = input.sources.map(source => {
    if (!['git', 'github', 'ci', 'test_report', 'maef', 'manual', 'provider', 'other'].includes(source.sourceKind)) throw new Error('Evidence source kind is invalid');
    text(source.sourceRef, 'Evidence source reference', 2048);
    optionalText(source.sourceVersion, 'Evidence source version', 500);
    normalizeEvidenceTime(source.observedAt, false);
    return { sourceKind: source.sourceKind, sourceRef: source.sourceRef.trim(), sourceVersion: source.sourceVersion?.trim() || null,
      observedAt: normalizeEvidenceTime(source.observedAt, false) };
  }).sort((a, b) => compareText(a.sourceKind, b.sourceKind) || compareText(a.sourceRef, b.sourceRef) ||
    compareText(a.sourceVersion ?? '', b.sourceVersion ?? '') || compareText(a.observedAt ?? '', b.observedAt ?? ''));
  if (new Set(sources.map(item => `${item.sourceKind}\0${item.sourceRef}`)).size !== sources.length) throw new Error('Evidence sources must be unique');
  const subjects = (input.subjects ?? []).map(subject => {
    if (!['goal', 'goal_version', 'requirement_reference', 'requirement_snapshot', 'task', 'git_commit', 'pull_request', 'ci_run', 'test_report', 'maef_record'].includes(subject.subjectType)) throw new Error('Evidence subject type is invalid');
    text(subject.subjectId, 'Evidence subject ID', 500);
    optionalText(subject.subjectVersion, 'Evidence subject version', 500);
    text(subject.relation, 'Evidence subject relation', 160);
    if (subject.subjectType === 'goal_version' && (!subject.subjectVersion || !/^[1-9]\d*$/.test(subject.subjectVersion))) throw new Error('Goal Version subject requires a positive version');
    return { subjectType: subject.subjectType, subjectId: subject.subjectId.trim(), subjectVersion: subject.subjectVersion?.trim() || null, relation: subject.relation.trim() };
  }).sort((a, b) => compareText(a.subjectType, b.subjectType) || compareText(a.subjectId, b.subjectId) ||
    compareText(a.relation, b.relation) || compareText(a.subjectVersion ?? '', b.subjectVersion ?? ''));
  if (new Set(subjects.map(item => `${item.subjectType}\0${item.subjectId}\0${item.relation}`)).size !== subjects.length) throw new Error('Evidence subjects must be unique');
  const artifacts = (input.artifacts ?? []).map(artifact => {
    text(artifact.artifactId, 'Evidence Artifact ID', 100);
    text(artifact.relation, 'Evidence Artifact relation', 160);
    return { artifactId: artifact.artifactId.trim(), relation: artifact.relation.trim() };
  }).sort((a, b) => compareText(a.artifactId, b.artifactId) || compareText(a.relation, b.relation));
  if (new Set(artifacts.map(item => `${item.artifactId}\0${item.relation}`)).size !== artifacts.length) throw new Error('Evidence Artifacts must be unique');
  return { claim: input.claim.trim(), sources, subjects, artifacts,
    producedAt: normalizeEvidenceTime(input.producedAt, false), observedAt: normalizeEvidenceTime(input.observedAt ?? new Date().toISOString()) ?? undefined };
}

const artifactSelection = `id, project_id AS projectId, source_kind AS sourceKind, locator_kind AS locatorKind,
  locator, source_version AS sourceVersion, media_type AS mediaType, content_summary AS contentSummary,
  claimed_sha256 AS claimedSha256, produced_at AS producedAt, observed_at AS observedAt, registered_at AS registeredAt`;

const evidenceSelection = `id, project_id AS projectId, aggregate_version AS aggregateVersion,
  current_version_no AS currentVersionNo, created_at AS createdAt, updated_at AS updatedAt`;

const versionSelection = `id, project_id AS projectId, evidence_id AS evidenceId, version_no AS versionNo,
  claim, verification_status AS verificationStatus, produced_at AS producedAt, observed_at AS observedAt,
  verifier_id AS verifierId, verification_method AS verificationMethod, verification_result AS verificationResult,
  content_hash AS contentHash, created_at AS createdAt`;

/** Hash the stored content and links using the same canonical form as registration. */
export function evidenceVersionIntegrity(version: EvidenceVersionRecord): boolean {
  const normalized = normalizeVersionInput(version);
  const extra = version.verificationStatus === 'unverified' ? {} : {
    verifierId: version.verifierId, method: version.verificationMethod, result: version.verificationResult
  };
  return hash({ ...normalized, verificationStatus: version.verificationStatus, ...extra }) === version.contentHash;
}

/** A status alone is never proof. Attested versions and their links are immutable. */
export function trustedEvidence(db: Database.Database, projectId: string, id: string, version: number,
  goalId: string, goalVersion: number): boolean {
  const receipt = db.prepare(`SELECT a.kind, a.scope FROM planning_evidence_attestations a
    JOIN planning_evidence_versions v ON v.project_id=a.project_id AND v.evidence_id=a.evidence_id
      AND v.version_no=a.version_no AND v.content_hash=a.content_hash AND v.verifier_id=a.verifier_id
    JOIN planning_evidence e ON e.project_id=v.project_id AND e.id=v.evidence_id
    WHERE a.project_id=? AND a.evidence_id=? AND a.version_no=? AND v.verification_status='verified'
      AND e.current_version_no=v.version_no`).get(projectId, id, version) as {kind: string; scope: string} | undefined;
  return !!receipt && (receipt.kind === 'provider' || receipt.scope === `goal:${goalId}:version:${goalVersion}`);
}

export class EvidenceRegistryRepository {
  constructor(private readonly core: CoreDatabase) {}

  registerArtifact(projectId: string, input: ArtifactReferenceInput, event: DomainEventContext): ArtifactReferenceRecord {
    validateArtifactInput(input);
    const id = randomUUID();
    const registeredAt = new Date().toISOString();
    const normalized = { ...input, sourceVersion: input.sourceVersion?.trim() || null, mediaType: input.mediaType?.trim() || null,
      contentSummary: input.contentSummary?.trim() || null, claimedSha256: input.claimedSha256 ?? null,
      producedAt: normalizeEvidenceTime(input.producedAt, false), observedAt: normalizeEvidenceTime(input.observedAt ?? new Date().toISOString()) };
    this.core.transaction(db => {
      db.prepare(`INSERT INTO planning_artifact_references
        (id, project_id, source_kind, locator_kind, locator, source_version, media_type, content_summary,
         claimed_sha256, produced_at, observed_at, registered_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, projectId, normalized.sourceKind, normalized.locatorKind,
        normalized.locator.trim(), normalized.sourceVersion, normalized.mediaType, normalized.contentSummary,
        normalized.claimedSha256, normalized.producedAt, normalized.observedAt, registeredAt);
      appendDomainEvent(db, { ...event, projectId, aggregateType: 'ArtifactReference', aggregateId: id, aggregateVersion: 1,
        eventType: 'ArtifactRegistered', payload: { schema_version: 1, sourceKind: normalized.sourceKind,
          locatorKind: normalized.locatorKind, claimedSha256: normalized.claimedSha256 } });
    });
    return this.getArtifact(projectId, id)!;
  }

  recordArtifactObservation(projectId: string, artifactId: string, observerId: string,
    input: ArtifactObservationInput, event: DomainEventContext): ArtifactReferenceRecord | null {
    text(observerId, 'Artifact observer', 200);
    if (!['read', 'unavailable', 'hash_matched', 'hash_mismatched'].includes(input.outcome)) throw new Error('Artifact observation outcome is invalid');
    text(input.method, 'Artifact observation method', 500);
    if (input.observedSha256 !== undefined && input.observedSha256 !== null && !/^[a-f0-9]{64}$/.test(input.observedSha256)) throw new Error('Observed SHA-256 is invalid');
    if (['hash_matched', 'hash_mismatched'].includes(input.outcome) && !input.observedSha256) throw new Error('Hash observation requires observed SHA-256');
    const observedAt = normalizeEvidenceTime(input.observedAt ?? new Date().toISOString()) as string;
    const detail = objectJson(input.detail, 'Artifact observation detail');
    const id = randomUUID();
    this.core.transaction(db => {
      const artifact = db.prepare('SELECT claimed_sha256 FROM planning_artifact_references WHERE project_id = ? AND id = ?').get(projectId, artifactId) as { claimed_sha256: string | null } | undefined;
      if (!artifact) return;
      if (input.outcome === 'hash_matched' && (!artifact.claimed_sha256 || artifact.claimed_sha256 !== input.observedSha256)) {
        throw new Error('Observed SHA-256 does not match the claimed Artifact digest');
      }
      if (input.outcome === 'hash_mismatched' && (!artifact.claimed_sha256 || artifact.claimed_sha256 === input.observedSha256)) {
        throw new Error('Observed SHA-256 does not differ from the claimed Artifact digest');
      }
      db.prepare(`INSERT INTO planning_artifact_observations
        (id, project_id, artifact_id, outcome, observer_id, method, observed_sha256, detail_json, observed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, projectId, artifactId, input.outcome, observerId.trim(), input.method.trim(),
        input.observedSha256 ?? null, stable(detail), observedAt);
      appendDomainEvent(db, { ...event, projectId, aggregateType: 'ArtifactObservation', aggregateId: id, aggregateVersion: 1,
        eventType: 'ArtifactObserved', payload: { schema_version: 1, artifactId, outcome: input.outcome,
          observerId: observerId.trim(), method: input.method.trim(), observedSha256: input.observedSha256 ?? null } });
    });
    return this.getArtifact(projectId, artifactId);
  }

  createEvidence(projectId: string, input: EvidenceVersionInput, event: DomainEventContext): EvidenceRecord {
    const normalized = normalizeVersionInput(input);
    const id = randomUUID();
    const versionId = randomUUID();
    const now = new Date().toISOString();
    const contentHash = hash({ ...normalized, verificationStatus: 'unverified' });
    this.core.transaction(db => {
      db.prepare(`INSERT INTO planning_evidence (id, project_id, aggregate_version, current_version_no, created_at, updated_at)
        VALUES (?, ?, 1, 1, ?, ?)`).run(id, projectId, now, now);
      db.prepare(`INSERT INTO planning_evidence_versions
        (id, project_id, evidence_id, version_no, claim, verification_status, produced_at, observed_at,
         verifier_id, verification_method, verification_result, content_hash, created_at)
        VALUES (?, ?, ?, 1, ?, 'unverified', ?, ?, NULL, NULL, NULL, ?, ?)`).run(versionId, projectId, id,
        normalized.claim, normalized.producedAt ?? null, normalized.observedAt, contentHash, now);
      this.insertLinks(db, projectId, id, 1, normalized);
      appendDomainEvent(db, { ...event, projectId, aggregateType: 'Evidence', aggregateId: id, aggregateVersion: 1,
        eventType: 'EvidenceCreated', payload: { schema_version: 1, versionId, contentHash,
          sourceCount: normalized.sources.length, subjectCount: normalized.subjects?.length ?? 0,
          artifactCount: normalized.artifacts?.length ?? 0, verificationStatus: 'unverified' } });
    });
    return this.getEvidence(projectId, id)!;
  }

  verifyEvidence(projectId: string, id: string, expectedVersion: number,
    status: Exclude<EvidenceVerificationStatus, 'unverified'>, verifierId: string, method: string, result: string,
    observedAt: string, event: DomainEventContext, proof?: EvidenceProof): EvidenceRecord | null {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Expected Evidence version is invalid');
    if (!['verified', 'rejected', 'disputed', 'expired'].includes(status)) throw new Error('Evidence verification status is invalid');
    text(verifierId, 'Evidence verifier', 200); text(method, 'Evidence verification method', 500); text(result, 'Evidence verification result', 4000);
    const timestamp = normalizeEvidenceTime(observedAt) as string;
    return this.core.transaction(db => {
      const current = db.prepare(`SELECT e.aggregate_version, e.current_version_no, v.id AS versionId, v.claim,
        v.produced_at AS producedAt, v.verification_status AS verificationStatus FROM planning_evidence e JOIN planning_evidence_versions v
        ON v.project_id = e.project_id AND v.evidence_id = e.id AND v.version_no = e.current_version_no
        WHERE e.project_id = ? AND e.id = ?`).get(projectId, id) as
        { aggregate_version: number; current_version_no: number; versionId: string; claim: string; producedAt: string | null;
          verificationStatus: EvidenceVerificationStatus } | undefined;
      if (!current || current.aggregate_version !== expectedVersion) return null;
      const transitions: Record<EvidenceVerificationStatus, EvidenceVerificationStatus[]> = {
        unverified: ['verified', 'rejected', 'disputed', 'expired'], verified: ['disputed', 'expired'],
        rejected: ['disputed', 'expired'], disputed: ['verified', 'rejected', 'expired'], expired: []
      };
      const legacyReverification = current.verificationStatus === 'verified' && status === 'verified' && !!proof &&
        !db.prepare('SELECT 1 FROM planning_evidence_attestations WHERE project_id=? AND evidence_id=? AND version_no=?')
          .get(projectId, id, current.current_version_no);
      if (!legacyReverification && !transitions[current.verificationStatus].includes(status)) throw new Error('Evidence verification transition is invalid');
      const original = this.version(db, projectId, id, current.current_version_no)!;
      if (!evidenceVersionIntegrity(original)) throw new Error('Evidence content integrity is invalid');
      const attestation = status === 'verified'
        ? consumeEvidenceProof(proof, projectId, id, expectedVersion, original.contentHash, verifierId) : null;
      const next = expectedVersion + 1;
      const nextId = randomUUID();
      const now = new Date().toISOString();
      const sources = this.sources(db, projectId, id, current.current_version_no);
      const subjects = this.subjects(db, projectId, id, current.current_version_no);
      const artifacts = this.artifacts(db, projectId, id, current.current_version_no);
      const versionInput: EvidenceVersionInput = { claim: current.claim, sources, subjects, artifacts,
        producedAt: current.producedAt, observedAt: timestamp };
      const contentHash = hash({ ...normalizeVersionInput(versionInput), verificationStatus: status,
        verifierId: verifierId.trim(), method: method.trim(), result: result.trim() });
      db.prepare(`INSERT INTO planning_evidence_versions
        (id, project_id, evidence_id, version_no, claim, verification_status, produced_at, observed_at,
         verifier_id, verification_method, verification_result, content_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(nextId, projectId, id, next, current.claim, status,
        current.producedAt, timestamp, verifierId.trim(), method.trim(), result.trim(), contentHash, now);
      this.insertLinks(db, projectId, id, next, normalizeVersionInput(versionInput));
      if (attestation) {
        persistEvidenceAttestation(db, () => db.prepare(`INSERT INTO planning_evidence_attestations
          (project_id,evidence_id,version_no,content_hash,kind,verifier_id,verified_at,scope,basis)
          VALUES (?,?,?,?,?,?,?,?,?)`).run(projectId, id, next, contentHash, attestation.kind, verifierId,
            now, attestation.scope, attestation.basis));
      }
      const updated = db.prepare(`UPDATE planning_evidence SET aggregate_version = ?, current_version_no = ?, updated_at = ?
        WHERE project_id = ? AND id = ? AND aggregate_version = ?`).run(next, next, now, projectId, id, expectedVersion).changes === 1;
      if (!updated) return null;
      appendDomainEvent(db, { ...event, projectId, aggregateType: 'Evidence', aggregateId: id, aggregateVersion: next,
        eventType: status === 'verified' ? 'EvidenceVerified' : status === 'rejected' ? 'EvidenceRejected' : 'EvidenceStatusChanged',
        payload: { schema_version: 1, versionId: nextId, previousVersion: expectedVersion,
          verificationStatus: status, verifierId: verifierId.trim(), method: method.trim(), result: result.trim(), contentHash } });
      return this.getEvidence(projectId, id, db);
    });
  }

  getEvidence(projectId: string, id: string, database?: Database.Database): EvidenceRecord | null {
    const read = (db: Database.Database): EvidenceRecord | null => {
      const row = db.prepare(`SELECT ${evidenceSelection} FROM planning_evidence WHERE project_id = ? AND id = ?`).get(projectId, id) as Record<string, unknown> | undefined;
      if (!row) return null;
      return { ...this.mapEvidence(row, db), current: this.version(db, projectId, id, Number(row.currentVersionNo))! };
    };
    return database ? read(database) : this.core.read(read);
  }

  evidenceVersions(projectId: string, id: string, offset = 0, limit = 50): EvidenceVersionPage {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Evidence version pagination is invalid');
    return this.core.read(db => {
      const total = Number((db.prepare(`SELECT count(*) AS count FROM planning_evidence_versions WHERE project_id = ? AND evidence_id = ?`)
        .get(projectId, id) as { count: number }).count);
      const rows = db.prepare(`SELECT version_no AS versionNo FROM planning_evidence_versions
        WHERE project_id = ? AND evidence_id = ? ORDER BY version_no LIMIT ? OFFSET ?`).all(projectId, id, limit, offset) as Array<{ versionNo: number }>;
      return { versions: rows.map(row => this.version(db, projectId, id, Number(row.versionNo))!), offset, limit, total,
        nextOffset: offset + rows.length < total ? offset + rows.length : null };
    });
  }

  listEvidence(projectId: string, query: EvidenceQuery = {}): EvidencePage {
    const offset = query.offset ?? 0; const limit = query.limit ?? 50;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Evidence pagination is invalid');
    if (query.verificationStatus && !['unverified', 'verified', 'rejected', 'disputed', 'expired'].includes(query.verificationStatus)) throw new Error('Evidence status filter is invalid');
    const clauses = ['e.project_id = ?']; const params: unknown[] = [projectId];
    if (query.verificationStatus) { clauses.push('v.verification_status = ?'); params.push(query.verificationStatus); }
    if (query.subjectType) { clauses.push('EXISTS (SELECT 1 FROM planning_evidence_subjects s WHERE s.project_id = e.project_id AND s.evidence_id = e.id AND s.evidence_version_no = e.current_version_no AND s.subject_type = ?)'); params.push(query.subjectType); }
    if (query.subjectId) { clauses.push('EXISTS (SELECT 1 FROM planning_evidence_subjects s WHERE s.project_id = e.project_id AND s.evidence_id = e.id AND s.evidence_version_no = e.current_version_no AND s.subject_id = ?)'); params.push(query.subjectId); }
    if (query.sourceKind) { clauses.push('EXISTS (SELECT 1 FROM planning_evidence_sources s WHERE s.project_id = e.project_id AND s.evidence_id = e.id AND s.evidence_version_no = e.current_version_no AND s.source_kind = ?)'); params.push(query.sourceKind); }
    const where = clauses.join(' AND ');
    return this.core.read(db => {
      const total = Number((db.prepare(`SELECT count(*) AS count FROM planning_evidence e JOIN planning_evidence_versions v
        ON v.project_id = e.project_id AND v.evidence_id = e.id AND v.version_no = e.current_version_no WHERE ${where}`).get(...params) as { count: number }).count);
      const rows = db.prepare(`SELECT e.id, e.project_id AS projectId, e.aggregate_version AS aggregateVersion,
        e.current_version_no AS currentVersionNo, e.created_at AS createdAt, e.updated_at AS updatedAt
        FROM planning_evidence e JOIN planning_evidence_versions v
        ON v.project_id = e.project_id AND v.evidence_id = e.id AND v.version_no = e.current_version_no
        WHERE ${where} ORDER BY e.updated_at DESC, e.id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset) as Array<Record<string, unknown>>;
      return { evidence: rows.map(row => ({ ...this.mapEvidence(row, db), current: this.version(db, projectId, String(row.id), Number(row.currentVersionNo))! })),
        offset, limit, total, nextOffset: offset + rows.length < total ? offset + rows.length : null };
    });
  }

  listArtifacts(projectId: string, offset = 0, limit = 50): { artifacts: ArtifactReferenceRecord[]; offset: number; limit: number; total: number; nextOffset: number | null } {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Artifact pagination is invalid');
    return this.core.read(db => {
      const total = Number((db.prepare('SELECT count(*) AS count FROM planning_artifact_references WHERE project_id = ?').get(projectId) as { count: number }).count);
      const rows = db.prepare(`SELECT ${artifactSelection} FROM planning_artifact_references WHERE project_id = ?
        ORDER BY registered_at DESC, id DESC LIMIT ? OFFSET ?`).all(projectId, limit, offset) as Array<Record<string, unknown>>;
      const artifacts = rows.map(row => this.mapArtifact(db, projectId, row));
      return { artifacts, offset, limit, total, nextOffset: offset + rows.length < total ? offset + rows.length : null };
    });
  }

  getArtifact(projectId: string, id: string, offset = 0, limit = 20): ArtifactReferenceRecord | null {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Artifact observation pagination is invalid');
    return this.core.read(db => {
      const row = db.prepare(`SELECT ${artifactSelection} FROM planning_artifact_references WHERE project_id = ? AND id = ?`).get(projectId, id) as Record<string, unknown> | undefined;
      return row ? this.mapArtifact(db, projectId, row, offset, limit) : null;
    });
  }

  private mapArtifact(db: Database.Database, projectId: string, row: Record<string, unknown>, offset = 0, limit = 20): ArtifactReferenceRecord {
    const total = Number((db.prepare('SELECT count(*) AS count FROM planning_artifact_observations WHERE project_id = ? AND artifact_id = ?')
      .get(projectId, String(row.id)) as { count: number }).count);
    const observations = db.prepare(`SELECT id, project_id AS projectId, artifact_id AS artifactId, outcome,
      observer_id AS observerId, method, observed_sha256 AS observedSha256, detail_json AS detailJson, observed_at AS observedAt
      FROM planning_artifact_observations WHERE project_id = ? AND artifact_id = ? ORDER BY observed_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(projectId, String(row.id), limit, offset) as Array<Record<string, unknown>>;
    const mapped = observations.map(item => ({ id: String(item.id), projectId: String(item.projectId), artifactId: String(item.artifactId),
      outcome: String(item.outcome) as ArtifactObservationOutcome, observerId: String(item.observerId), method: String(item.method),
      observedSha256: item.observedSha256 === null ? null : String(item.observedSha256), detail: JSON.parse(String(item.detailJson)) as JsonObject,
      observedAt: String(item.observedAt) }));
    const everRead = Number((db.prepare(`SELECT count(*) AS count FROM planning_artifact_observations
      WHERE project_id = ? AND artifact_id = ? AND outcome IN ('read', 'hash_matched', 'hash_mismatched')`).get(projectId, String(row.id)) as { count: number }).count) > 0;
    const latestRow = db.prepare(`SELECT id, project_id AS projectId, artifact_id AS artifactId, outcome,
      observer_id AS observerId, method, observed_sha256 AS observedSha256, detail_json AS detailJson, observed_at AS observedAt
      FROM planning_artifact_observations WHERE project_id = ? AND artifact_id = ? ORDER BY observed_at DESC, id DESC LIMIT 1`).get(projectId, String(row.id)) as Record<string, unknown> | undefined;
    const latest = latestRow ? { id: String(latestRow.id), projectId: String(latestRow.projectId), artifactId: String(latestRow.artifactId),
      outcome: String(latestRow.outcome) as ArtifactObservationOutcome, observerId: String(latestRow.observerId), method: String(latestRow.method),
      observedSha256: latestRow.observedSha256 === null ? null : String(latestRow.observedSha256), detail: JSON.parse(String(latestRow.detailJson)) as JsonObject,
      observedAt: String(latestRow.observedAt) } : null;
    return { id: String(row.id), projectId: String(row.projectId), sourceKind: String(row.sourceKind) as EvidenceSourceKind,
      locatorKind: String(row.locatorKind) as ArtifactLocatorKind, locator: String(row.locator),
      sourceVersion: row.sourceVersion === null ? null : String(row.sourceVersion), mediaType: row.mediaType === null ? null : String(row.mediaType),
      contentSummary: row.contentSummary === null ? null : String(row.contentSummary), claimedSha256: row.claimedSha256 === null ? null : String(row.claimedSha256),
      producedAt: row.producedAt === null ? null : String(row.producedAt), observedAt: String(row.observedAt), registeredAt: String(row.registeredAt),
      everRead, latestObservation: latest, observations: mapped, observationsTotal: total,
      observationsNextOffset: offset + mapped.length < total ? offset + mapped.length : null };
  }

  private mapEvidence(row: Record<string, unknown>, _db: Database.Database): Omit<EvidenceRecord, 'current'> {
    return { id: String(row.id), projectId: String(row.projectId), aggregateVersion: Number(row.aggregateVersion),
      currentVersionNo: Number(row.currentVersionNo), createdAt: String(row.createdAt), updatedAt: String(row.updatedAt) };
  }

  private version(db: Database.Database, projectId: string, evidenceId: string, versionNo: number): EvidenceVersionRecord | null {
    const row = db.prepare(`SELECT ${versionSelection} FROM planning_evidence_versions WHERE project_id = ? AND evidence_id = ? AND version_no = ?`).get(projectId, evidenceId, versionNo) as Record<string, unknown> | undefined;
    if (!row) return null;
    return { id: String(row.id), projectId: String(row.projectId), evidenceId: String(row.evidenceId), versionNo: Number(row.versionNo),
      claim: String(row.claim), verificationStatus: String(row.verificationStatus) as EvidenceVerificationStatus,
      producedAt: row.producedAt === null ? null : String(row.producedAt), observedAt: String(row.observedAt),
      verifierId: row.verifierId === null ? null : String(row.verifierId), verificationMethod: row.verificationMethod === null ? null : String(row.verificationMethod),
      verificationResult: row.verificationResult === null ? null : String(row.verificationResult), contentHash: String(row.contentHash), createdAt: String(row.createdAt),
      createdBy: (db.prepare(`SELECT json_extract(actor_json,'$.id') AS actor FROM integration_domain_events
        WHERE project_id=? AND aggregate_type='Evidence' AND aggregate_id=? AND aggregate_version=?`)
        .get(projectId, evidenceId, versionNo) as {actor: string} | undefined)?.actor ?? null,
      attestation: (db.prepare(`SELECT kind, verifier_id AS verifierId, verified_at AS verifiedAt, scope, basis
        FROM planning_evidence_attestations WHERE project_id=? AND evidence_id=? AND version_no=?`)
        .get(projectId, evidenceId, versionNo) as EvidenceVersionRecord['attestation'] | undefined) ?? null,
      sources: this.sources(db, projectId, evidenceId, versionNo), subjects: this.subjects(db, projectId, evidenceId, versionNo),
      artifacts: this.artifacts(db, projectId, evidenceId, versionNo) };
  }

  private sources(db: Database.Database, projectId: string, evidenceId: string, versionNo: number): EvidenceSourceRecord[] {
    return (db.prepare(`SELECT source_kind AS sourceKind, source_ref AS sourceRef, source_version AS sourceVersion, observed_at AS observedAt
      FROM planning_evidence_sources WHERE project_id = ? AND evidence_id = ? AND evidence_version_no = ? ORDER BY source_kind, source_ref`)
      .all(projectId, evidenceId, versionNo) as Array<Record<string, unknown>>).map(row => ({ sourceKind: String(row.sourceKind) as EvidenceSourceKind,
        sourceRef: String(row.sourceRef), sourceVersion: row.sourceVersion === null ? null : String(row.sourceVersion),
        observedAt: row.observedAt === null ? null : String(row.observedAt) }));
  }

  private subjects(db: Database.Database, projectId: string, evidenceId: string, versionNo: number): EvidenceSubjectRecord[] {
    return (db.prepare(`SELECT subject_type AS subjectType, subject_id AS subjectId, subject_version AS subjectVersion, relation
      FROM planning_evidence_subjects WHERE project_id = ? AND evidence_id = ? AND evidence_version_no = ? ORDER BY subject_type, subject_id, relation`)
      .all(projectId, evidenceId, versionNo) as Array<Record<string, unknown>>).map(row => ({ subjectType: String(row.subjectType) as EvidenceSubjectInput['subjectType'],
        subjectId: String(row.subjectId), subjectVersion: row.subjectVersion === null ? null : String(row.subjectVersion), relation: String(row.relation) }));
  }

  private artifacts(db: Database.Database, projectId: string, evidenceId: string, versionNo: number): EvidenceArtifactRecord[] {
    return (db.prepare(`SELECT artifact_id AS artifactId, relation FROM planning_evidence_artifacts
      WHERE project_id = ? AND evidence_id = ? AND evidence_version_no = ? ORDER BY artifact_id, relation`)
      .all(projectId, evidenceId, versionNo) as Array<Record<string, unknown>>).map(row => ({ artifactId: String(row.artifactId), relation: String(row.relation) }));
  }

  private insertLinks(db: Database.Database, projectId: string, evidenceId: string, versionNo: number, input: EvidenceVersionInput): void {
    const addSource = db.prepare(`INSERT INTO planning_evidence_sources
      (project_id, evidence_id, evidence_version_no, source_kind, source_ref, source_version, observed_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const source of input.sources) addSource.run(projectId, evidenceId, versionNo, source.sourceKind, source.sourceRef,
      source.sourceVersion ?? null, source.observedAt ?? null);
    const addSubject = db.prepare(`INSERT INTO planning_evidence_subjects
      (project_id, evidence_id, evidence_version_no, subject_type, subject_id, subject_version, relation) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const subject of input.subjects ?? []) addSubject.run(projectId, evidenceId, versionNo, subject.subjectType,
      subject.subjectId, subject.subjectVersion ?? null, subject.relation);
    const addArtifact = db.prepare(`INSERT INTO planning_evidence_artifacts
      (project_id, evidence_id, evidence_version_no, artifact_id, relation) VALUES (?, ?, ?, ?, ?)`);
    for (const artifact of input.artifacts ?? []) addArtifact.run(projectId, evidenceId, versionNo, artifact.artifactId, artifact.relation);
  }
}
