import { attestFixture } from './evidence-test-helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { AcceptanceEngineRepository } from './acceptance-engine.js';
import { EvidenceRegistryRepository } from './evidence-registry.js';
import { PlanningRepository, type GoalVersionInput } from './planning-repository.js';

const context = { actor: { type: 'principal' as const, id: 'acceptance-reviewer' }, correlationId: 'acceptance-test' };
const version: GoalVersionInput = { title: 'Acceptance Goal', description: 'Goal for acceptance tests',
  acceptance: { schema_version: 1, criteria: [{ id: 'AC-1', text: 'Verified evidence exists' }, { id: 'AC-2', text: 'Independent review completed' }] },
  assumptions: { schema_version: 1 }, entryCriteria: { schema_version: 1 }, exitCriteria: { schema_version: 1 }, plannedWindow: { schema_version: 1 } };

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-acceptance-'));
  const db = new CoreDatabase(join(directory, 'acceptance.sqlite'));
  const projects = new ProjectRepository(db);
  const project = projects.create('Acceptance project', 'acceptance-project');
  const planning = new PlanningRepository(db);
  const goal = planning.createGoal({ projectId: project.id, kind: 'capability', version });
  const evidenceRepo = new EvidenceRegistryRepository(db);
  const evidence = evidenceRepo.createEvidence(project.id, { claim: 'Criterion evidence', observedAt: '2026-12-01T00:00:00Z',
    sources: [{ sourceKind: 'test_report', sourceRef: 'test-run', sourceVersion: '1' }],
    subjects: [{ subjectType: 'goal', subjectId: goal.id, relation: 'supports' }] }, context);
  attestFixture(evidenceRepo, project.id, evidence.id, context, `goal:${goal.id}:version:1`);
  return { directory, db, project, goal, planning, acceptance: new AcceptanceEngineRepository(db), evidence };
}

