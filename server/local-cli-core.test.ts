import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { localProcessPrincipal, openLocalCliCore } from './local-cli-core.js';

function fixture() {
  const directory = mkdtempSync(join(process.cwd(), '.aecc-local-cli-test-'));
  const data = join(directory, 'data');
  const previous = process.env.AECC_DATA_DIR;
  process.env.AECC_DATA_DIR = data;
  return { directory, data, close() { if (previous === undefined) delete process.env.AECC_DATA_DIR; else process.env.AECC_DATA_DIR = previous; rmSync(directory, { recursive: true, force: true }); } };
}
function cli(data: string, args: string[]) {
  return new Promise<{code: number | null; stdout: string; stderr: string}>((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { ...process.env, AECC_DATA_DIR: data };
    delete env.AECC_API_URL; delete env.AECC_MAEF_BIN;
    const child = spawn(process.execPath, ['bin/aecc.js', ...args], { cwd: process.cwd(), env });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => stdout += chunk);
    child.stderr.on('data', chunk => stderr += chunk);
    child.once('error', reject); child.once('close', code => resolve({ code, stdout, stderr }));
  });
}

test('actual CLI starts without HTTP/MAEF, provisions first real Project, and persists across independent processes', async () => {
  const f = fixture();
  try {
    const status = await cli(f.data, ['doctor', '--json']);
    assert.equal(status.code, 0, status.stderr);
    assert.equal(JSON.parse(status.stdout).transport, 'local-process');
    assert.equal(JSON.parse(status.stdout).initialized, false);
    assert.equal(statSync(f.data).mode & 0o777, 0o700);
    const created = await cli(f.data, ['project', 'create', 'Real project', 'owner/real', '--json']);
    assert.equal(created.code, 0, created.stderr);
    const project = JSON.parse(created.stdout);
    const listed = await cli(f.data, ['project', 'list', '--json']);
    assert.equal(listed.code, 0, listed.stderr);
    assert.deepEqual(JSON.parse(listed.stdout), [project]);
    for (const args of [['goal', 'tree'], ['task', 'list'], ['run', 'list'], ['evidence', 'list'], ['intervention', 'list']]) {
      const result = await cli(f.data, [...args, '--project', project.id, '--json']);
      assert.equal(result.code, 0, result.stderr);
    }
    const updated = await cli(f.data, ['repository', 'add', project.id, 'owner/rebound', '--json']);
    assert.equal(updated.code, 0, updated.stderr);
    assert.equal(JSON.parse(updated.stdout).repository, 'owner/rebound');
    const forged = await cli(f.data, ['task', 'list', '--project', 'other-project', '--json']);
    assert.equal(forged.code, 4);
    const db = new CoreDatabase(join(f.data, 'core.sqlite'));
    try {
      assert.equal(db.read(db => (db.prepare('SELECT count(*) AS count FROM core_installation_bootstrap').get() as {count: number}).count), 1);
      assert.equal(db.read(db => (db.prepare('SELECT count(*) AS count FROM local_identity_credentials').get() as {count: number}).count), 0);
      assert.equal(db.read(db => (db.prepare('SELECT count(*) AS count FROM core_projects').get() as {count: number}).count), 1);
      const grant = db.read(db => db.prepare("SELECT purpose_ref, principal_id FROM policy_grants LIMIT 1").get() as {purpose_ref: string; principal_id: string});
      assert.equal(grant.principal_id, localProcessPrincipal().id);
      assert.equal(grant.purpose_ref, 'first-owner-bootstrap');
      db.transaction(db => db.prepare("UPDATE policy_grants SET status='revoked', revoked_at=?, revoked_by=?, revocation_reason='local test', version=version+1 WHERE permission='task:read'").run(new Date().toISOString(), localProcessPrincipal().id));
    } finally { db.close(); }
    const revoked = await cli(f.data, ['task', 'list', '--project', project.id, '--json']);
    assert.equal(revoked.code, 4, revoked.stderr);
    const stillRevoked = await cli(f.data, ['task', 'list', '--project', project.id, '--json']);
    assert.equal(stillRevoked.code, 4);
    assert.equal((await cli(f.data, ['project', 'list', '--json'])).code, 0);
    assert.equal(statSync(join(f.data, 'core.sqlite')).mode & 0o777, 0o600);
    const live = new CoreDatabase(join(f.data, 'core.sqlite'));
    const backup = join(f.directory, 'backup.sqlite');
    try { await live.backup(backup); } finally { live.close(); }
    const restored = join(f.directory, 'restored'); mkdirSync(restored, {mode: 0o700});
    copyFileSync(backup, join(restored, 'core.sqlite'));
    const restoredList = await cli(restored, ['project', 'list', '--json']);
    assert.equal(restoredList.code, 0, restoredList.stderr);
    assert.equal(JSON.parse(restoredList.stdout)[0].id, project.id);
    assert.equal(JSON.parse(restoredList.stdout)[0].repository, 'owner/rebound');
    assert.equal((await cli(restored, ['task', 'list', '--project', project.id, '--json'])).code, 4);

  } finally { f.close(); }
});

