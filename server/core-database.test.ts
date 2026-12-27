import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { chmod, mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { CoreDatabase, ProjectRepository, RepositoryRepository } from './core-database.js';

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-core-db-'));
  const path = join(directory, 'aecc.sqlite');
  return { directory, path, open: () => new CoreDatabase(path) };
}

test('Core SQLite applies immutable migrations and enforces project/repository relations', async () => {
  const f = await fixture();
  try {
    const db = f.open();
    assert.equal(db.journalMode, 'wal');
    assert.equal(db.foreignKeysEnabled, true);
    assert.equal((await stat(f.path)).mode & 0o777, 0o600);
    assert.deepEqual(db.appliedMigrations.map(migration => [migration.version, migration.name]), [[1, '0001_core.sql']]);
    const projects = new ProjectRepository(db);
    const repositories = new RepositoryRepository(db);
    const project = projects.create('  AECC  ', 'project-aecc');
    assert.equal(project.name, 'AECC');
    assert.equal(project.version, 1);
    assert.equal(projects.rename(project.id, 1, 'AECC Cloud'), true);
    assert.equal(projects.rename(project.id, 1, 'stale update'), false);
    assert.equal(projects.get(project.id)?.name, 'AECC Cloud');
    assert.equal(projects.get(project.id)?.version, 2);

    const repository = repositories.create('GitHub', 'https://github.com/zwdjoin/aecc', '1494019137', 'repo-aecc');
    repositories.link(project.id, repository.id, 'source', 'main');
    assert.deepEqual(repositories.listForProject(project.id).map(item => item.canonicalUrl), ['https://github.com/zwdjoin/aecc']);
    assert.throws(() => repositories.link('missing-project', repository.id, 'source'), /FOREIGN KEY/);
    assert.throws(() => repositories.create('github', 'https://github.com/zwdjoin/aecc'), /UNIQUE/);
    assert.deepEqual(db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    db.close();

    const reopened = f.open();
    assert.equal(reopened.appliedMigrations.length, 1);
    assert.equal(new ProjectRepository(reopened).get(project.id)?.name, 'AECC Cloud');
    reopened.close();
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Core SQLite concurrent first-open serializes schema migration across processes', async () => {
  const f = await fixture();
  try {
    const probe = `import { CoreDatabase } from './server/core-database.ts';\nconst db = new CoreDatabase(${JSON.stringify(f.path)});\nconsole.log(db.appliedMigrations.length);\ndb.close();`;
    const children = Array.from({ length: 6 }, () => spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', probe], {
      cwd: process.cwd(), encoding: 'utf8', timeout: 15000
    }));
    assert.deepEqual(children.map(child => child.status), [0, 0, 0, 0, 0, 0], children.map(child => child.stderr).join('\n'));
    const db = f.open();
    assert.equal(db.appliedMigrations.length, 1);
    assert.deepEqual(db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    db.close();
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Core SQLite transaction rolls back all writes after an exception', async () => {
  const f = await fixture();
  try {
    const db = f.open();
    const projects = new ProjectRepository(db);
    assert.throws(() => db.transaction(connection => {
      connection.prepare(`INSERT INTO core_projects(id, name, status, version, created_at, updated_at)
        VALUES ('temporary', 'Temporary', 'active', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`).run();
      throw new Error('injected failure');
    }), /injected failure/);
    assert.equal(projects.get('temporary'), null);
    db.close();
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Core SQLite migration checksum drift is rejected without replacing historical migration state', async () => {
  const f = await fixture();
  const migrationDirectory = join(f.directory, 'migrations');
  await mkdir(migrationDirectory);
  const migrationPath = join(migrationDirectory, '0001_probe.sql');
  try {
    await writeFile(migrationPath, 'CREATE TABLE probe(id TEXT PRIMARY KEY);\n');
    const original = new CoreDatabase(f.path, migrationDirectory);
    const firstChecksum = original.appliedMigrations[0].checksum;
    original.close();
    await writeFile(migrationPath, 'CREATE TABLE probe(id TEXT PRIMARY KEY, changed TEXT);\n');
    assert.throws(() => new CoreDatabase(f.path, migrationDirectory), /checksum mismatch/);
    const raw = new Database(f.path, { readonly: true });
    try {
      assert.equal((raw.prepare('SELECT checksum FROM meta_schema_migrations WHERE version = 1').get() as { checksum: string }).checksum, firstChecksum);
      assert.equal((raw.prepare("SELECT count(*) AS count FROM pragma_table_info('probe') WHERE name = 'changed'").get() as { count: number }).count, 0);
    } finally {
      raw.close();
    }
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Core SQLite online backup restores committed state and passes integrity checks', async () => {
  const f = await fixture();
  const backupPath = join(f.directory, 'backup.sqlite');
  try {
    const db = f.open();
    const project = new ProjectRepository(db).create('Backup source', 'backup-source');
    const existingBackup = new Database(backupPath);
    existingBackup.close();
    await chmod(backupPath, 0o644);
    await db.backup(backupPath);
    assert.equal((await stat(backupPath)).mode & 0o777, 0o600);
    db.close();

    const backup = new Database(backupPath, { readonly: true });
    try {
      const restored = backup.prepare('SELECT id, name, status, version FROM core_projects WHERE id = ?').get(project.id) as object;
      assert.deepEqual({ ...restored }, { id: project.id, name: 'Backup source', status: 'active', version: 1 });
      assert.equal(backup.pragma('integrity_check', { simple: true }) as string, 'ok');
      assert.equal((backup.pragma('foreign_key_check') as unknown[]).length, 0);
    } finally {
      backup.close();
    }
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});
