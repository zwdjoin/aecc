import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type Database from 'better-sqlite3';
import { CoreDatabase } from './core-database.js';
import { InputError, validate, type Project, type ProjectRegistry } from './registry.js';

interface ProjectRow {
  id: string;
  name: string;
  repository: string;
  statusLabels: string;
  priorityLabels: string;
}

function ensureSourceRepository(db: Database.Database, projectId: string, repository: string, now: string): void {
  let row = db.prepare(`SELECT id FROM core_repositories
    WHERE lower(provider) = 'github' AND lower(canonical_url) = lower(?)`).get(repository) as { id: string } | undefined;
  if (!row) {
    const id = randomUUID();
    db.prepare(`INSERT INTO core_repositories(id, provider, canonical_url, platform_repo_id, created_at)
      VALUES (?, 'github', ?, NULL, ?)`).run(id, repository, now);
    row = { id };
  }
  const linked = db.prepare(`SELECT 1 FROM core_project_repositories
    WHERE project_id = ? AND repository_id = ? AND purpose = 'source'`).get(projectId, row.id);
  if (!linked) {
    db.prepare(`INSERT INTO core_project_repositories(id, project_id, repository_id, purpose, default_branch, created_at)
      VALUES (?, ?, ?, 'source', NULL, ?)`).run(randomUUID(), projectId, row.id, now);
  }
}

/** Import the legacy JSON view once; keep its bytes untouched as historical input. */
export function importLegacyProjectRegistry(database: CoreDatabase, legacyPath: string): void {
  const sourcePath = resolve(legacyPath);
  let projects: Project[];
  let sourceBytes: Buffer;
  if (existsSync(sourcePath)) {
    sourceBytes = readFileSync(sourcePath);
    const parsed: unknown = JSON.parse(sourceBytes.toString('utf8'));
    if (!Array.isArray(parsed)) throw new Error('Legacy Project registry must contain an array');
    projects = parsed.map(item => validate(item, (item as { id?: string } | null)?.id as string));
  } else {
    // Do not import demo/default Projects into a fresh Core database. A new
    // installation must create its first Project together with its first Owner.
    projects = [];
    sourceBytes = Buffer.from('[]');
  }
  if (new Set(projects.map(project => project.id)).size !== projects.length) {
    throw new Error('Legacy Project registry contains duplicate Project IDs');
  }
  // Keep the existing Registry validation contract for default and legacy records.
  if (!existsSync(sourcePath)) projects = projects.map(project => validate(project, project.id));
  const sourceKey = `legacy-project-registry:${sourcePath}`;
  const sourceSha256 = createHash('sha256').update(sourceBytes).digest('hex');
  const now = new Date().toISOString();

  database.transaction(db => {
    if (db.prepare('SELECT 1 FROM core_legacy_project_imports WHERE source_key = ?').get(sourceKey)) return;
    for (const [displayOrder, project] of projects.entries()) {
      const current = db.prepare('SELECT name FROM core_projects WHERE id = ?').get(project.id) as { name: string } | undefined;
      if (current && current.name !== project.name) {
        throw new Error(`Legacy Project ${project.id} conflicts with existing Core Project data`);
      }
      if (!current) {
        db.prepare(`INSERT INTO core_projects(id, name, status, version, created_at, updated_at)
          VALUES (?, ?, 'active', 1, ?, ?)`).run(project.id, project.name, now, now);
      }
      const settings = db.prepare(`SELECT repository, display_order AS displayOrder, status_labels_json AS statusLabels,
        priority_labels_json AS priorityLabels FROM core_project_registry_settings WHERE project_id = ?`).get(project.id) as
        { repository: string; displayOrder: number; statusLabels: string; priorityLabels: string } | undefined;
      const statusLabels = JSON.stringify(project.statusLabels);
      const priorityLabels = JSON.stringify(project.priorityLabels);
      if (settings && (settings.repository !== project.repository || settings.statusLabels !== statusLabels ||
          settings.priorityLabels !== priorityLabels)) {
        throw new Error(`Legacy Project ${project.id} conflicts with existing Core Project settings`);
      }
      if (!settings) {
        db.prepare(`INSERT INTO core_project_registry_settings(project_id, repository, display_order, status_labels_json,
          priority_labels_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)`).run(project.id, project.repository,
            displayOrder, statusLabels, priorityLabels, now);
      }
      let repository = db.prepare(`SELECT id FROM core_repositories
        WHERE lower(provider) = 'github' AND lower(canonical_url) = lower(?)`).get(project.repository) as { id: string } | undefined;
      if (!repository) {
        const id = randomUUID();
        db.prepare(`INSERT INTO core_repositories(id, provider, canonical_url, platform_repo_id, created_at)
          VALUES (?, 'github', ?, NULL, ?)`).run(id, project.repository, now);
        repository = { id };
      }
      const link = db.prepare(`SELECT 1 FROM core_project_repositories
        WHERE project_id = ? AND repository_id = ? AND purpose = 'source'`).get(project.id, repository.id);
      if (!link) {
        db.prepare(`INSERT INTO core_project_repositories(id, project_id, repository_id, purpose, default_branch, created_at)
          VALUES (?, ?, ?, 'source', NULL, ?)`).run(randomUUID(), project.id, repository.id, now);
      }
    }
    db.prepare(`INSERT INTO core_legacy_project_imports(source_key, source_sha256, imported_project_count, imported_at)
      VALUES (?, ?, ?, ?)`).run(sourceKey, sourceSha256, projects.length, now);
  });
}

