import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';

const root = new URL('../', import.meta.url).pathname;
const evidenceDir = join(root, 'docs/development/evidence');
const evidencePath = join(evidenceDir, 'MVP1-SQLITE-CLOUD-PROBE.json');
const temp = await mkdtemp(join(tmpdir(), 'aecc-mvp1-sqlite-'));
const dbPath = join(temp, 'aecc.sqlite');
const backupPath = join(temp, 'aecc.backup.sqlite');
const db = new DatabaseSync(dbPath);
const results = {};

try {
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 500;');
  results.foreignKeys = db.prepare('PRAGMA foreign_keys').get().foreign_keys === 1;
  results.journalMode = db.prepare('PRAGMA journal_mode = WAL').get().journal_mode;
  assert.equal(results.foreignKeys, true);
  assert.equal(results.journalMode, 'wal');

  const migrationSql = `
    CREATE TABLE meta_schema_migrations (
      version INTEGER PRIMARY KEY CHECK(version > 0),
      name TEXT NOT NULL,
      checksum TEXT NOT NULL CHECK(length(checksum) = 64),
      applied_at TEXT NOT NULL
    );
    CREATE TABLE core_projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL CHECK(length(trim(name)) > 0),
      version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0)
    );
    CREATE TABLE planning_tasks (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
      title TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('planned', 'active', 'done')),
      version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
      UNIQUE(project_id, title)
    );
    CREATE INDEX planning_tasks_project_status ON planning_tasks(project_id, status);
  `;
  db.exec(migrationSql);
  const migrationHash = createHash('sha256').update(migrationSql).digest('hex');
  db.prepare('INSERT INTO meta_schema_migrations VALUES (?, ?, ?, ?)')
    .run(1, 'core-bootstrap', migrationHash, new Date().toISOString());
  db.prepare('INSERT INTO core_projects(id, name) VALUES (?, ?)').run('project-1', 'AECC');
  db.prepare('INSERT INTO planning_tasks(id, project_id, title, status) VALUES (?, ?, ?, ?)')
    .run('task-1', 'project-1', 'Cloud SQLite probe', 'active');

  let uniqueRejected = false;
  try {
    db.prepare('INSERT INTO planning_tasks(id, project_id, title, status) VALUES (?, ?, ?, ?)')
      .run('task-duplicate', 'project-1', 'Cloud SQLite probe', 'active');
  } catch (error) {
    uniqueRejected = error.code === 'ERR_SQLITE_ERROR';
  }
  assert.equal(uniqueRejected, true);
  results.uniqueConstraint = uniqueRejected;

  let foreignKeyRejected = false;
  try {
    db.prepare('INSERT INTO planning_tasks(id, project_id, title, status) VALUES (?, ?, ?, ?)')
      .run('task-orphan', 'missing-project', 'Orphan', 'planned');
  } catch (error) {
    foreignKeyRejected = error.code === 'ERR_SQLITE_ERROR';
  }
  assert.equal(foreignKeyRejected, true);
  results.foreignKeyConstraint = foreignKeyRejected;

  db.exec('BEGIN IMMEDIATE');
  db.prepare('INSERT INTO core_projects(id, name) VALUES (?, ?)').run('rolled-back', 'Rollback probe');
  db.exec('ROLLBACK');
  results.transactionRollback = db.prepare('SELECT count(*) AS n FROM core_projects WHERE id = ?')
    .get('rolled-back').n === 0;
  assert.equal(results.transactionRollback, true);

  const changed = db.prepare('UPDATE planning_tasks SET status = ?, version = version + 1 WHERE id = ? AND version = ?')
    .run('done', 'task-1', 1);
  results.optimisticUpdateChanges = changed.changes;
  results.staleVersionUpdateChanges = db.prepare('UPDATE planning_tasks SET status = ?, version = version + 1 WHERE id = ? AND version = ?')
    .run('active', 'task-1', 1).changes;
  assert.equal(results.optimisticUpdateChanges, 1);
  assert.equal(results.staleVersionUpdateChanges, 0);

  await backup(db, backupPath);
  results.backupApi = 'PASS';
  db.close();
  const restored = new DatabaseSync(backupPath);
  results.backupReadback = { ...restored.prepare('SELECT p.name, t.status FROM core_projects p JOIN planning_tasks t ON t.project_id = p.id WHERE t.id = ?')
    .get('task-1') };
  assert.deepEqual(results.backupReadback, { name: 'AECC', status: 'done' });
  results.integrityCheck = restored.prepare('PRAGMA integrity_check').get().integrity_check;
  results.foreignKeyCheckRows = restored.prepare('PRAGMA foreign_key_check').all().length;
  assert.equal(results.integrityCheck, 'ok');
  assert.equal(results.foreignKeyCheckRows, 0);
  restored.close();

  const packageLockRaw = await readFile(join(root, 'package-lock.json'));
  const packageLock = JSON.parse(packageLockRaw.toString('utf8'));
  const betterDatabase = new Database(':memory:');
  const betterSqliteVersion = betterDatabase.prepare('select sqlite_version() as version').get().version;
  betterDatabase.close();
  const evidence = {
    probe: 'MVP1-SQLITE-CLOUD-PROBE',
    nodeVersion: process.version,
    runtimeApi: 'node:sqlite DatabaseSync + backup',
    result: 'PASS',
    results,
    fixtureMigrationChecksum: migrationHash,
    betterSqlite3: {
      version: packageLock.packages['node_modules/better-sqlite3'].version,
      declaredNodeEngine: packageLock.packages['node_modules/better-sqlite3'].engines.node,
      bundledSqliteVersion: betterSqliteVersion
    },
    packageLockSha256: createHash('sha256').update(packageLockRaw).digest('hex'),
    scope: 'temporary Cloud fixture; no user data; no production database or migration was changed',
    limitations: [
      'No process-crash fault injection or concurrent multi-process writer test.',
      'No production migration runner was implemented by this probe.',
      'No target macOS runtime/packaging validation.',
      'The node:sqlite probe verifies runtime capabilities only; production code now uses the separately pinned better-sqlite3 package.'
    ]
  };
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 });
  console.log(JSON.stringify({ evidencePath, result: evidence.result, results }, null, 2));
} finally {
  if (db.isOpen) db.close();
  await rm(temp, { recursive: true, force: true });
}
