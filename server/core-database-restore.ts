import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, constants, fchmodSync, linkSync, lstatSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CoreDatabase } from './core-database.js';

function supportedMigrations(): Map<number, { name: string; checksum: string }> {
  const directory = fileURLToPath(new URL('./migrations/', import.meta.url));
  const names = readdirSync(directory).filter(name => /^\d{4}_[a-z0-9_-]+\.sql$/.test(name)).sort();
  const supported = new Map<number, { name: string; checksum: string }>();
  names.forEach((filename, index) => {
    const match = /^(\d{4})_(.+)\.sql$/.exec(filename)!;
    const version = Number(match[1]);
    if (version !== index + 1) throw new Error('Installed AECC migrations are not contiguous');
    supported.set(version, {
      name: filename,
      checksum: createHash('sha256').update(readFileSync(join(directory, filename))).digest('hex')
    });
  });
  return supported;
}

export interface CoreDatabaseCheck {
  databasePath: string;
  integrity: 'ok';
  foreignKeyViolations: 0;
  schemaVersion: number;
}

function regularDatabaseFile(path: string, label: string): string {
  const absolutePath = resolve(path);
  let entry;
  try {
    entry = lstatSync(absolutePath);
  } catch (error) {
    throw new Error(`${label} does not exist or cannot be read`, { cause: error });
  }
  if (!entry.isFile() || entry.isSymbolicLink()) throw new Error(`${label} must be a regular file, not a symlink`);
  return realpathSync(absolutePath);
}

function destinationFile(path: string): { path: string; parent: string } {
  const absolutePath = resolve(path);
  const parent = realpathSync(dirname(absolutePath));
  const name = basename(absolutePath);
  if (!name || name === '.' || name === '..') throw new Error('Restore destination must be a file path');
  return { path: join(parent, name), parent };
}

function assertNewDestination(path: string): void {
  for (const candidate of [path, `${path}-wal`, `${path}-shm`]) {
    try {
      lstatSync(candidate);
      throw new Error(`Restore destination already exists: ${candidate}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

function inspectOpenDatabase(database: Database.Database, databasePath: string): CoreDatabaseCheck {
  const integrity = database.pragma('integrity_check', { simple: true });
  if (integrity !== 'ok') throw new Error(`SQLite integrity check failed: ${String(integrity)}`);
  const foreignKeyViolations = (database.pragma('foreign_key_check') as unknown[]).length;
  if (foreignKeyViolations !== 0) throw new Error(`SQLite foreign key check found ${foreignKeyViolations} violation(s)`);

  let migrations: Array<{ version: number; name: string; checksum: string }>;
  try {
    migrations = database.prepare('SELECT version, name, checksum FROM meta_schema_migrations ORDER BY version').all() as
      Array<{ version: number; name: string; checksum: string }>;
  } catch (error) {
    throw new Error('File is not an initialized AECC Core database', { cause: error });
  }
  if (migrations.length === 0 || migrations.some((row, index) => row.version !== index + 1)) {
    throw new Error('AECC Core migration history is missing or non-contiguous');
  }
  const supported = supportedMigrations();
  for (const migration of migrations) {
    const expected = supported.get(migration.version);
    if (!expected) throw new Error(`Database schema ${migration.version} is newer than this AECC build supports`);
    if (migration.name !== expected.name || migration.checksum !== expected.checksum) {
      throw new Error(`AECC Core migration ${migration.version} checksum mismatch`);
    }
  }
  return { databasePath, integrity: 'ok', foreignKeyViolations: 0, schemaVersion: migrations.at(-1)!.version };
}

export function verifyCoreDatabase(databasePath: string): CoreDatabaseCheck {
  const canonicalPath = regularDatabaseFile(databasePath, 'Database');
  const database = new Database(canonicalPath, { readonly: true, fileMustExist: true, timeout: 5000 });
  try {
    database.pragma('foreign_keys = ON');
    return inspectOpenDatabase(database, canonicalPath);
  } finally {
    database.close();
  }
}

export async function backupCoreDatabase(databasePath: string, destinationPath: string): Promise<CoreDatabaseCheck> {
  const sourcePath = regularDatabaseFile(databasePath, 'Database');
  const target = destinationFile(destinationPath);
  if (target.path === sourcePath) throw new Error('Backup destination identifies the source database');
  const database = new CoreDatabase(sourcePath);
  try {
    await database.backup(target.path);
  } finally {
    database.close();
  }
  try {
    return verifyCoreDatabase(target.path);
  } catch (error) {
    throw new Error(`Backup was created at ${target.path}, but verification failed: ${error instanceof Error ? error.message : 'unknown verification error'}`, { cause: error });
  }
}

/** Restore an AECC backup into a new file; never replace an existing database or backup. */
export async function restoreCoreDatabase(backupPath: string, destinationPath: string): Promise<CoreDatabaseCheck> {
  const sourcePath = regularDatabaseFile(backupPath, 'Backup');
  const target = destinationFile(destinationPath);
  if (target.path === sourcePath) throw new Error('Restore destination identifies the backup source');
  assertNewDestination(target.path);

  const source = new Database(sourcePath, { readonly: true, fileMustExist: true, timeout: 5000 });
  let sourceClosed = false;
  const temporaryDirectory = mkdtempSync(join(target.parent, '.aecc-core-restore-'));
  chmodSync(temporaryDirectory, 0o700);
  const temporaryPath = join(temporaryDirectory, 'restored.sqlite');
  try {
    source.pragma('foreign_keys = ON');
    inspectOpenDatabase(source, sourcePath);

    const flags = constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0);
    const descriptor = openSync(temporaryPath, flags, 0o600);
    try {
      fchmodSync(descriptor, 0o600);
    } finally {
      closeSync(descriptor);
    }
    await source.backup(temporaryPath);
    source.close();
    sourceClosed = true;

    chmodSync(temporaryPath, 0o600);
    // CoreDatabase verifies migration checksums and upgrades the private copy before publish.
    const restored = new CoreDatabase(temporaryPath);
    let check: CoreDatabaseCheck;
    try {
      const integrity = restored.integrityCheck();
      if (integrity.integrity !== 'ok' || integrity.foreignKeyViolations !== 0) {
        throw new Error('Restored database failed integrity or foreign key validation');
      }
      check = {
        databasePath: target.path,
        integrity: 'ok',
        foreignKeyViolations: 0,
        schemaVersion: restored.appliedMigrations.at(-1)!.version
      };
    } finally {
      restored.close();
    }

    assertNewDestination(target.path);
    // Hard-link publication is atomic and cannot overwrite a target created after validation.
    linkSync(temporaryPath, target.path);
    return check;
  } finally {
    if (!sourceClosed) source.close();
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}
