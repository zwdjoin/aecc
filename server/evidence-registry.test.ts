import { attestFixture } from './evidence-test-helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { EvidenceRegistryRepository } from './evidence-registry.js';
import { PlanningRepository, type GoalVersionInput } from './planning-repository.js';

const context = { actor: { type: 'principal' as const, id: 'evidence-tester' }, correlationId: 'evidence-request-1' };
const json = (value: Record<string, unknown> = {}) => ({ schema_version: 1 as const, ...value });
const goalVersion: GoalVersionInput = { title: 'Evidence Goal', description: 'Evidence test',
  acceptance: json({ criteria: [{ id: 'AC-1', text: 'Evidence is present' }] }), assumptions: json(),
  entryCriteria: json(), exitCriteria: json(), plannedWindow: json() };
function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  return `{${Object.keys(value as object).sort().map(key => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(',')}}`;
}
function hash(value: unknown): string { return createHash('sha256').update(stable(value)).digest('hex'); }

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-evidence-registry-'));
  const db = new CoreDatabase(join(directory, 'evidence.sqlite'));
  const projects = new ProjectRepository(db);
  const project = projects.create('Evidence project', 'evidence-project');
  const otherProject = projects.create('Other evidence project', 'other-evidence-project');
  return { directory, db, projects, project, otherProject, planning: new PlanningRepository(db), registry: new EvidenceRegistryRepository(db) };
}

