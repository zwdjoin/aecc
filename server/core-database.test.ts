import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { chmod, copyFile, link, lstat, mkdtemp, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { CoreDatabase, ProjectRepository, RepositoryRepository } from './core-database.js';
import { PlanningRepository } from './planning-repository.js';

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
    assert.deepEqual(db.appliedMigrations.map(migration => [migration.version, migration.name]), [[1, '0001_core.sql'], [2, '0002_goal_requirement_persistence.sql'], [3, '0003_planning_application_support.sql'], [4, '0004_goal_dependencies.sql'], [5, '0005_domain_events.sql'], [6, '0006_evidence_registry.sql'], [7, '0007_acceptance_engine.sql'], [8, '0008_task_management.sql'], [9, '0009_human_interventions.sql'], [10, '0010_run_management.sql'], [11, '0011_task_dependencies.sql'], [12, '0012_workspace_lifecycle.sql'], [13, '0013_run_attempts.sql'], [14, '0014_local_identity_credentials.sql'], [15, '0015_authorization_grants.sql'], [16, '0016_local_runtime_identity.sql'], [17, '0017_agent_bindings.sql'], [18, '0018_project_memberships.sql'], [19, '0019_core_project_registry.sql'], [20, '0020_installation_bootstrap.sql'], [21, '0021_workspace_execution_binding.sql'], [22, '0022_evidence_attestations.sql'], [23, '0023_acceptance_applicability.sql']]);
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
    assert.equal(reopened.appliedMigrations.length, 23);
    assert.equal(new ProjectRepository(reopened).get(project.id)?.name, 'AECC Cloud');
    reopened.close();
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Core SQLite concurrent first-open serializes schema migration across processes', async () => {
  const f = await fixture();
  try {
    const gatePath = join(f.directory, 'release-open-gate');
    let readyCount = 0;
    let readyResolve!: () => void;
    const allReady = new Promise<void>(resolve => { readyResolve = resolve; });
    const probe = `import { existsSync } from 'node:fs';\nimport { CoreDatabase } from './server/core-database.ts';\nprocess.stdout.write('ready\\n');\nwhile (!existsSync(${JSON.stringify(gatePath)})) await new Promise(resolve => setTimeout(resolve, 2));\nconst db = new CoreDatabase(${JSON.stringify(f.path)});\nconsole.log('opened:' + db.appliedMigrations.length);\ndb.close();`;
    const children = Array.from({ length: 6 }, () => {
      const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', probe], { cwd: process.cwd() });
      let stdout = '';
      let stderr = '';
      let readySeen = false;
      const done = new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', code => resolve({ code, stdout, stderr }));
      });
      child.stdout.setEncoding('utf8').on('data', chunk => {
        stdout += chunk;
        if (!readySeen && stdout.includes('ready\n')) {
          readySeen = true;
          readyCount++;
          if (readyCount === 6) readyResolve();
        }
      });
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
      return { child, done };
    });
    let startupTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([allReady, new Promise<never>((_, reject) => {
        startupTimeout = setTimeout(() => reject(new Error('child processes did not reach the synchronized cold-start gate')), 15000);
      })]);
      assert.equal(readyCount, 6, 'all child processes must reach the synchronized cold-start gate');
      await writeFile(gatePath, 'release');
      const results = await Promise.all(children.map(item => item.done));
      assert.deepEqual(results.map(result => result.code), [0, 0, 0, 0, 0, 0], results.map(result => result.stderr).join('\n'));
      assert.ok(results.every(result => result.stdout.includes('opened:23')));
    } catch (error) {
      await writeFile(gatePath, 'release').catch(() => undefined);
      for (const { child } of children) if (child.exitCode === null) child.kill('SIGTERM');
      await Promise.allSettled(children.map(item => item.done));
      throw error;
    } finally {
      if (startupTimeout) clearTimeout(startupTimeout);
    }
    const db = f.open();
    assert.equal(db.appliedMigrations.length, 23);
    assert.deepEqual(db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    db.close();
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Acceptance migration upgrades populated Core v6 data without rewriting existing Domain Events', async () => {
  const f = await fixture();
  const migrationDirectory = join(f.directory, 'v5-upgrade-migrations');
  const installed = join(process.cwd(), 'server', 'migrations');
  try {
    await mkdir(migrationDirectory);
    for (const name of ['0001_core.sql', '0002_goal_requirement_persistence.sql', '0003_planning_application_support.sql',
      '0004_goal_dependencies.sql', '0005_domain_events.sql']) await copyFile(join(installed, name), join(migrationDirectory, name));
    const v5 = new CoreDatabase(f.path, migrationDirectory);
    const project = new ProjectRepository(v5).create('Existing v5 project', 'v5-evidence-upgrade');
    v5.transaction(db => db.prepare(`INSERT INTO integration_domain_events
      (event_id, project_id, aggregate_type, aggregate_id, aggregate_version, event_type, actor_json, correlation_id,
       causation_id, source, schema_version, occurred_at, recorded_at, payload_json)
      VALUES ('existing-event', ?, 'Fixture', 'fixture-1', 1, 'FixtureCreated',
       '{"schema_version":1,"type":"principal","id":"historical"}', 'historical-correlation', NULL, 'aecc', 1,
       '2026-12-27T10:00:00.000Z', '2026-12-27T10:00:00.000Z', '{"schema_version":1}')`).run(project.id));
    v5.close();
    await copyFile(join(installed, '0006_evidence_registry.sql'), join(migrationDirectory, '0006_evidence_registry.sql'));
    const v6 = new CoreDatabase(f.path, migrationDirectory);
    assert.equal(v6.appliedMigrations.at(-1)?.name, '0006_evidence_registry.sql');
    v6.close();
    await copyFile(join(installed, '0007_acceptance_engine.sql'), join(migrationDirectory, '0007_acceptance_engine.sql'));
    const upgraded = new CoreDatabase(f.path, migrationDirectory);
    try {
      assert.equal(new ProjectRepository(upgraded).get(project.id)?.name, 'Existing v5 project');
      assert.equal(upgraded.read(db => (db.prepare('SELECT count(*) AS count FROM integration_domain_events WHERE event_id = ?').get('existing-event') as { count: number }).count), 1);
      assert.equal(upgraded.appliedMigrations.at(-1)?.name, '0007_acceptance_engine.sql');
      assert.deepEqual(upgraded.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally { upgraded.close(); }
  } finally { await rm(f.directory, { recursive: true, force: true }); }
});

test('Human Intervention migration upgrades populated v8 data and rolls back atomically on invalid SQL', async () => {
  const f = await fixture();
  const migrationDirectory = join(f.directory, 'v8-upgrade-migrations');
  const installed = join(process.cwd(), 'server', 'migrations');
  try {
    await mkdir(migrationDirectory);
    for (const name of ['0001_core.sql', '0002_goal_requirement_persistence.sql', '0003_planning_application_support.sql',
      '0004_goal_dependencies.sql', '0005_domain_events.sql', '0006_evidence_registry.sql', '0007_acceptance_engine.sql',
      '0008_task_management.sql']) await copyFile(join(installed, name), join(migrationDirectory, name));
    const v8 = new CoreDatabase(f.path, migrationDirectory);
    const project = new ProjectRepository(v8).create('Existing v8 project', 'v8-intervention-upgrade');
    v8.transaction(db => {
      db.prepare(`INSERT INTO execution_task_versions
        (id, project_id, task_id, version_no, title, description, work_type, priority, scope_json,
         definition_of_done_json, acceptance_criteria_json, content_hash, created_at)
        VALUES ('version-1', ?, 'task-1', 1, 'Existing task', '', 'engineering', 'normal',
         '{"schema_version":1}', '{"schema_version":1}', '{"schema_version":1}', ?, '2026-12-28T10:00:00.000Z')`).run(project.id, '0'.repeat(64));
      db.prepare(`INSERT INTO execution_tasks
        (id, project_id, work_status, current_version_id, aggregate_version, created_at, updated_at)
        VALUES ('task-1', ?, 'proposed', 'version-1', 1, '2026-12-28T10:00:00.000Z', '2026-12-28T10:00:00.000Z')`).run(project.id);
    });
    v8.close();
    const migration = await readFile(join(installed, '0009_human_interventions.sql'), 'utf8');
    await writeFile(join(migrationDirectory, '0009_human_interventions.sql'), `${migration}\nTHIS IS NOT VALID SQL;\n`);
    assert.throws(() => new CoreDatabase(f.path, migrationDirectory), /syntax|near/i);
    const raw = new Database(f.path);
    try {
      assert.equal((raw.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name='human_interventions'").get() as { count: number }).count, 0);
      assert.equal((raw.prepare('SELECT max(version) AS version FROM meta_schema_migrations').get() as { version: number }).version, 8);
    } finally { raw.close(); }
    await writeFile(join(migrationDirectory, '0009_human_interventions.sql'), migration);
    const upgraded = new CoreDatabase(f.path, migrationDirectory);
    try {
      assert.equal(upgraded.appliedMigrations.at(-1)?.name, '0009_human_interventions.sql');
      assert.equal(upgraded.read(db => (db.prepare('SELECT title FROM execution_task_versions WHERE id=\'version-1\'').get() as { title: string }).title), 'Existing task');
      assert.deepEqual(upgraded.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally { upgraded.close(); }
  } finally { await rm(f.directory, { recursive: true, force: true }); }
});

test('Run Management migration upgrades populated v9 Task data and rolls back atomically on invalid SQL', async () => {
  const f = await fixture();
  const migrationDirectory = join(f.directory, 'v9-run-upgrade-migrations');
  const installed = join(process.cwd(), 'server', 'migrations');
  try {
    await mkdir(migrationDirectory);
    for (const name of ['0001_core.sql', '0002_goal_requirement_persistence.sql', '0003_planning_application_support.sql',
      '0004_goal_dependencies.sql', '0005_domain_events.sql', '0006_evidence_registry.sql', '0007_acceptance_engine.sql',
      '0008_task_management.sql', '0009_human_interventions.sql']) await copyFile(join(installed, name), join(migrationDirectory, name));
    const v9 = new CoreDatabase(f.path, migrationDirectory);
    const project = new ProjectRepository(v9).create('Existing v9 project', 'v9-run-upgrade');
    const task = new PlanningRepository(v9).createTask(project.id, {
      title: 'Persisted before Run migration', description: 'Keep this Task across v10.', workType: 'engineering', priority: 'normal',
      scope: { schema_version: 1 }, definitionOfDone: { schema_version: 1 }, acceptanceCriteria: { schema_version: 1 }
    });
    v9.close();
    const migration = await readFile(join(installed, '0010_run_management.sql'), 'utf8');
    await writeFile(join(migrationDirectory, '0010_run_management.sql'), `${migration}\nTHIS IS NOT VALID SQL;\n`);
    assert.throws(() => new CoreDatabase(f.path, migrationDirectory), /syntax|near/i);
    const raw = new Database(f.path);
    try {
      assert.equal((raw.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name='execution_plans'").get() as { count: number }).count, 0);
      assert.equal((raw.prepare('SELECT max(version) AS version FROM meta_schema_migrations').get() as { version: number }).version, 9);
    } finally { raw.close(); }
    await writeFile(join(migrationDirectory, '0010_run_management.sql'), migration);
    const upgraded = new CoreDatabase(f.path, migrationDirectory);
    try {
      assert.equal(upgraded.appliedMigrations.at(-1)?.name, '0010_run_management.sql');
      assert.equal(new PlanningRepository(upgraded).getTask(project.id, task.id)?.title, 'Persisted before Run migration');
      assert.deepEqual(upgraded.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally { upgraded.close(); }
  } finally { await rm(f.directory, { recursive: true, force: true }); }
});

test('Task Dependency migration upgrades v10 data and rolls back on invalid SQL', async () => {
  const f = await fixture();
  const migrationDirectory = join(f.directory, 'v10-task-dependencies');
  const installed = join(process.cwd(), 'server', 'migrations');
  try {
    await mkdir(migrationDirectory);
    for (const name of ['0001_core.sql', '0002_goal_requirement_persistence.sql', '0003_planning_application_support.sql',
      '0004_goal_dependencies.sql', '0005_domain_events.sql', '0006_evidence_registry.sql', '0007_acceptance_engine.sql',
      '0008_task_management.sql', '0009_human_interventions.sql', '0010_run_management.sql']) {
      await copyFile(join(installed, name), join(migrationDirectory, name));
    }
    const v10 = new CoreDatabase(f.path, migrationDirectory);
    const project = new ProjectRepository(v10).create('Before dependency migration', 'v10-dependency-upgrade');
    v10.close();
    const migration = await readFile(join(installed, '0011_task_dependencies.sql'), 'utf8');
    await writeFile(join(migrationDirectory, '0011_task_dependencies.sql'), `${migration}\nTHIS IS NOT VALID SQL;\n`);
    assert.throws(() => new CoreDatabase(f.path, migrationDirectory), /syntax|near/i);
    const raw = new Database(f.path);
    try {
      assert.equal((raw.prepare('SELECT max(version) AS version FROM meta_schema_migrations').get() as { version: number }).version, 10);
      assert.equal((raw.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='execution_task_dependencies'").get() as { n: number }).n, 0);
    } finally { raw.close(); }
    await writeFile(join(migrationDirectory, '0011_task_dependencies.sql'), migration);
    const upgraded = new CoreDatabase(f.path, migrationDirectory);
    try {
      assert.equal(upgraded.appliedMigrations.at(-1)?.name, '0011_task_dependencies.sql');
      assert.equal(new ProjectRepository(upgraded).get(project.id)?.name, 'Before dependency migration');
      assert.deepEqual(upgraded.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally { upgraded.close(); }
  } finally { await rm(f.directory, { recursive: true, force: true }); }
});

test('Workspace lifecycle migration upgrades populated v11 data and rolls back atomically on invalid SQL', async () => {
  const f = await fixture();
  const migrationDirectory = join(f.directory, 'v11-workspace-upgrade');
  const installed = join(process.cwd(), 'server', 'migrations');
  try {
    await mkdir(migrationDirectory);
    for (const name of ['0001_core.sql', '0002_goal_requirement_persistence.sql', '0003_planning_application_support.sql',
      '0004_goal_dependencies.sql', '0005_domain_events.sql', '0006_evidence_registry.sql', '0007_acceptance_engine.sql',
      '0008_task_management.sql', '0009_human_interventions.sql', '0010_run_management.sql', '0011_task_dependencies.sql']) {
      await copyFile(join(installed, name), join(migrationDirectory, name));
    }
    const v11 = new CoreDatabase(f.path, migrationDirectory);
    const project = new ProjectRepository(v11).create('Existing v11 project', 'v11-workspace-upgrade');
    v11.close();
    const migration = await readFile(join(installed, '0012_workspace_lifecycle.sql'), 'utf8');
    await writeFile(join(migrationDirectory, '0012_workspace_lifecycle.sql'), `${migration}\nTHIS IS NOT VALID SQL;\n`);
    assert.throws(() => new CoreDatabase(f.path, migrationDirectory), /syntax|near/i);
    const raw = new Database(f.path);
    try {
      assert.equal((raw.prepare('SELECT max(version) AS version FROM meta_schema_migrations').get() as { version: number }).version, 11);
      assert.equal((raw.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='runtime_workspaces'").get() as { n: number }).n, 0);
    } finally { raw.close(); }
    await writeFile(join(migrationDirectory, '0012_workspace_lifecycle.sql'), migration);
    const upgraded = new CoreDatabase(f.path, migrationDirectory);
    try {
      assert.equal(upgraded.appliedMigrations.at(-1)?.name, '0012_workspace_lifecycle.sql');
      assert.equal(new ProjectRepository(upgraded).get(project.id)?.name, 'Existing v11 project');
      assert.deepEqual(upgraded.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally { upgraded.close(); }
  } finally { await rm(f.directory, { recursive: true, force: true }); }
});

test('Run Attempt migration upgrades populated v12 data and rolls back atomically on invalid SQL', async () => {
  const f = await fixture();
  const migrationDirectory = join(f.directory, 'v12-run-attempt-upgrade');
  const installed = join(process.cwd(), 'server', 'migrations');
  try {
    await mkdir(migrationDirectory);
    for (const name of ['0001_core.sql', '0002_goal_requirement_persistence.sql', '0003_planning_application_support.sql',
      '0004_goal_dependencies.sql', '0005_domain_events.sql', '0006_evidence_registry.sql', '0007_acceptance_engine.sql',
      '0008_task_management.sql', '0009_human_interventions.sql', '0010_run_management.sql', '0011_task_dependencies.sql',
      '0012_workspace_lifecycle.sql']) {
      await copyFile(join(installed, name), join(migrationDirectory, name));
    }
    const v12 = new CoreDatabase(f.path, migrationDirectory);
    const project = new ProjectRepository(v12).create('Existing v12 project', 'v12-run-attempt-upgrade');
    v12.close();
    const migration = await readFile(join(installed, '0013_run_attempts.sql'), 'utf8');
    await writeFile(join(migrationDirectory, '0013_run_attempts.sql'), `${migration}\nTHIS IS NOT VALID SQL;\n`);
    assert.throws(() => new CoreDatabase(f.path, migrationDirectory), /syntax|near/i);
    const raw = new Database(f.path);
    try {
      assert.equal((raw.prepare('SELECT max(version) AS version FROM meta_schema_migrations').get() as { version: number }).version, 12);
      assert.equal((raw.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='execution_run_attempts'").get() as { n: number }).n, 0);
    } finally { raw.close(); }
    await writeFile(join(migrationDirectory, '0013_run_attempts.sql'), migration);
    const upgraded = new CoreDatabase(f.path, migrationDirectory);
    try {
      assert.equal(upgraded.appliedMigrations.at(-1)?.name, '0013_run_attempts.sql');
      assert.equal(new ProjectRepository(upgraded).get(project.id)?.name, 'Existing v12 project');
      assert.deepEqual(upgraded.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally { upgraded.close(); }
  } finally { await rm(f.directory, { recursive: true, force: true }); }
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

test('Core SQLite rolls back a partially executed migration as one unit', async () => {
  const f = await fixture();
  const migrationDirectory = join(f.directory, 'migration-rollback');
  const installed = join(process.cwd(), 'server', 'migrations');
  try {
    await mkdir(migrationDirectory);
    for (const name of ['0001_core.sql', '0002_goal_requirement_persistence.sql', '0003_planning_application_support.sql',
      '0004_goal_dependencies.sql', '0005_domain_events.sql', '0006_evidence_registry.sql', '0007_acceptance_engine.sql']) {
      await copyFile(join(installed, name), join(migrationDirectory, name));
    }
    const v7 = new CoreDatabase(f.path, migrationDirectory);
    v7.close();
    const taskMigration = await readFile(join(installed, '0008_task_management.sql'), 'utf8');
    await writeFile(join(migrationDirectory, '0008_task_management.sql'), `${taskMigration}\nTHIS IS NOT VALID SQL;\n`);
    assert.throws(() => new CoreDatabase(f.path, migrationDirectory), /syntax|near/i);
    const raw = new Database(f.path);
    try {
      assert.equal((raw.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'execution_tasks'").get() as { n: number }).n, 0);
      assert.equal((raw.prepare('SELECT max(version) AS version FROM meta_schema_migrations').get() as { version: number }).version, 7);
    } finally { raw.close(); }
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Core SQLite upgrades a populated database through an ordered immutable migration', async () => {
  const f = await fixture();
  const migrationDirectory = join(f.directory, 'upgrade-migrations');
  await mkdir(migrationDirectory);
  const first = join(migrationDirectory, '0001_initial.sql');
  const second = join(migrationDirectory, '0002_project_description.sql');
  try {
    await writeFile(first, 'CREATE TABLE migration_probe(id TEXT PRIMARY KEY, name TEXT NOT NULL);\n');
    const v1 = new CoreDatabase(f.path, migrationDirectory);
    v1.read(db => db.prepare('INSERT INTO migration_probe(id, name) VALUES (?, ?)').run('row-1', 'retained'));
    v1.close();

    await writeFile(second, 'ALTER TABLE migration_probe ADD COLUMN description TEXT;\n');
    const v2 = new CoreDatabase(f.path, migrationDirectory);
    assert.deepEqual(v2.appliedMigrations.map(migration => migration.version), [1, 2]);
    assert.deepEqual(v2.read(db => db.prepare('SELECT id, name, description FROM migration_probe WHERE id = ?').get('row-1')), {
      id: 'row-1', name: 'retained', description: null
    });
    v2.close();
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Core SQLite online backup restores committed state and passes integrity checks', async () => {
  const f = await fixture();
  const backupPath = join(f.directory, 'backup.sqlite');
  const restoredPath = join(f.directory, 'restored.sqlite');
  try {
    const db = f.open();
    const project = new ProjectRepository(db).create('Backup source', 'backup-source');
    await db.backup(backupPath);
    assert.equal((await stat(backupPath)).mode & 0o777, 0o600);
    await assert.rejects(db.backup(backupPath), /already exists/);
    db.close();

    const backup = new Database(backupPath, { readonly: true });
    try {
      const restored = backup.prepare('SELECT id, name, status, version FROM core_projects WHERE id = ?').get(project.id) as object;
      assert.deepEqual({ ...restored }, { id: project.id, name: 'Backup source', status: 'active', version: 1 });
      assert.equal(backup.pragma('integrity_check', { simple: true }) as string, 'ok');
      assert.equal((backup.pragma('foreign_key_check') as unknown[]).length, 0);
      await backup.backup(restoredPath);
    } finally {
      backup.close();
    }
    const restored = new Database(restoredPath, { readonly: true });
    try {
      assert.deepEqual({ ...(restored.prepare('SELECT id, name FROM core_projects WHERE id = ?').get(project.id) as object) },
        { id: project.id, name: 'Backup source' });
      assert.equal(restored.pragma('integrity_check', { simple: true }) as string, 'ok');
    } finally {
      restored.close();
    }
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Core SQLite backup refuses an existing symlink destination without modifying it', async () => {
  const f = await fixture();
  const target = join(f.directory, 'outside-canary.txt');
  const destination = join(f.directory, 'backup-link.sqlite');
  try {
    const db = f.open();
    new ProjectRepository(db).create('Symlink backup source', 'symlink-backup');
    await writeFile(target, 'keep this target unchanged');
    await symlink(target, destination);
    await assert.rejects(db.backup(destination), /already exists/);
    assert.equal(await readFile(target, 'utf8'), 'keep this target unchanged');
    assert.equal((await lstat(destination)).isSymbolicLink(), true);
    assert.ok(!(await readdir(f.directory)).some(name => name.startsWith('.aecc-sqlite-backup-')));
    db.close();
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Core SQLite backup rejects source aliases and sidecars, then preserves committed WAL data', async () => {
  const f = await fixture();
  const aliasDirectory = join(f.directory, 'alias');
  const hardlinkPath = join(f.directory, 'hardlink.sqlite');
  try {
    await mkdir(aliasDirectory);
    await symlink(f.directory, join(f.directory, 'directory-link'));
    const db = f.open();
    const projects = new ProjectRepository(db);
    projects.create('before rejected backup', 'backup-before');
    await link(f.path, hardlinkPath);
    await assert.rejects(db.backup(f.path), /conflicts/);
    await assert.rejects(db.backup(join(f.directory, '.', 'aecc.sqlite')), /conflicts/);
    await assert.rejects(db.backup(join(f.directory, 'directory-link', 'aecc.sqlite')), /conflicts/);
    await assert.rejects(db.backup(hardlinkPath), /identifies the open source/);
    await assert.rejects(db.backup(`${f.path}-wal`), /conflicts/);
    await assert.rejects(db.backup(`${f.path}-shm`), /conflicts/);
    projects.create('after rejected backup', 'backup-after');
    db.read(database => database.pragma('wal_checkpoint(TRUNCATE)'));
    db.close();
    const reopened = f.open();
    assert.deepEqual(reopened.read(database => database.prepare('SELECT id FROM core_projects WHERE id LIKE \'backup-%\' ORDER BY id').all()),
      [{ id: 'backup-after' }, { id: 'backup-before' }]);
    reopened.close();
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Core SQLite backup never overwrites another active database or a valid backup', async () => {
  const f = await fixture();
  const targetPath = join(f.directory, 'active-target.sqlite');
  const safeBackupPath = join(f.directory, 'valid-backup.sqlite');
  try {
    const source = f.open();
    const sourceProjects = new ProjectRepository(source);
    sourceProjects.create('source row', 'source-row');
    const target = new CoreDatabase(targetPath);
    new ProjectRepository(target).create('target row', 'target-row');
    await assert.rejects(source.backup(targetPath), /already exists/);
    sourceProjects.create('source remains writable', 'source-after-reject');
    assert.equal(new ProjectRepository(target).get('target-row')?.name, 'target row');
    await source.backup(safeBackupPath);
    const before = await readFile(safeBackupPath);
    await assert.rejects(source.backup(safeBackupPath), /already exists/);
    assert.deepEqual(await readFile(safeBackupPath), before);
    source.read(database => database.pragma('wal_checkpoint(TRUNCATE)'));
    source.close();
    target.close();
    const reopened = f.open();
    assert.equal(new ProjectRepository(reopened).get('source-after-reject')?.name, 'source remains writable');
    assert.equal(new ProjectRepository(reopened).get('source-row')?.name, 'source row');
    reopened.close();
    const restored = new CoreDatabase(safeBackupPath);
    assert.equal(new ProjectRepository(restored).get('source-row')?.name, 'source row');
    restored.close();
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});