test('Acceptance snapshots, evaluations and decisions are immutable, idempotent and event atomic', async () => {
  const f = await fixture();
  try {
    const snapshot = f.acceptance.ensureCriteriaSnapshot(f.project.id, f.goal.id, 1, context);
    assert.deepEqual(f.acceptance.ensureCriteriaSnapshot(f.project.id, f.goal.id, 1, context), snapshot);
    const input = { goalId: f.goal.id, goalVersionNo: 1, criteriaSnapshotId: snapshot.id, idempotencyKey: 'eval-1',
      method: 'automated and independent review', summary: 'Both criteria met', evaluatedAt: '2026-12-01T00:02:00Z',
      results: [{ criterionId: 'AC-1', outcome: 'satisfied' as const, rationale: 'Verified', evidence: [{ evidenceId: f.evidence.id, versionNo: 2 }] },
        { criterionId: 'AC-2', outcome: 'satisfied' as const, rationale: 'Verified', evidence: [{ evidenceId: f.evidence.id, versionNo: 2 }] }] };
    assert.throws(() => f.acceptance.createEvaluation(f.project.id, { ...input,
      evaluatedAt: '2026-02-30T00:02:00Z', idempotencyKey: 'invalid-date' }, context), /Evaluation time is invalid/);
    const evaluation = f.acceptance.createEvaluation(f.project.id, input, context);
    assert.equal(evaluation.outcome, 'satisfied');
    assert.equal(evaluation.results[1]?.outcome, 'satisfied');
    assert.deepEqual(f.acceptance.createEvaluation(f.project.id, input, context), evaluation);
    assert.throws(() => f.acceptance.createEvaluation(f.project.id, { ...input, summary: 'Changed payload' }, context), /Idempotency key reused/);
    assert.throws(() => f.acceptance.createEvaluation(f.project.id, { ...input, results: input.results.slice(0, 1), idempotencyKey: 'incomplete' }, context), /exactly one result/);

    const decisionInput = { goalId: f.goal.id, goalVersionNo: 1, evaluationId: evaluation.id, idempotencyKey: 'decision-1',
      expectedDecisionVersion: 0, outcome: 'accepted' as const, reason: 'Acceptance criteria satisfied', decidedAt: '2026-12-01T00:03:00Z' };
    assert.throws(() => f.acceptance.createAcceptanceDecision(f.project.id,
      { ...decisionInput, decidedAt: '2026-02-30T00:03:00Z', idempotencyKey: 'invalid-decision-date' }, context), /Decision time is invalid/);
    const decision = f.acceptance.createAcceptanceDecision(f.project.id, decisionInput, context)!;
    assert.equal(decision.decisionVersion, 1);
    assert.equal(f.acceptance.createAcceptanceDecision(f.project.id, decisionInput, context)?.id, decision.id);
    assert.equal(f.acceptance.createAcceptanceDecision(f.project.id, { ...decisionInput, idempotencyKey: 'stale' }, context), null);
    assert.equal(f.acceptance.getCurrentAcceptanceDecision(f.project.id, f.goal.id, 1)?.current.id, decision.id);
    assert.equal(f.acceptance.listAcceptanceDecisions(f.project.id, f.goal.id, 1).total, 1);

    f.db.transaction(db => db.exec(`CREATE TRIGGER reject_acceptance_event BEFORE INSERT ON integration_domain_events
      WHEN NEW.aggregate_type = 'AcceptanceEvaluation' BEGIN SELECT RAISE(ABORT, 'forced event failure'); END`));
    const secondInput = { ...input, idempotencyKey: 'event-rollback', summary: 'Rollback check' };
    assert.throws(() => f.acceptance.createEvaluation(f.project.id, secondInput, context), /Domain Event append failed/);
    assert.equal(f.acceptance.listEvaluations(f.project.id, f.goal.id, 1).total, 1);
    assert.deepEqual(f.db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('separate processes racing to create an Acceptance Decision allow exactly one CAS winner', async () => {
  const f = await fixture();
  const gatePath = join(f.directory, 'release-acceptance-deciders');
  try {
    const snapshot = f.acceptance.ensureCriteriaSnapshot(f.project.id, f.goal.id, 1, context);
    const evaluation = f.acceptance.createEvaluation(f.project.id, { goalId: f.goal.id, goalVersionNo: 1,
      criteriaSnapshotId: snapshot.id, idempotencyKey: 'cas-evaluation', method: 'review', summary: 'All criteria exempted',
      evaluatedAt: '2026-12-01T00:02:00Z', results: ['AC-1', 'AC-2'].map(criterionId => ({
        criterionId, outcome: 'satisfied' as const, rationale: 'Verified', evidence: [{evidenceId:f.evidence.id, versionNo:2}] })) }, context);
    const probe = `import { existsSync } from 'node:fs';
import { CoreDatabase } from './server/core-database.ts';
import { AcceptanceEngineRepository } from './server/acceptance-engine.ts';
process.stdout.write('ready\\n');
while (!existsSync(${JSON.stringify(gatePath)})) await new Promise(resolve => setTimeout(resolve, 2));
const db = new CoreDatabase(${JSON.stringify(join(f.directory, 'acceptance.sqlite'))});
const repo = new AcceptanceEngineRepository(db);
const outcome = process.argv[1];
const record = repo.createAcceptanceDecision(${JSON.stringify(f.project.id)}, {
  goalId: ${JSON.stringify(f.goal.id)}, goalVersionNo: 1, evaluationId: ${JSON.stringify(evaluation.id)},
  idempotencyKey: 'decision-' + outcome, expectedDecisionVersion: 0, outcome,
  reason: 'Concurrent explicit decision', decidedAt: '2026-12-01T00:03:00Z'
}, { actor: { type: 'principal', id: outcome }, correlationId: 'race-' + outcome });
console.log(record ? 'won' : 'stale'); db.close();`;
    let readyCount = 0;
    let readyResolve!: () => void;
    const bothReady = new Promise<void>(resolve => { readyResolve = resolve; });
    const children = ['accepted', 'rejected'].map(outcome => {
      const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', probe, outcome], { cwd: process.cwd() });
      let stdout = ''; let stderr = ''; let readySeen = false;
      child.stdout.setEncoding('utf8').on('data', chunk => {
        stdout += chunk;
        if (!readySeen && stdout.includes('ready\n')) { readySeen = true; if (++readyCount === 2) readyResolve(); }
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
        startupTimeout = setTimeout(() => reject(new Error('deciders did not reach the synchronized gate')), 15_000);
      })]);
      if (startupTimeout) clearTimeout(startupTimeout);
      await writeFile(gatePath, 'release');
      const results = await Promise.all(children.map(item => item.done));
      assert.deepEqual(results.map(result => result.code), [0, 0], results.map(result => result.stderr).join('\\n'));
      assert.equal(results.filter(result => result.stdout.trim().endsWith('won')).length, 1);
      assert.equal(results.filter(result => result.stdout.trim().endsWith('stale')).length, 1);
      assert.equal(f.acceptance.listAcceptanceDecisions(f.project.id, f.goal.id, 1).total, 1);
      assert.equal(f.acceptance.getCurrentAcceptanceDecision(f.project.id, f.goal.id, 1)?.aggregateVersion, 1);
      assert.equal(f.planning.listDomainEvents(f.project.id, { aggregateType: 'AcceptanceDecision', limit: 10 }).total, 1);
    } finally { for (const item of children) if (item.child.exitCode === null) item.child.kill('SIGKILL'); }
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('Acceptance constraints reject cross-project references and preserve data through backup restore', async () => {
  const f = await fixture();
  const backupPath = join(f.directory, 'backup.sqlite');
  try {
    const snapshot = f.acceptance.ensureCriteriaSnapshot(f.project.id, f.goal.id, 1, context);
    assert.equal(snapshot.criteria.length, 2);
    assert.throws(() => f.acceptance.ensureCriteriaSnapshot('foreign-project', f.goal.id, 1, context), /not found/);
    await f.db.backup(backupPath);
    const restored = new CoreDatabase(backupPath);
    try {
      assert.equal(new AcceptanceEngineRepository(restored).getCriteriaSnapshot(f.project.id, f.goal.id, 1)?.id, snapshot.id);
      assert.deepEqual(restored.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally { restored.close(); }
  } finally { f.db.close(); await rm(f.directory, { recursive: true, force: true }); }
});

test('acceptance cannot use an evaluation after its evidence is disputed', async () => {
  const f = await fixture();
  try {
    const snapshot = f.acceptance.ensureCriteriaSnapshot(f.project.id, f.goal.id, 1, context);
    const evaluation = f.acceptance.createEvaluation(f.project.id, {goalId:f.goal.id,goalVersionNo:1,
      criteriaSnapshotId:snapshot.id,idempotencyKey:'before-dispute',method:'review',summary:'Evidence checked',
      evaluatedAt:'2026-12-01T00:02:00Z',results:[
        {criterionId:'AC-1',outcome:'satisfied',rationale:'Verified',evidence:[{evidenceId:f.evidence.id,versionNo:2}]},
        {criterionId:'AC-2',outcome:'satisfied',rationale:'Verified',evidence:[{evidenceId:f.evidence.id,versionNo:2}]}
      ]},context);
    const evidence = new EvidenceRegistryRepository(f.db);
    evidence.verifyEvidence(f.project.id,f.evidence.id,2,'disputed','reviewer','Review','Evidence disputed','2026-12-01T00:03:00Z',context);
    assert.throws(() => f.acceptance.createAcceptanceDecision(f.project.id,{goalId:f.goal.id,goalVersionNo:1,
      evaluationId:evaluation.id,idempotencyKey:'after-dispute',expectedDecisionVersion:0,outcome:'accepted',
      reason:'Attempt to accept stale evidence',decidedAt:'2026-12-01T00:04:00Z'},context),/Evidence changed/);
    assert.equal(f.acceptance.getEvaluation(f.project.id,evaluation.id)?.outcome,'satisfied');
  } finally { f.db.close(); await rm(f.directory,{recursive:true,force:true}); }
});

test('unrelated verified evidence cannot satisfy a Goal criterion', async () => {
  const f = await fixture();
  try {
    const evidence = new EvidenceRegistryRepository(f.db);
    const unrelated = evidence.createEvidence(f.project.id,{claim:'Unrelated observation',
      sources:[{sourceKind:'test_report',sourceRef:'unrelated-test'}]},context);
    attestFixture(evidence, f.project.id, unrelated.id, context, `goal:${f.goal.id}:version:1`);
    const snapshot = f.acceptance.ensureCriteriaSnapshot(f.project.id,f.goal.id,1,context);
    const result = f.acceptance.createEvaluation(f.project.id,{goalId:f.goal.id,goalVersionNo:1,
      criteriaSnapshotId:snapshot.id,idempotencyKey:'unrelated',method:'review',summary:'Unrelated evidence',
      evaluatedAt:'2026-12-01T00:02:00Z',results:[
        {criterionId:'AC-1',outcome:'satisfied',rationale:'Unrelated',evidence:[{evidenceId:unrelated.id,versionNo:2}]},
        {criterionId:'AC-2',outcome:'unknown',rationale:'Unknown',evidence:[]}
      ]},context);
    assert.equal(result.outcome, 'inconclusive');
  } finally { f.db.close(); await rm(f.directory,{recursive:true,force:true}); }
});
