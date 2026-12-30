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
const goalVersion = { title: 'A verifiable change', description: 'Persist a real planning chain',
  acceptance: json({criteria: [{id: 'AC-1', text: 'A passing test is attached'}]}), assumptions: json(), entryCriteria: json(), exitCriteria: json(), plannedWindow: json() };
const taskVersion = {title: 'Implement the change', description: 'Small scoped change', workType: 'engineering', priority: 'normal',
  scope: json({paths: ['src/example.ts']}), definitionOfDone: json({items: ['Tests pass']}), acceptanceCriteria: json({criteria: [{id: 'AC-1', text: 'Test passes'}]})};

test('no-MAEF CLI persists Project → Vision → Goal → Requirement → Task → immutable Plan and audits OS-user writes', async () => {
  const f = fixture();
  try {
    const discovery = spawnSync('/bin/sh', ['-c', 'command -v maef'], {env: f.env});
    assert.ok(discovery.status === 1 || discovery.status === 127);
    assert.equal(discovery.stdout.toString().trim(), '');
    const project = await success(f, ['project', 'create', 'Planning', 'owner/planning']);
    const common = ['--project', project.id];
    const vision = await success(f, ['vision', 'create', ...common, '--input', f.input({content: json({statement: 'Make one useful change'})})]);
    const goal = await success(f, ['goal', 'create', ...common, '--input', f.input({visionId: vision.id, kind: 'capability', version: goalVersion})]);
    const requirement = await success(f, ['requirement', 'create', ...common, '--input', f.input({sourceSystem: 'local', externalId: 'REQ-1', metadata: json({text: 'Add the example'})})]);
    const input = {...taskVersion, goalLinks: [{goalId: goal.id, relation: 'supports'}], requirementLinks: [{requirementReferenceId: requirement.id, relation: 'implements'}]};
    let task = await success(f, ['task', 'create', ...common, '--input', f.input(input)]);
    const createdTaskVersion = task.currentVersionId;
    const planInput = {taskId: task.id, taskVersionId: createdTaskVersion, permissions: json({mode: 'read-only'}), budget: json({maxSeconds: 30}), context: json({note: 'Planning only'}), idempotencyKey: 'plan-command-1'};
    const plan = await success(f, ['plan', 'create', ...common, '--input', f.input(planInput)]);
    assert.equal(plan.snapshot.task.versionId, createdTaskVersion);
    assert.equal(plan.snapshot.execution.providerCapability, 'unknown');
    assert.deepEqual(await success(f, ['plan', 'create', ...common, '--input', f.input(planInput)]), plan);
    const conflicting = await cli(f, ['plan', 'create', ...common, '--input', f.input({...planInput, budget: json({maxSeconds: 40})})]);
    assert.notEqual(conflicting.code, 0);
    task = await success(f, ['task', 'revise', task.id, ...common, '--input', f.input({...input, expectedVersion: task.aggregateVersion, title: 'Revised implementation'})]);
    assert.notEqual(task.currentVersionId, createdTaskVersion);
    assert.deepEqual(await success(f, ['plan', 'show', plan.id, ...common]), plan);
    task = await success(f, ['task', 'status', task.id, ...common, '--input', f.input({expectedVersion: task.aggregateVersion, status: 'approved', reason: 'Human approves the task definition'})]);
    const stale = await cli(f, ['task', 'status', task.id, ...common, '--input', f.input({expectedVersion: 1, status: 'ready', reason: 'Stale update'})]);
    assert.notEqual(stale.code, 0);
    assert.equal((await success(f, ['task', 'show', task.id, ...common])).aggregateVersion, task.aggregateVersion);
    for (const [resource, record] of [['vision', vision], ['goal', goal], ['requirement', requirement], ['task', task], ['plan', plan]] as const) {
      const shown = await success(f, [resource, 'show', record.id, ...common]);
      assert.equal(shown.id, record.id);
      const listed = await success(f, [resource, 'list', ...common]);
      const rows = listed[{vision: 'visions', goal: 'goals', requirement: 'requirements', task: 'tasks', plan: 'plans'}[resource]];
      assert.equal(rows.length, 1);
    }
    assert.equal((await success(f, ['run', 'list', ...common])).total, 0);
    assert.notEqual((await success(f, ['goal', 'show', goal.id, ...common])).executionStatus, 'achieved');
    const database = new CoreDatabase(join(f.data, 'core.sqlite'));
    try {
      const events = database.read(db => db.prepare('SELECT actor_json FROM integration_domain_events WHERE project_id=?').all(project.id) as {actor_json: string}[]);
      assert.ok(events.length >= 7);
      assert.ok(events.every(event => JSON.parse(event.actor_json).id === localProcessPrincipal().id));
      assert.deepEqual(database.integrityCheck(), {integrity: 'ok', foreignKeyViolations: 0});
    } finally { database.close(); }
  } finally { f.close(); }
});