test('Artifact registration, read observations, Evidence versions and Domain Events preserve honest status', async () => {
  const f = await fixture();
  try {
    const goal = f.planning.createGoal({ projectId: f.project.id, kind: 'capability', version: goalVersion });
    const digest = 'a'.repeat(64);
    const artifact = f.registry.registerArtifact(f.project.id, { sourceKind: 'test_report', locatorKind: 'repo_path',
      locator: 'docs/report.json', claimedSha256: digest, observedAt: '2026-12-27T10:00:00Z' }, context);
    assert.equal(artifact.everRead, false);
    assert.equal(artifact.latestObservation, null);
    assert.equal(artifact.claimedSha256, digest);

    const unavailable = f.registry.recordArtifactObservation(f.project.id, artifact.id, 'evidence-tester',
      { outcome: 'unavailable', method: 'repository lookup', observedAt: '2026-12-27T10:01:00Z' }, context)!;
    assert.equal(unavailable.everRead, false);
    assert.equal(unavailable.latestObservation?.outcome, 'unavailable');
    const read = f.registry.recordArtifactObservation(f.project.id, artifact.id, 'evidence-tester',
      { outcome: 'hash_matched', method: 'SHA-256 comparison', observedSha256: digest, observedAt: '2026-12-27T10:02:00Z' }, context)!;
    assert.equal(read.everRead, true);
    assert.equal(read.latestObservation?.outcome, 'hash_matched');
    const laterUnavailable = f.registry.recordArtifactObservation(f.project.id, artifact.id, 'evidence-tester',
      { outcome: 'unavailable', method: 'remote source unavailable', observedAt: '2026-12-27T10:03:00Z' }, context)!;
    assert.equal(laterUnavailable.everRead, true);
    assert.equal(laterUnavailable.latestObservation?.outcome, 'unavailable');
    assert.equal(laterUnavailable.observations.length, 3);
    const observationPage = f.registry.getArtifact(f.project.id, artifact.id, 1, 1)!;
    assert.equal(observationPage.observationsTotal, 3);
    assert.equal(observationPage.observations.length, 1);
    assert.equal(observationPage.observationsNextOffset, 2);
    assert.throws(() => f.registry.recordArtifactObservation(f.project.id, artifact.id, 'evidence-tester',
      { outcome: 'hash_matched', method: 'missing digest' }, context), /requires observed SHA-256/);
    assert.throws(() => f.registry.recordArtifactObservation(f.project.id, artifact.id, 'evidence-tester',
      { outcome: 'hash_mismatched', method: 'incorrect mismatch', observedSha256: digest }, context), /does not differ/);

    const created = f.registry.createEvidence(f.project.id, { claim: 'The Goal acceptance test passed', observedAt: '2026-12-27T10:04:00Z',
      sources: [{ sourceKind: 'test_report', sourceRef: 'CI run 123', sourceVersion: 'sha-abc' }],
      subjects: [{ subjectType: 'goal', subjectId: goal.id, relation: 'supports' }],
      artifacts: [{ artifactId: artifact.id, relation: 'test_output' }] }, context);
    assert.equal(created.current.verificationStatus, 'unverified');
    assert.equal(created.current.verifierId, null);
    assert.equal(created.current.sources.length, 1);
    assert.equal(created.current.subjects[0].subjectId, goal.id);
    assert.equal(created.current.artifacts[0].artifactId, artifact.id);
    assert.equal(f.registry.evidenceVersions(f.project.id, created.id).versions.length, 1);

    assert.throws(() => f.registry.verifyEvidence(f.project.id, created.id, 1, 'verified', 'caller',
      'assertion', 'Claimed', '2026-12-27T10:05:00Z', context), /Trusted Evidence verification/);
    const verified = attestFixture(f.registry, f.project.id, created.id, context);
    assert.equal(verified.aggregateVersion, 2);
    assert.equal(verified.current.verificationStatus, 'verified');
    assert.equal(verified.current.verifierId, 'fixture-reviewer');
    assert.deepEqual(verified.current.sources, created.current.sources);
    assert.deepEqual(verified.current.subjects, created.current.subjects);
    assert.deepEqual(verified.current.artifacts, created.current.artifacts);
    assert.notEqual(verified.current.contentHash, created.current.contentHash);
    assert.equal(f.registry.evidenceVersions(f.project.id, created.id).versions[0].verificationStatus, 'unverified');
    const versionPage = f.registry.evidenceVersions(f.project.id, created.id, 0, 1);
    assert.equal(versionPage.total, 2);
    assert.equal(versionPage.versions[0].verificationStatus, 'unverified');
    assert.equal(versionPage.nextOffset, 1);
    assert.equal(f.registry.verifyEvidence(f.project.id, created.id, 1, 'rejected', 'trusted-verifier',
      'stale review', 'Should conflict', '2026-12-27T10:06:00Z', context), null);
    assert.throws(() => f.registry.verifyEvidence(f.project.id, created.id, 2, 'verified', 'trusted-verifier',
      'duplicate verification', 'Should not repeat the same state', '2026-12-27T10:06:00Z', context), /transition is invalid/);
    assert.throws(() => f.db.transaction(db => db.prepare('UPDATE planning_evidence_versions SET claim = ? WHERE evidence_id = ? AND version_no = 1')
      .run('rewritten history', created.id)), /Evidence Versions are immutable/);
    assert.throws(() => f.db.transaction(db => db.prepare('DELETE FROM planning_artifact_observations WHERE artifact_id = ?')
      .run(artifact.id)), /Artifact Observations are immutable/);
    assert.deepEqual(f.db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });

    const events = f.planning.listDomainEvents(f.project.id, { limit: 50 }).events;
    assert.equal(events.filter(event => event.eventType === 'ArtifactRegistered' && event.aggregateId === artifact.id).length, 1);
    assert.equal(events.filter(event => event.eventType === 'ArtifactObserved').length, 3);
    assert.deepEqual(f.planning.listAggregateEvents(f.project.id, 'Evidence', created.id, { limit: 10 }).events.map(event => event.aggregateVersion), [2, 1]);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Evidence is project scoped, source required, immutable and event-atomic', async () => {
  const f = await fixture();
  try {
    const localGoal = f.planning.createGoal({ projectId: f.project.id, kind: 'capability', version: goalVersion });
    const foreignGoal = f.planning.createGoal({ projectId: f.otherProject.id, kind: 'capability', version: goalVersion });
    const artifact = f.registry.registerArtifact(f.project.id, { sourceKind: 'manual', locatorKind: 'opaque', locator: 'artifact-1' }, context);
    const foreignArtifact = f.registry.registerArtifact(f.otherProject.id, { sourceKind: 'manual', locatorKind: 'opaque', locator: 'artifact-2' }, context);
    assert.throws(() => f.registry.createEvidence(f.project.id, { claim: 'Missing source', sources: [] }, context), /requires 1 to 32 sources/);
    assert.throws(() => f.registry.createEvidence(f.project.id, { claim: 'Cross-project Goal',
      sources: [{ sourceKind: 'manual', sourceRef: 'reviewer note' }],
      subjects: [{ subjectType: 'goal', subjectId: foreignGoal.id, relation: 'supports' }] }, context), /same Project/);
    assert.throws(() => f.registry.createEvidence(f.project.id, { claim: 'Cross-project Artifact',
      sources: [{ sourceKind: 'manual', sourceRef: 'reviewer note' }], artifacts: [{ artifactId: foreignArtifact.id, relation: 'supports' }] }, context), /FOREIGN KEY/);
    const good = f.registry.createEvidence(f.project.id, { claim: 'Goal is supported',
      sources: [{ sourceKind: 'manual', sourceRef: 'reviewer note' }],
      subjects: [{ subjectType: 'goal', subjectId: localGoal.id, relation: 'supports' }] }, context);
    assert.equal(f.registry.getEvidence(f.otherProject.id, good.id), null);
    assert.equal(f.registry.listEvidence(f.otherProject.id).total, 0);
    assert.equal(f.registry.listEvidence(f.project.id, { subjectType: 'goal', subjectId: localGoal.id }).total, 1);
    assert.equal(f.registry.listEvidence(f.project.id, { sourceKind: 'manual', verificationStatus: 'unverified' }).total, 1);
    assert.throws(() => f.registry.verifyEvidence(f.project.id, good.id, 1, 'verified', '', 'test', 'result', new Date().toISOString(), context), /verifier is invalid/);

    f.db.transaction(db => db.exec(`CREATE TRIGGER reject_evidence_events BEFORE INSERT ON integration_domain_events
      WHEN NEW.aggregate_type = 'Evidence' BEGIN SELECT RAISE(ABORT, 'forced audit failure'); END`));
    assert.throws(() => f.registry.createEvidence(f.project.id, { claim: 'Must roll back',
      sources: [{ sourceKind: 'manual', sourceRef: 'reviewer note' }] }, context), /Domain Event append failed/);
    assert.equal(f.registry.listEvidence(f.project.id).total, 1);
    assert.throws(() => f.registry.verifyEvidence(f.project.id, good.id, 1, 'verified', 'trusted-verifier',
      'review', 'Must roll back with audit failure', '2026-12-27T11:00:00Z', context), /Trusted Evidence verification/);
    assert.equal(f.registry.getEvidence(f.project.id, good.id)?.aggregateVersion, 1);
    assert.equal(f.registry.evidenceVersions(f.project.id, good.id).total, 1);
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Evidence content hashes are canonical across link order and match persisted version data', async () => {
  const f = await fixture();
  try {
    const goal = f.planning.createGoal({ projectId: f.project.id, kind: 'capability', version: goalVersion });
    const artifactA = f.registry.registerArtifact(f.project.id, { sourceKind: 'manual', locatorKind: 'opaque', locator: 'a' }, context);
    const artifactB = f.registry.registerArtifact(f.project.id, { sourceKind: 'manual', locatorKind: 'opaque', locator: 'b' }, context);
    const sources = [{ sourceKind: 'manual' as const, sourceRef: 'review-b', sourceVersion: '2' },
      { sourceKind: 'test_report' as const, sourceRef: 'test-a', sourceVersion: '1' },
      { sourceKind: 'manual' as const, sourceRef: 'A', sourceVersion: '1' },
      { sourceKind: 'manual' as const, sourceRef: 'a', sourceVersion: '1' },
      { sourceKind: 'manual' as const, sourceRef: '𝄞', sourceVersion: '1' },
      { sourceKind: 'manual' as const, sourceRef: 'é', sourceVersion: '1' }];
    const subjects = [{ subjectType: 'goal' as const, subjectId: goal.id, relation: 'supports' },
      { subjectType: 'task' as const, subjectId: 'TASK-1', relation: 'produced_by' },
      { subjectType: 'git_commit' as const, subjectId: 'c1', subjectVersion: '1', relation: 'z' },
      { subjectType: 'git_commit' as const, subjectId: 'c1', subjectVersion: '2', relation: 'a' }];
    const artifacts = [{ artifactId: artifactB.id, relation: 'records' }, { artifactId: artifactA.id, relation: 'supports' }];
    const input = { claim: 'Canonical evidence', sources, subjects, artifacts, observedAt: '2026-12-27T12:30:00Z' };
    const first = f.registry.createEvidence(f.project.id, input, context);
    const second = f.registry.createEvidence(f.project.id, { ...input, sources: [...sources].reverse(),
      subjects: [...subjects].reverse(), artifacts: [...artifacts].reverse() }, context);
    assert.equal(first.current.contentHash, second.current.contentHash);
    assert.equal(first.current.contentHash, hash({ claim: first.current.claim, sources: first.current.sources,
      subjects: first.current.subjects, artifacts: first.current.artifacts, producedAt: first.current.producedAt,
      observedAt: first.current.observedAt, verificationStatus: 'unverified' }));
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Artifact URL locators reject embedded credentials and credential-bearing query or fragments', async () => {
  const f = await fixture();
  try {
    for (const locator of ['https://user:password@example.test/report', 'https://example.test/report?access_token=secret',
      'https://example.test/report?key=secret', 'https://example.test/report?code=secret',
      'https://example.test/report?sig=secret', 'https://example.test/report#private-token']) {
      assert.throws(() => f.registry.registerArtifact(f.project.id, { sourceKind: 'manual', locatorKind: 'url', locator }, context),
        /must not contain credentials or fragments/);
    }
    assert.equal(f.registry.registerArtifact(f.project.id, { sourceKind: 'manual', locatorKind: 'url',
      locator: 'https://example.test/report?format=json' }, context).locator, 'https://example.test/report?format=json');
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Evidence migration and backup restore retain Artifact and Evidence history', async () => {
  const f = await fixture();
  try {
    const artifact = f.registry.registerArtifact(f.project.id, { sourceKind: 'maef', locatorKind: 'record_id', locator: 'CHECK-1' }, context);
    f.registry.recordArtifactObservation(f.project.id, artifact.id, 'evidence-tester',
      { outcome: 'read', method: 'MAEF native query', observedAt: '2026-12-27T12:00:00Z' }, context);
    const evidence = f.registry.createEvidence(f.project.id, { claim: 'MAEF recorded the check result',
      sources: [{ sourceKind: 'maef', sourceRef: 'CHECK-1', sourceVersion: '1' }],
      artifacts: [{ artifactId: artifact.id, relation: 'records' }] }, context);
    attestFixture(f.registry, f.project.id, evidence.id, context);
    const restoredPath = join(f.directory, 'restored.sqlite');
    await f.db.backup(restoredPath);
    const restored = new CoreDatabase(restoredPath);
    try {
      const registry = new EvidenceRegistryRepository(restored);
      const restoredArtifact = registry.getArtifact(f.project.id, artifact.id)!;
      assert.equal(restoredArtifact.everRead, true);
      assert.equal(restoredArtifact.observations.length, 1);
      const restoredEvidence = registry.getEvidence(f.project.id, evidence.id)!;
      assert.equal(restoredEvidence.aggregateVersion, 2);
      assert.equal(registry.evidenceVersions(f.project.id, evidence.id).versions.length, 2);
      assert.deepEqual(restored.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally { restored.close(); }
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('separate processes racing to verify one Evidence version allow exactly one writer', async () => {
  const f = await fixture();
  const gatePath = join(f.directory, 'release-evidence-verifiers');
  try {
    const evidence = f.registry.createEvidence(f.project.id, { claim: 'Concurrent review target',
      sources: [{ sourceKind: 'manual', sourceRef: 'concurrent review' }] }, context);
    const probe = `import { existsSync } from 'node:fs';
import { CoreDatabase } from './server/core-database.ts';
import { EvidenceRegistryRepository } from './server/evidence-registry.ts';
import { issueEvidenceProof } from './server/evidence-trust.ts';
process.stdout.write('ready\\n');
while (!existsSync(${JSON.stringify(gatePath)})) await new Promise(resolve => setTimeout(resolve, 2));
const db = new CoreDatabase(${JSON.stringify(join(f.directory, 'evidence.sqlite'))});
const repo = new EvidenceRegistryRepository(db);
const status = process.argv[1];
const proof = issueEvidenceProof({projectId:${JSON.stringify(f.project.id)}, evidenceId:${JSON.stringify(evidence.id)}, version:1, contentHash:repo.getEvidence(${JSON.stringify(f.project.id)}, ${JSON.stringify(evidence.id)}).current.contentHash, kind:'human', verifierId:status + '-verifier', scope:'fixture', basis:'Concurrent fixture'});
const record = repo.verifyEvidence(${JSON.stringify(f.project.id)}, ${JSON.stringify(evidence.id)}, 1, 'verified', status + '-verifier', 'concurrent review', status + ' result', '2026-12-27T14:00:00Z', { actor: { type: 'principal', id: status }, correlationId: 'race-' + status }, proof);
console.log(record ? 'won' : 'stale');
db.close();`;
    let readyCount = 0;
    let readyResolve!: () => void;
    const bothReady = new Promise<void>(resolve => { readyResolve = resolve; });
    const children = ['first', 'second'].map(status => {
      const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', probe, status], { cwd: process.cwd() });
      let stdout = ''; let stderr = ''; let readySeen = false;
      child.stdout.setEncoding('utf8').on('data', chunk => {
        stdout += chunk;
        if (!readySeen && stdout.includes('ready\n')) { readySeen = true; readyCount++; if (readyCount === 2) readyResolve(); }
      });
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
      const done = new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
        child.once('error', reject); child.once('close', code => resolve({ code, stdout, stderr }));
      });
      return { child, done };
    });
    try {
      let startupTimeout: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([bothReady, new Promise<never>((_, reject) => {
        startupTimeout = setTimeout(() => reject(new Error('verifiers did not reach the synchronized gate')), 15_000);
      })]);
      if (startupTimeout) clearTimeout(startupTimeout);
      await writeFile(gatePath, 'release');
      const results = await Promise.all(children.map(item => item.done));
      assert.deepEqual(results.map(result => result.code), [0, 0], results.map(result => result.stderr).join('\n'));
      assert.equal(results.filter(result => result.stdout.trim().endsWith('won')).length, 1);
      assert.equal(results.filter(result => result.stdout.trim().endsWith('stale')).length, 1);
      const current = f.registry.getEvidence(f.project.id, evidence.id)!;
      assert.equal(current.aggregateVersion, 2);
      assert.equal(current.current.verificationStatus, 'verified');
      assert.ok(current.current.attestation);
      assert.deepEqual(f.planning.listAggregateEvents(f.project.id, 'Evidence', evidence.id).events.map(event => event.aggregateVersion), [2, 1]);
    } finally { for (const item of children) if (item.child.exitCode === null) item.child.kill('SIGKILL'); }
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});