test('local first-project initialization refuses to claim existing unowned Projects', async () => {
  const f = fixture();
  try {
    const core = openLocalCliCore(); core.close();
    const db = new CoreDatabase(join(f.data, 'core.sqlite'));
    new ProjectRepository(db).create('Existing unowned project', 'legacy'); db.close();
    const result = await cli(f.data, ['project', 'create', 'New', 'owner/new', '--json']);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /ownership recovery/);
    const reopened = new CoreDatabase(join(f.data, 'core.sqlite'));
    try { assert.equal(reopened.read(db => (db.prepare('SELECT count(*) AS count FROM core_projects').get() as {count: number}).count), 1); }
    finally { reopened.close(); }
  } finally { f.close(); }
});

test('concurrent first-project CLI calls serialize installation without duplicating owner or corrupting SQLite', async () => {
  const f = fixture();
  try {
    const results = await Promise.all(Array.from({length: 3}, () => cli(f.data, ['project', 'create', 'Concurrent', 'owner/shared', '--json'])));
    assert.equal(results.filter(result => result.code === 0).length, 1, JSON.stringify(results));
    const db = new CoreDatabase(join(f.data, 'core.sqlite'));
    try {
      assert.equal(db.read(db => (db.prepare('SELECT count(*) AS count FROM core_project_memberships').get() as {count: number}).count), 1);
      assert.deepEqual(db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally { db.close(); }
  } finally { f.close(); }
});

test('local Core refuses directory aliases, writable ancestors, unsafe DB aliases and insecure permissions without modifying them', () => {
  const f = fixture();
  try {
    mkdirSync(f.data, {mode: 0o700});
    chmodSync(f.data, 0o755);
    assert.throws(() => openLocalCliCore(), /private directory/);
    assert.equal(statSync(f.data).mode & 0o777, 0o755);
    chmodSync(f.data, 0o700);
    const alias = join(f.directory, 'alias'); symlinkSync(f.data, alias);
    process.env.AECC_DATA_DIR = join(alias, 'child');
    assert.throws(() => openLocalCliCore(), /Symlink/);
    process.env.AECC_DATA_DIR = f.data;
    chmodSync(f.directory, 0o777);
    assert.throws(() => openLocalCliCore(), /ancestors/);
    chmodSync(f.directory, 0o700);
    const core = openLocalCliCore(); core.close();
    const original = readFileSync(join(f.data, 'core.sqlite'));
    const target = join(f.directory, 'linked.sqlite'); linkSync(join(f.data, 'core.sqlite'), target);
    assert.throws(() => openLocalCliCore(), /not linked/);
    assert.deepEqual(readFileSync(target), original);
    rmSync(target);
    symlinkSync(join(f.directory, 'outside.sqlite'), join(f.data, 'core.sqlite-wal'));
    assert.throws(() => openLocalCliCore(), /not linked/);
    assert.deepEqual(readFileSync(join(f.data, 'core.sqlite')), original);
  } finally { f.close(); }
});
