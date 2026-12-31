import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CoreDatabase } from './core-database.js';
import { localProcessPrincipal } from './local-cli-core.js';

const json = (extra: Record<string, unknown> = {}) => ({ schema_version: 1, ...extra });
function fixture() {
  const directory = mkdtempSync(join(process.cwd(), '.aecc-planning-test-'));
  const data = join(directory, 'data');
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/maef/i.test(key) && !['AECC_API_URL', 'AECC_TRUSTED_API_ORIGIN', 'AECC_WORKSPACE_ROOTS'].includes(key)));
  env.AECC_DATA_DIR = data;
  env.PATH = `${dirname(process.execPath)}:/usr/bin:/bin`;
  let inputNo = 0;
  return { directory, data, env,
    input(value: unknown) { const path = join(directory, `input-${inputNo++}.json`); writeFileSync(path, JSON.stringify(value), {mode: 0o600}); return path; },
    close() { rmSync(directory, {recursive: true, force: true}); }
  };
}
async function cli(f: ReturnType<typeof fixture>, args: string[]) {
  return new Promise<{code: number | null; stdout: string; stderr: string}>((resolve, reject) => {
    const child = spawn(process.execPath, ['bin/aecc.js', ...args, '--json'], {cwd: process.cwd(), env: f.env});
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => stdout += chunk); child.stderr.on('data', chunk => stderr += chunk);
    child.once('error', reject); child.once('close', code => resolve({code, stdout, stderr}));
  });
}
async function success(f: ReturnType<typeof fixture>, args: string[]) {
  const result = await cli(f, args);
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout);
}
test('no-MAEF CLI records explicitly manual evidence and pinned acceptance without claiming Provider execution', async () => {
  const f = fixture();
  try {
    const absent = spawnSync('/bin/sh', ['-c', 'command -v maef'], {env: f.env});
    assert.ok(absent.status === 1 || absent.status === 127); assert.equal(absent.stdout.toString().trim(), '');
    const project = await success(f, ['project', 'create', 'Manual record fixture', 'owner/evidence-fixture']);
    const common = ['--project', project.id];
    const goal = await success(f, ['goal', 'create', ...common, '--input', f.input({kind: 'capability', version: {
      title: 'Record manually supplied evidence', description: 'Fixture only; no real Provider execution', acceptance: json({criteria: [{id: 'AC-1', text: 'Human checks this fixture'}]}), assumptions: json(), entryCriteria: json(), exitCriteria: json(), plannedWindow: json()
    }})]);
    const evidence = await success(f, ['evidence', 'create', ...common, '--input', f.input({claim: 'Manually supplied fixture, not machine execution evidence', sources: [{sourceKind: 'manual', sourceRef: 'human-supplied fixture', sourceVersion: 'v1'}], subjects: [{subjectType:'goal_version',subjectId:goal.id,subjectVersion:'1',relation:'supports'}]})]);
    assert.equal(evidence.current.verificationStatus, 'unverified');
    const pinned = ['acceptance', 'snapshot', goal.id, '1', ...common];
    const snapshot = await success(f, pinned);
    const evaluationInput = {criteriaSnapshotId: snapshot.id, idempotencyKey: 'eval-unverified', method: 'manual fixture assessment', summary: 'Explicit fixture', evaluatedAt: new Date().toISOString(), results: [{criterionId: 'AC-1', outcome: 'satisfied', rationale: 'Human claim only', evidence: [{evidenceId: evidence.id, versionNo: 1}]}]};
    const evaluate = ['acceptance', 'evaluate', goal.id, '1', ...common];
    const unverified = await cli(f, [...evaluate, '--input', f.input(evaluationInput)]);
    assert.equal(unverified.code, 0);
    assert.equal(JSON.parse(unverified.stdout).outcome, 'inconclusive');
    const verifyInput = {expectedVersion: evidence.aggregateVersion, status: 'verified', method: 'human attestation', result: 'Checked fixture manually, not Provider execution', observedAt: new Date().toISOString()};
    const verify = ['evidence', 'verify', evidence.id, ...common, '--input', f.input(verifyInput)];
    assert.equal((await cli(f, verify)).code, 2);
    assert.notEqual((await cli(f, [...verify, '--confirm'])).code, 0);
    const attest = ['evidence', 'attest', evidence.id, ...common, '--confirm', '--input', f.input({
      expectedVersion: 1, contentHash: evidence.current.contentHash, goalId: goal.id, goalVersion: 1, basis: 'Reviewed fixture'})];
    assert.notEqual((await cli(f, attest)).code, 0); // Non-interactive processes cannot attest.
    const decisionInput = {evaluationId: 'missing', expectedDecisionVersion: 0, idempotencyKey: 'human-decision-1', outcome: 'accepted', reason: 'Fixture', decidedAt: new Date().toISOString()};
    const decide = ['acceptance', 'decide', goal.id, '1', ...common, '--input', f.input(decisionInput)];
    assert.equal((await cli(f, decide)).code, 2);
    assert.notEqual((await cli(f, [...decide, '--confirm'])).code, 0);
    const evaluation = await success(f, [...evaluate, '--input', f.input(evaluationInput)]);
    assert.equal(evaluation.outcome, 'inconclusive');
    assert.deepEqual(await success(f, [...evaluate, '--input', f.input(evaluationInput)]), evaluation);
    assert.equal((await cli(f, [...evaluate, '--input', f.input({...evaluationInput, results: [null]})])).code, 2);

    const waiverInput = {...evaluationInput,idempotencyKey:'approved-exception',results:[{
      criterionId:'AC-1',outcome:'not_applicable',rationale:'Fixture outside this Goal Version',evidence:[]}]};
    assert.equal((await cli(f,[...evaluate,'--input',f.input(waiverInput)])).code,2);
    const waiver = await success(f,[...evaluate,'--confirm','--input',f.input(waiverInput)]);
    assert.equal(waiver.outcome,'satisfied');
    const revoke = ['acceptance','revoke-applicability',goal.id,'1',...common,'--input',f.input({
      evaluationId:waiver.id,criterionId:'AC-1',reason:'Fixture scope changed'})];
    assert.equal((await cli(f,revoke)).code,2);
    assert.equal((await success(f,[...revoke,'--confirm'])).evaluationId,waiver.id);
    const other = await success(f, ['project', 'create', 'Other fixture', 'owner/other-evidence']);
    assert.equal((await cli(f, ['evidence', 'show', evidence.id, '--project', other.id])).code, 5);
    assert.equal((await cli(f, ['acceptance', 'snapshot', goal.id, '1', '--project', other.id])).code, 5);

    assert.notEqual((await success(f, ['goal', 'show', goal.id, ...common])).executionStatus, 'achieved');
    assert.equal((await success(f, ['run', 'list', ...common])).total, 0);
    assert.equal((await success(f, ['acceptance', 'history', goal.id, '1', ...common])).total, 0);
    const db = new CoreDatabase(join(f.data, 'core.sqlite'));
    try { db.transaction(db => db.prepare("UPDATE policy_grants SET status='revoked', revoked_at=?, revoked_by=?, revocation_reason='test', version=version+1 WHERE permission='acceptance:decide'").run(new Date().toISOString(), localProcessPrincipal().id)); }
    finally { db.close(); }
    assert.equal((await cli(f, [...decide, '--confirm'])).code, 4);
  } finally { f.close(); }
});
