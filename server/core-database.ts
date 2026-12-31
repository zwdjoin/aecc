import { installApplicabilityGuard } from './applicability-trust.js';
import { installEvidenceWriteGuard } from './evidence-trust.js';
import Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, closeSync, constants, fchmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  status: 'active' | 'paused' | 'archived';
  version: number;
  createdAt: string;
  updatedAt: string;
}

function readMigrations(directory: string): Migration[] {
  const entries = readdirSync(directory).filter(name => /^\d{4}_[a-z0-9_-]+\.sql$/.test(name)).sort();
  const migrations = entries.map(name => {
    const match = /^(\d{4})_(.+)\.sql$/.exec(name)!;
    return { version: Number(match[1]), name, sql: readFileSync(join(directory, name), 'utf8') };
  });
  for (let index = 0; index < migrations.length; index++) {
    if (migrations[index].version !== index + 1) throw new Error('SQLite migrations must have contiguous versions starting at 0001');
    if (!migrations[index].sql.trim()) throw new Error(`SQLite migration ${migrations[index].name} is empty`);
  }
  return migrations;
}

function checksum(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

function enableWal(database: Database.Database): void {
  const deadline = Date.now() + 5000;
  while (true) {
    try {
      const mode = database.pragma('journal_mode = WAL', { simple: true }) as string;
      if (mode.toLowerCase() !== 'wal') throw new Error(`SQLite refused WAL mode: ${mode}`);
      return;
    } catch (error) {
      if ((error as { code?: string }).code !== 'SQLITE_BUSY' || Date.now() >= deadline) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

export class CoreDatabase {
  private readonly database: Database.Database;
  private readonly migrations: Migration[];
  private readonly sourcePath: string | null;
  private readonly sourceIdentity: { dev: number; ino: number } | null;

  constructor(path: string, migrationDirectory = fileURLToPath(new URL('./migrations/', import.meta.url))) {
    this.migrations = readMigrations(migrationDirectory);
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.database = new Database(path, { timeout: 5000 });
    installEvidenceWriteGuard(this.database);
    installApplicabilityGuard(this.database);
    try {
      if (path !== ':memory:') chmodSync(path, 0o600);
      this.sourcePath = path === ':memory:' ? null : realpathSync(path);
      const sourceStat = this.sourcePath === null ? null : statSync(this.sourcePath);
      this.sourceIdentity = sourceStat === null ? null : { dev: sourceStat.dev, ino: sourceStat.ino };
      this.database.pragma('busy_timeout = 5000');
      this.database.pragma('foreign_keys = ON');
      this.database.pragma('synchronous = NORMAL');
      if (path !== ':memory:') enableWal(this.database);
      this.applyMigrations();
    } catch (error) {
      this.database.close();
      throw error;
    }
  }

  private applyMigrations(): void {
    this.database.exec(`CREATE TABLE IF NOT EXISTS meta_schema_migrations (
      version INTEGER PRIMARY KEY CHECK (version > 0),
      name TEXT NOT NULL,
      checksum TEXT NOT NULL CHECK (length(checksum) = 64),
      applied_at TEXT NOT NULL
    )`);
    const available = new Map(this.migrations.map(migration => [migration.version, migration]));
    const applyPending = this.database.transaction(() => {
      // Read only after BEGIN IMMEDIATE acquires the write reservation. A
      // competing process may have completed these migrations while we waited.
      const applied = this.database.prepare('SELECT version, name, checksum FROM meta_schema_migrations ORDER BY version').all() as Array<{ version: number; name: string; checksum: string }>;
      for (const record of applied) {
        const migration = available.get(record.version);
        if (!migration) throw new Error(`Applied SQLite migration ${record.version} is missing from this build`);
        if (record.name !== migration.name || record.checksum !== checksum(migration.sql)) {
          throw new Error(`Applied SQLite migration ${record.version} checksum mismatch`);
        }
      }
      const appliedVersions = new Set(applied.map(record => record.version));
      const insert = this.database.prepare('INSERT INTO meta_schema_migrations(version, name, checksum, applied_at) VALUES (?, ?, ?, ?)');
      let expected = applied.length + 1;
      for (const migration of this.migrations) {
        if (appliedVersions.has(migration.version)) continue;
        if (migration.version !== expected) throw new Error(`SQLite migration ${migration.version} cannot follow version ${expected - 1}`);
        this.database.exec(migration.sql);
        insert.run(migration.version, migration.name, checksum(migration.sql), new Date().toISOString());
        expected++;
      }
    });
    applyPending.immediate();
  }

  transaction<T>(work: (database: Database.Database) => T): T {
    return this.database.transaction(work).immediate(this.database);
  }

  read<T>(work: (database: Database.Database) => T): T {
    return work(this.database);
  }

  readSnapshot<T>(work: (database: Database.Database) => T): T {
    return this.database.transaction(work).deferred(this.database);
  }

  get appliedMigrations(): ReadonlyArray<{ version: number; name: string; checksum: string }> {
    return this.database.prepare('SELECT version, name, checksum FROM meta_schema_migrations ORDER BY version').all() as Array<{ version: number; name: string; checksum: string }>;
  }

  get journalMode(): string {
    return (this.database.pragma('journal_mode', { simple: true }) as string).toLowerCase();
  }

  get foreignKeysEnabled(): boolean {
    return this.database.pragma('foreign_keys', { simple: true }) === 1;
  }

  integrityCheck(): { integrity: string; foreignKeyViolations: number } {
    const integrity = this.database.pragma('integrity_check', { simple: true }) as string;
    const foreignKeyViolations = (this.database.pragma('foreign_key_check') as unknown[]).length;
    return { integrity, foreignKeyViolations };
  }

  async backup(destination: string): Promise<void> {
    const absoluteDestination = resolve(destination);
    const realParent = realpathSync(dirname(absoluteDestination));
    const destinationPath = join(realParent, basename(absoluteDestination));
    const relatedPaths = [destinationPath, `${destinationPath}-wal`, `${destinationPath}-shm`];
    if (this.sourcePath !== null && relatedPaths.some(path => path === this.sourcePath || path === `${this.sourcePath}-wal` || path === `${this.sourcePath}-shm`)) {
      throw new Error('Backup destination conflicts with the open source database or its SQLite sidecars');
    }
    for (const path of relatedPaths) {
      try {
        const existing = lstatSync(path);
        if (path === destinationPath && this.sourceIdentity !== null && existing.isFile()) {
          const identity = statSync(path);
          if (identity.dev === this.sourceIdentity.dev && identity.ino === this.sourceIdentity.ino) {
            throw new Error('Backup destination identifies the open source database');
          }
        }
        throw new Error(`Backup destination already exists: ${path}`);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    const temporaryDirectory = mkdtempSync(join(realParent, '.aecc-sqlite-backup-'));
    chmodSync(temporaryDirectory, 0o700);
    const temporaryPath = join(temporaryDirectory, 'backup.sqlite');
    try {
      const flags = constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0);
      const descriptor = openSync(temporaryPath, flags, 0o600);
      try {
        fchmodSync(descriptor, 0o600);
      } finally {
        closeSync(descriptor);
      }
      await this.database.backup(temporaryPath);
      chmodSync(temporaryPath, 0o600);
      // linkSync is an atomic no-clobber publish: an existing target created
      // after the checks above cannot be overwritten by a racing writer.
      linkSync(temporaryPath, destinationPath);
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }

  close(): void {
    this.database.close();
  }
}

export class ProjectRepository {
  constructor(private readonly database: CoreDatabase) {}

  create(name: string, id: string = randomUUID()): ProjectRecord {
    const normalized = name.trim();
    if (!normalized) throw new Error('Project name is required');
    const now = new Date().toISOString();
    this.database.transaction(db => {
      db.prepare('INSERT INTO core_projects(id, name, status, version, created_at, updated_at) VALUES (?, ?, \'active\', 1, ?, ?)')
        .run(id, normalized, now, now);
    });
    return this.get(id)!;
  }

  get(id: string): ProjectRecord | null {
    const row = this.database.read(db => db.prepare('SELECT id, name, status, version, created_at AS createdAt, updated_at AS updatedAt FROM core_projects WHERE id = ?').get(id)) as ProjectRecord | undefined;
    return row ?? null;
  }

  rename(id: string, expectedVersion: number, name: string): boolean {
    const normalized = name.trim();
    if (!normalized || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid Project update');
    const result = this.database.transaction(db => db.prepare(`UPDATE core_projects
      SET name = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`)
      .run(normalized, new Date().toISOString(), id, expectedVersion));
    return result.changes === 1;
  }
}

export interface RepositoryRecord {
  id: string;
  provider: string;
  canonicalUrl: string;
  platformRepoId: string | null;
  createdAt: string;
}

export class RepositoryRepository {
  constructor(private readonly database: CoreDatabase) {}

  create(provider: string, canonicalUrl: string, platformRepoId: string | null = null, id: string = randomUUID()): RepositoryRecord {
    const normalizedProvider = provider.trim().toLowerCase();
    const normalizedUrl = canonicalUrl.trim();
    if (!normalizedProvider || !normalizedUrl) throw new Error('Repository provider and canonical URL are required');
    const createdAt = new Date().toISOString();
    this.database.transaction(db => {
      db.prepare('INSERT INTO core_repositories(id, provider, canonical_url, platform_repo_id, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, normalizedProvider, normalizedUrl, platformRepoId, createdAt);
    });
    return { id, provider: normalizedProvider, canonicalUrl: normalizedUrl, platformRepoId, createdAt };
  }

  link(projectId: string, repositoryId: string, purpose: 'source' | 'requirements' | 'documentation' | 'delivery', defaultBranch: string | null = null): void {
    const id = randomUUID();
    this.database.transaction(db => {
      db.prepare('INSERT INTO core_project_repositories(id, project_id, repository_id, purpose, default_branch, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, projectId, repositoryId, purpose, defaultBranch, new Date().toISOString());
    });
  }

  listForProject(projectId: string): RepositoryRecord[] {
    return this.database.read(db => db.prepare(`SELECT r.id, r.provider, r.canonical_url AS canonicalUrl,
      r.platform_repo_id AS platformRepoId, r.created_at AS createdAt
      FROM core_repositories r JOIN core_project_repositories pr ON pr.repository_id = r.id
      WHERE pr.project_id = ? ORDER BY pr.purpose, r.canonical_url`).all(projectId)) as RepositoryRecord[];
  }
}