export class CoreProjectRegistry implements ProjectRegistry {
  constructor(private readonly database: CoreDatabase) {}

  async list(): Promise<Project[]> {
    const rows = this.database.read(db => db.prepare(`SELECT p.id, p.name, s.repository,
      s.status_labels_json AS statusLabels, s.priority_labels_json AS priorityLabels
      FROM core_projects p JOIN core_project_registry_settings s ON s.project_id = p.id
      ORDER BY s.display_order`).all()) as ProjectRow[];
    return rows.map(row => validate({ ...row, statusLabels: JSON.parse(row.statusLabels),
      priorityLabels: JSON.parse(row.priorityLabels) }, row.id));
  }

  async save(input: unknown, id?: string): Promise<Project> { return this.saveSync(input, id); }

  /** Synchronous entry for callers composing authorization and mutation in one SQLite transaction. */
  saveSync(input: unknown, id?: string): Project {
    const project = validate(input, id ?? randomUUID());
    const now = new Date().toISOString();
    return this.database.transaction(db => {
      const duplicate = db.prepare(`SELECT project_id FROM core_project_registry_settings
        WHERE lower(repository) = lower(?) AND project_id <> ?`).get(project.repository, project.id) as
        { project_id: string } | undefined;
      if (duplicate) throw new InputError('仓库已注册');

      const current = db.prepare('SELECT id FROM core_projects WHERE id = ?').get(project.id);
      if (id && !current) throw new InputError('项目不存在');
      if (!id && current) throw new InputError('项目已存在');
      if (current) {
        db.prepare(`UPDATE core_projects SET name = ?, version = version + 1, updated_at = ? WHERE id = ?`)
          .run(project.name, now, project.id);
      } else {
        db.prepare(`INSERT INTO core_projects(id, name, status, version, created_at, updated_at)
          VALUES (?, ?, 'active', 1, ?, ?)`).run(project.id, project.name, now, now);
      }
      const settings = db.prepare('SELECT display_order AS displayOrder FROM core_project_registry_settings WHERE project_id = ?')
        .get(project.id) as { displayOrder: number } | undefined;
      const displayOrder = settings?.displayOrder ?? (db.prepare('SELECT COALESCE(max(display_order), -1) + 1 AS next FROM core_project_registry_settings')
        .get() as { next: number }).next;
      db.prepare(`INSERT INTO core_project_registry_settings(project_id, repository, display_order, status_labels_json,
        priority_labels_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(project_id) DO UPDATE SET repository = excluded.repository,
          status_labels_json = excluded.status_labels_json, priority_labels_json = excluded.priority_labels_json,
          updated_at = excluded.updated_at`).run(project.id, project.repository, displayOrder,
            JSON.stringify(project.statusLabels), JSON.stringify(project.priorityLabels), now);
      ensureSourceRepository(db, project.id, project.repository, now);
      return project;
    });
  }
}
