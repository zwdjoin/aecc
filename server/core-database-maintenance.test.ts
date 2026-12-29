import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { backupCoreDatabase, restoreCoreDatabase, verifyCoreDatabase } from './core-database-restore.js';
import { runCoreDatabaseCommand } from './core-database-cli.js';

function digest(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

async function makeCurrentBackup(directory: string): Promise<{ databasePath: string; backupPath: string; backupDigest: string }> {
  const databasePath = join(directory, 'source.sqlite');
  const backupPath = join(directory, 'backup.sqlite');
  const database = new CoreDatabase(databasePath);
  try {
    new ProjectRepository(database).create('Recovery fixture', 'recovery-fixture');
    await database.backup(backupPath);
  } finally {
    database.close();
  }
  return { databasePath, backupPath, backupDigest: digest(backupPath) };
}

test('Core database CLI verifies backups and restores into a new path with current migrations', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'aecc-core-db-restore-'));
  try {
    const { backupPath, backupDigest } = await makeCurrentBackup(directory);
    const sourcePath = join(directory, 'source.sqlite');
    const cliBackupPath = join(directory, 'cli-backup.sqlite');
    const cliBackupCheck = await runCoreDatabaseCommand(['backup', '--database', sourcePath, '--destination', cliBackupPath]) as ReturnType<typeof verifyCoreDatabase>;
    assert.equal(cliBackupCheck.integrity, 'ok');
    const cliBackupDigest = digest(cliBackupPath);
    const checked = await runCoreDatabaseCommand(['verify', '--database', cliBackupPath]) as ReturnType<typeof verifyCoreDatabase>;
    assert.equal(checked.integrity, 'ok');
    assert.equal(checked.foreignKeyViolations, 0);

    const restoredPath = join(directory, 'restored.sqlite');
    const result = await runCoreDatabaseCommand(['restore', '--backup', cliBackupPath, '--destination', restoredPath]) as ReturnType<typeof verifyCoreDatabase>;
    assert.equal(result.databasePath, restoredPath);
    assert.equal(result.schemaVersion, checked.schemaVersion);
    assert.equal(statSync(restoredPath).mode & 0o777, 0o600);
    assert.equal(digest(cliBackupPath), cliBackupDigest);
    assert.equal(digest(backupPath), backupDigest);

    const restored = new CoreDatabase(restoredPath);
    try {
      assert.equal(new ProjectRepository(restored).get('recovery-fixture')?.name, 'Recovery fixture');
      assert.deepEqual(restored.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally {
      restored.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('online backup captures committed data while the production Core adapter remains open in WAL mode', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'aecc-core-db-live-wal-'));
  const sourcePath = join(directory, 'active.sqlite');
  const backupPath = join(directory, 'active-backup.sqlite');
  const source = new CoreDatabase(sourcePath);
  try {
    const projects = new ProjectRepository(source);
    projects.create('Committed before backup', 'wal-before');
    assert.equal(source.journalMode, 'wal');

    const result = await backupCoreDatabase(sourcePath, backupPath);
    assert.equal(result.integrity, 'ok');
    projects.create('Committed after backup', 'wal-after');

    const snapshot = new CoreDatabase(backupPath);
    try {
      const snapshotProjects = new ProjectRepository(snapshot);
      assert.equal(snapshotProjects.get('wal-before')?.name, 'Committed before backup');
      assert.equal(snapshotProjects.get('wal-after'), null);
    } finally {
      snapshot.close();
    }
    assert.equal(projects.get('wal-after')?.name, 'Committed after backup');
  } finally {
    source.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('restore upgrades an older backup on a private copy and leaves the original backup unchanged', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'aecc-core-db-upgrade-'));
  const migrationsDirectory = fileURLToPath(new URL('./migrations/', import.meta.url));
  const oldMigrationsDirectory = join(directory, 'old-migrations');
  mkdirSync(oldMigrationsDirectory, { mode: 0o700 });
  const migrations = readdirSync(migrationsDirectory).filter(name => /^\d{4}_[a-z0-9_-]+\.sql$/.test(name)).sort();
  assert.ok(migrations.length >= 2);
  for (const migration of migrations.slice(0, -1)) copyFileSync(join(migrationsDirectory, migration), join(oldMigrationsDirectory, migration));

  try {
    const sourcePath = join(directory, 'old.sqlite');
    const backupPath = join(directory, 'old-backup.sqlite');
    const oldDatabase = new CoreDatabase(sourcePath, oldMigrationsDirectory);
    try {
      new ProjectRepository(oldDatabase).create('Old schema project', 'old-schema-project');
      await oldDatabase.backup(backupPath);
    } finally {
      oldDatabase.close();
    }
    const sourceDigest = digest(backupPath);
    const oldSchemaVersion = migrations.length - 1;
    assert.equal(verifyCoreDatabase(backupPath).schemaVersion, oldSchemaVersion);

    const restoredPath = join(directory, 'upgraded.sqlite');
    const restoredCheck = await restoreCoreDatabase(backupPath, restoredPath);
    assert.equal(restoredCheck.schemaVersion, migrations.length);
    assert.equal(digest(backupPath), sourceDigest);

    const restored = new CoreDatabase(restoredPath);
    try {
      assert.equal(new ProjectRepository(restored).get('old-schema-project')?.name, 'Old schema project');
      assert.deepEqual(restored.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally {
      restored.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('restore rejects source aliases, existing targets and sidecar conflicts without overwriting data', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'aecc-core-db-no-clobber-'));
  try {
    const { backupPath, backupDigest } = await makeCurrentBackup(directory);
    await assert.rejects(restoreCoreDatabase(backupPath, backupPath), /identifies the backup source/);

    const aliasDirectory = join(directory, 'parent-alias');
    symlinkSync(directory, aliasDirectory, 'dir');
    await assert.rejects(restoreCoreDatabase(backupPath, join(aliasDirectory, basename(backupPath))), /identifies the backup source/);

    const existingTarget = join(directory, 'existing.sqlite');
    const existingBytes = Buffer.from('keep existing target');
    writeFileSync(existingTarget, existingBytes, { mode: 0o600 });
    await assert.rejects(restoreCoreDatabase(backupPath, existingTarget), /already exists/);
    assert.deepEqual(readFileSync(existingTarget), existingBytes);

    const sidecarTarget = join(directory, 'sidecar-target.sqlite');
    const sidecarBytes = Buffer.from('keep sidecar');
    writeFileSync(`${sidecarTarget}-wal`, sidecarBytes, { mode: 0o600 });
    await assert.rejects(restoreCoreDatabase(backupPath, sidecarTarget), /already exists/);
    assert.equal(existsSync(sidecarTarget), false);
    assert.deepEqual(readFileSync(`${sidecarTarget}-wal`), sidecarBytes);
    assert.equal(digest(backupPath), backupDigest);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('verify rejects non-Core databases and CLI rejects unknown or incomplete arguments', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'aecc-core-db-invalid-'));
  const invalidPath = join(directory, 'not-a-database.sqlite');
  try {
    writeFileSync(invalidPath, 'not sqlite');
    assert.throws(() => verifyCoreDatabase(invalidPath));
    await assert.rejects(runCoreDatabaseCommand(['restore', '--backup', invalidPath]), /Usage:/);
    await assert.rejects(runCoreDatabaseCommand(['verify', '--database', invalidPath, '--extra', 'x']), /Usage:/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('verify and restore reject a tampered migration history without changing the backup', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'aecc-core-db-checksum-'));
  try {
    const { backupPath } = await makeCurrentBackup(directory);
    const database = new Database(backupPath);
    try {
      database.prepare('UPDATE meta_schema_migrations SET checksum = ? WHERE version = 1').run('f'.repeat(64));
    } finally {
      database.close();
    }
    const tamperedDigest = digest(backupPath);
    assert.throws(() => verifyCoreDatabase(backupPath), /checksum mismatch/);
    await assert.rejects(restoreCoreDatabase(backupPath, join(directory, 'must-not-exist.sqlite')), /checksum mismatch/);
    assert.equal(digest(backupPath), tamperedDigest);
    assert.equal(existsSync(join(directory, 'must-not-exist.sqlite')), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