test('planning CLI rejects scope injection, cross-project links, revoked permissions and membership changes', async () => {
  const f = fixture();
  try {
    const first = await success(f, ['project', 'create', 'One', 'owner/one']);
    const second = await success(f, ['project', 'create', 'Two', 'owner/two']);
    const vision = await success(f, ['vision', 'create', '--project', first.id, '--input', f.input({content: json()})]);
    const foreign = await cli(f, ['goal', 'create', '--project', second.id, '--input', f.input({visionId: vision.id, kind: 'capability', version: goalVersion})]);
    assert.equal(foreign.code, 5);
    const forged = await cli(f, ['vision', 'create', '--project', first.id, '--input', f.input({projectId: second.id, content: json()})]);
    assert.equal(forged.code, 2);
    const db = new CoreDatabase(join(f.data, 'core.sqlite'));
    try { db.transaction(db => db.prepare("UPDATE policy_grants SET status='revoked', revoked_at=?, revoked_by=?, revocation_reason='test', version=version+1 WHERE project_id=? AND permission='goal:write'").run(new Date().toISOString(), localProcessPrincipal().id, first.id)); }
    finally { db.close(); }
    const denied = await cli(f, ['goal', 'create', '--project', first.id, '--input', f.input({kind: 'capability', version: goalVersion})]);
    assert.equal(denied.code, 4);
    assert.equal((await success(f, ['goal', 'list', '--project', first.id])).goals.length, 0);
    const db2 = new CoreDatabase(join(f.data, 'core.sqlite'));
    try { db2.transaction(db => db.prepare("UPDATE core_project_memberships SET status='suspended', version=version+1 WHERE project_id=?").run(second.id)); }
    finally { db2.close(); }
    assert.equal((await cli(f, ['vision', 'list', '--project', second.id])).code, 4);
    assert.equal((await success(f, ['vision', 'list', '--project', first.id])).visions.length, 1);
  } finally { f.close(); }
});

test('CLI JSON input is bounded, nonblocking and never follows a final symlink or leaks invalid content', async () => {
  const f = fixture();
  try {
    const normal = f.input({content: json()});
    const alias = join(f.directory, 'alias.json'); symlinkSync(normal, alias);
    const huge = join(f.directory, 'huge.json'); writeFileSync(huge, ' '.repeat(128 * 1024 + 1));
    const invalid = join(f.directory, 'invalid.json'); writeFileSync(invalid, 'not-json-private-sentinel');
    const invalidUtf = join(f.directory, 'invalid-utf.json'); writeFileSync(invalidUtf, Buffer.from([0xff, 0xfe]));
    const fifo = join(f.directory, 'fifo'); execFileSync('mkfifo', [fifo], {env: f.env});
    for (const path of [alias, huge, invalid, invalidUtf, fifo, f.directory, f.input([])]) {
      const result = await cli(f, ['vision', 'create', '--project', 'not-created', '--input', path]);
      assert.equal(result.code, 2, result.stderr);
      assert.doesNotMatch(result.stderr, /private-sentinel/);
    }
    assert.equal(readFileSync(invalid, 'utf8'), 'not-json-private-sentinel');
  } finally { f.close(); }
});
