import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { copyFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { PlanningRepository, type GoalVersionInput, type JsonObject, type RequirementSnapshotInput } from './planning-repository.js';

const json = (value: Record<string, unknown> = {}): JsonObject => ({ schema_version: 1, ...value });
const goalVersion = (title: string, scheduled = false): GoalVersionInput => ({
  title,
  description: `${title} description`,
  acceptance: json({ criteria: [{ id: 'AC-1', text: 'Evidence confirms the result' }] }),
  assumptions: json({ items: [] }),
  entryCriteria: json({ items: [] }),
  exitCriteria: json({ items: [] }),
  plannedWindow: json({ scheduled })
});
const requirementSnapshot = (sourceVersion: string, text: string): RequirementSnapshotInput => ({
  sourceVersion,
  lifecycle: 'baselined',
  verification: 'unverified',
  acceptance: json({ criteria: [{ id: 'REQ-AC-1', text }] }),
  snapshot: json({ title: 'Requirement title', source: 'system-of-record' }),
  observedAt: `2026-12-${sourceVersion === 'r1' ? '01' : '02'}T00:00:00.000Z`
});

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
}

function goalVersionHash(version: GoalVersionInput): string {
  return createHash('sha256').update(canonical({
    title: version.title.trim(), description: version.description, acceptance: version.acceptance,
    assumptions: version.assumptions, entryCriteria: version.entryCriteria,
    exitCriteria: version.exitCriteria, plannedWindow: version.plannedWindow
  })).digest('hex');
}

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-planning-'));
  const path = join(directory, 'aecc.sqlite');
  const db = new CoreDatabase(path);
  const projects = new ProjectRepository(db);
  const project = projects.create('Planning test', 'project-planning');
  return { directory, path, db, project, planning: new PlanningRepository(db) };
}

test('0001 to 0002 upgrades populated Core data without rewriting it', async () => {
  const f = await fixture();
  const migrationDirectory = join(f.directory, 'upgrade-migrations');
  const installedMigrationDirectory = join(process.cwd(), 'server', 'migrations');
  const upgradePath = join(f.directory, 'upgrade.sqlite');
  const first = join(migrationDirectory, '0001_core.sql');
  const second = join(migrationDirectory, '0002_goal_requirement_persistence.sql');
  try {
    f.db.close();
    await mkdir(migrationDirectory);
    await copyFile(join(installedMigrationDirectory, '0001_core.sql'), first);
    const v1 = new CoreDatabase(upgradePath, migrationDirectory);
    const project = new ProjectRepository(v1).create('Historical project', 'historical-project');
    const repo = v1.read(db => db.prepare(`INSERT INTO core_repositories(id, provider, canonical_url, created_at)
      VALUES ('historical-repo', 'github', 'https://github.com/example/history', '2026-01-01T00:00:00.000Z')`).run());
    assert.equal(repo.changes, 1);
    v1.close();

    await copyFile(join(installedMigrationDirectory, '0002_goal_requirement_persistence.sql'), second);
    const v2 = new CoreDatabase(upgradePath, migrationDirectory);
    assert.deepEqual(v2.appliedMigrations.map(migration => migration.version), [1, 2]);
    assert.equal(new ProjectRepository(v2).get(project.id)?.name, 'Historical project');
    assert.deepEqual(v2.read(db => db.prepare('SELECT id, provider FROM core_repositories WHERE id = ?').get('historical-repo')),
      { id: 'historical-repo', provider: 'github' });
    assert.deepEqual(v2.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    v2.close();
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('0002 to 0003 preserves Goal and Requirement data while initializing order and metadata versions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-planning-v3-'));
  const migrationDirectory = join(directory, 'migrations');
  const installed = join(process.cwd(), 'server', 'migrations');
  const databasePath = join(directory, 'upgrade.sqlite');
  try {
    await mkdir(migrationDirectory);
    await copyFile(join(installed, '0001_core.sql'), join(migrationDirectory, '0001_core.sql'));
    const v1 = new CoreDatabase(databasePath, migrationDirectory);
    const project = new ProjectRepository(v1).create('Migration fixture', 'project-migration');
    v1.close();
    await copyFile(join(installed, '0002_goal_requirement_persistence.sql'), join(migrationDirectory, '0002_goal_requirement_persistence.sql'));
    const v2 = new CoreDatabase(databasePath, migrationDirectory);
    v2.transaction(db => {
      const insertGoal = db.prepare(`INSERT INTO planning_goals
        (id, project_id, parent_goal_id, goal_kind, maturity, execution_status, current_version_id,
         aggregate_version, created_at, updated_at) VALUES (?, ?, ?, 'stage', 'defined', 'active', ?, 1, ?, ?)`);
      const insertVersion = db.prepare(`INSERT INTO planning_goal_versions
        (id, goal_id, version_no, title, description, acceptance_json, assumptions_json, entry_criteria_json,
         exit_criteria_json, planned_window_json, content_hash, created_at)
        VALUES (?, ?, 1, ?, 'description', '{"schema_version":1,"criteria":[]}', '{"schema_version":1}',
          '{"schema_version":1}', '{"schema_version":1}', '{"schema_version":1,"scheduled":false}', ?, ?)`);
      const hash = 'a'.repeat(64);
      const rows = [
        { id: 'root-b', versionId: 'version-root-b', parent: null, title: 'Root B', at: '2026-12-02T00:00:00.000Z' },
        { id: 'root-a', versionId: 'version-root-a', parent: null, title: 'Root A', at: '2026-12-01T00:00:00.000Z' },
        { id: 'child-a', versionId: 'version-child-a', parent: 'root-a', title: 'Child A', at: '2026-12-03T00:00:00.000Z' }
      ];
      for (const row of rows) {
        insertGoal.run(row.id, project.id, row.parent, row.versionId, row.at, row.at);
        insertVersion.run(row.versionId, row.id, row.title, hash, row.at);
      }
      db.prepare(`INSERT INTO planning_requirement_references (id, project_id, source_system, external_id, created_at)
        VALUES ('requirement-a', ?, 'github', 'REQ-1', '2026-12-01T00:00:00.000Z')`).run(project.id);
    });
    assert.deepEqual(v2.appliedMigrations.map(item => item.version), [1, 2]);
    v2.close();

    await copyFile(join(installed, '0003_planning_application_support.sql'), join(migrationDirectory, '0003_planning_application_support.sql'));
    const v3 = new CoreDatabase(databasePath, migrationDirectory);
    assert.deepEqual(v3.appliedMigrations.map(item => item.version), [1, 2, 3]);
    assert.deepEqual(v3.read(db => db.prepare(`SELECT id, sibling_order FROM planning_goals
      WHERE project_id = ? ORDER BY parent_goal_id, sibling_order, id`).all(project.id)), [
      { id: 'root-a', sibling_order: 0 }, { id: 'root-b', sibling_order: 1 }, { id: 'child-a', sibling_order: 0 }
    ]);
    assert.deepEqual(v3.read(db => db.prepare(`SELECT aggregate_version, metadata_json FROM planning_requirement_references
      WHERE id = 'requirement-a'`).get()), { aggregate_version: 1, metadata_json: '{"schema_version":1}' });
    v3.close();

    await copyFile(join(installed, '0004_goal_dependencies.sql'), join(migrationDirectory, '0004_goal_dependencies.sql'));
    const v4 = new CoreDatabase(databasePath, migrationDirectory);
    assert.deepEqual(v4.appliedMigrations.map(item => item.version), [1, 2, 3, 4]);
    assert.equal(v4.read(db => (db.prepare('SELECT count(*) AS count FROM planning_goal_dependency_graphs WHERE project_id = ?').get(project.id) as { count: number }).count), 1);
    assert.deepEqual(v4.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    v4.close();

    await copyFile(join(installed, '0005_domain_events.sql'), join(migrationDirectory, '0005_domain_events.sql'));
    const v5 = new CoreDatabase(databasePath, migrationDirectory);
    assert.deepEqual(v5.appliedMigrations.map(item => item.version), [1, 2, 3, 4, 5]);
    assert.equal(v5.read(db => (db.prepare('SELECT count(*) AS count FROM integration_domain_events').get() as { count: number }).count), 0);
    assert.deepEqual(v5.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    v5.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('Vision and Goal versions are created atomically and remain immutable', async () => {
  const f = await fixture();
  try {
    const vision = f.planning.createVision(f.project.id, json({ statement: 'Make project coordination dependable' }), 'approved_main');
    assert.equal(vision.versionNo, 1);
    assert.equal(vision.status, 'approved_main');
    assert.equal(f.planning.reviseVision(vision.id, 1, json({ statement: 'Coordinate projects safely' })), true);
    assert.equal(f.planning.reviseVision(vision.id, 1, json({ statement: 'stale' })), false);
    const revisedVision = f.planning.getVision(vision.id)!;
    assert.equal(revisedVision.versionNo, 2);
    assert.notEqual(revisedVision.contentHash, vision.contentHash);
    assert.deepEqual(f.planning.listVisionVersions(vision.id).map(item => item.content.statement), [
      'Make project coordination dependable', 'Coordinate projects safely'
    ]);

    const goal = f.planning.createGoal({ projectId: f.project.id, visionId: vision.id, kind: 'stage', version: goalVersion('MVP-1', false) });
    assert.equal(goal.versionNo, 1);
    assert.equal(f.planning.reviseGoal(goal.id, 1, goalVersion('MVP-1 foundation', true)), true);
    assert.equal(f.planning.reviseGoal(goal.id, 1, goalVersion('stale update')), false);
    const revisedGoal = f.planning.getGoal(goal.id)!;
    assert.equal(revisedGoal.versionNo, 2);
    assert.equal(revisedGoal.plannedWindow.scheduled, true);
    assert.equal(Array.isArray(revisedGoal.acceptance.criteria), true);
    assert.deepEqual(f.planning.listGoalVersions(goal.id).map(item => item.title), ['MVP-1', 'MVP-1 foundation']);
    assert.equal(f.planning.listGoalVersions(goal.id)[0].plannedWindow.scheduled, false);

    assert.throws(() => f.db.transaction(db => {
      db.prepare(`UPDATE planning_goal_versions SET title = 'mutated' WHERE id = ?`).run(goal.currentVersionId);
    }), /goal versions are immutable/);
    assert.throws(() => f.db.transaction(db => {
      db.prepare('DELETE FROM planning_vision_versions WHERE id = ?').run(vision.currentVersionId);
    }), /vision versions are immutable/);
    assert.deepEqual(f.db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Goal dependency graph enforces project scope, DAG, optimistic versioning, and keeps satisfaction unknown', async () => {
  const f = await fixture();
  try {
    const other = new ProjectRepository(f.db).create('Other project', 'dependency-other');
    const makeGoal = (projectId: string, title: string) => f.planning.createGoal({ projectId, kind: 'stage', version: goalVersion(title) });
    const a = makeGoal(f.project.id, 'A');
    const b = makeGoal(f.project.id, 'B');
    const c = makeGoal(f.project.id, 'C');
    const foreign = makeGoal(other.id, 'Foreign');
    assert.throws(() => f.planning.addGoalDependency(f.project.id, a.id, a.id, 'prerequisite', json(), 1), /self/i);
    assert.throws(() => f.planning.addGoalDependency(f.project.id, a.id, foreign.id, 'prerequisite', json(), 1), /same Project|constraint/i);
    const graph1 = f.planning.addGoalDependency(f.project.id, a.id, b.id, 'prerequisite', json({ note: 'release gate' }), 1)!;
    assert.equal(graph1.graphVersion, 2);
    assert.equal(graph1.dependencies[0].satisfaction, 'unknown');
    assert.deepEqual(graph1.dependencies[0].condition, json({ note: 'release gate' }));
    assert.equal(f.planning.addGoalDependency(f.project.id, b.id, c.id, 'blocking', json(), 2)?.graphVersion, 3);
    assert.throws(() => f.planning.addGoalDependency(f.project.id, c.id, a.id, 'outcome', json(), 3), /cycle/i);
    assert.equal(f.planning.addGoalDependency(f.project.id, c.id, a.id, 'outcome', json(), 2), null);
    const afterRace = f.planning.getGoalDependencyGraph(f.project.id);
    assert.equal(afterRace.graphVersion, 3);
    assert.equal(afterRace.dependencies.length, 2);
    assert.equal(f.planning.getGoalDependencyGraph(other.id).dependencies.length, 0);

    const removed = f.planning.removeGoalDependency(f.project.id, graph1.dependencies[0].id, 3)!;
    assert.equal(removed.graphVersion, 4);
    assert.equal(removed.dependencies.length, 1);
    assert.deepEqual(f.db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Goal dependency SQL constraints reject invalid types, malformed condition data, and duplicate typed edges', async () => {
  const f = await fixture();
  try {
    const a = f.planning.createGoal({ projectId: f.project.id, kind: 'stage', version: goalVersion('A') });
    const b = f.planning.createGoal({ projectId: f.project.id, kind: 'stage', version: goalVersion('B') });
    f.planning.addGoalDependency(f.project.id, a.id, b.id, 'prerequisite', json(), 1);
    assert.throws(() => f.db.transaction(db => db.prepare(`INSERT INTO planning_goal_relations
      (id, project_id, from_goal_id, to_goal_id, relation_type, condition_json, created_at)
      VALUES ('bad-type', ?, ?, ?, 'unknown', '{"schema_version":1}', '2026-12-01T00:00:00.000Z')`).run(f.project.id, a.id, b.id)), /constraint/i);
    assert.throws(() => f.db.transaction(db => db.prepare(`INSERT INTO planning_goal_relations
      (id, project_id, from_goal_id, to_goal_id, relation_type, condition_json, created_at)
      VALUES ('bad-json', ?, ?, ?, 'blocking', '{', '2026-12-01T00:00:00.000Z')`).run(f.project.id, a.id, b.id)), /constraint/i);
    assert.throws(() => f.db.transaction(db => db.prepare(`INSERT INTO planning_goal_relations
      (id, project_id, from_goal_id, to_goal_id, relation_type, condition_json, created_at)
      VALUES ('duplicate', ?, ?, ?, 'prerequisite', '{"schema_version":1}', '2026-12-01T00:00:00.000Z')`).run(f.project.id, a.id, b.id)), /constraint/i);
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('separate processes racing to add opposite Goal dependencies preserve the DAG', async () => {
  const f = await fixture();
  const gatePath = join(f.directory, 'dependency-race-gate');
  try {
    const a = f.planning.createGoal({ projectId: f.project.id, kind: 'stage', version: goalVersion('Race A') });
    const b = f.planning.createGoal({ projectId: f.project.id, kind: 'stage', version: goalVersion('Race B') });
    let ready = 0;
    let resolveReady!: () => void;
    const allReady = new Promise<void>(resolve => { resolveReady = resolve; });
    const probe = `import { existsSync } from 'node:fs';
      import { CoreDatabase } from './server/core-database.ts';
      import { PlanningRepository } from './server/planning-repository.ts';
      process.stdout.write('ready\\n');
      while (!existsSync(${JSON.stringify(gatePath)})) await new Promise(resolve => setTimeout(resolve, 1));
      const core = new CoreDatabase(${JSON.stringify(f.path)});
      const result = new PlanningRepository(core).addGoalDependency(${JSON.stringify(f.project.id)},
        String(process.env.EDGE_FROM), String(process.env.EDGE_TO), 'prerequisite', { schema_version: 1 }, 1);
      console.log(JSON.stringify({ graphVersion: result?.graphVersion ?? null })); core.close();`;
    const children = [[a.id, b.id], [b.id, a.id]].map(([from, to]) => {
      const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', probe], {
        cwd: process.cwd(), env: { ...process.env, EDGE_FROM: from, EDGE_TO: to }
      });
      let stdout = '';
      let stderr = '';
      let counted = false;
      const done = new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', code => resolve({ code, stdout, stderr }));
      });
      child.stdout.setEncoding('utf8').on('data', chunk => {
        stdout += chunk;
        if (!counted && stdout.includes('ready\n')) { counted = true; if (++ready === 2) resolveReady(); }
      });
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
      return { child, done, output: () => ({ stdout, stderr }) };
    });
    let readyTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([allReady, new Promise<never>((_, reject) => {
        readyTimeout = setTimeout(() => reject(new Error(
          `race workers did not become ready: ${JSON.stringify(children.map(child => child.output()))}`)), 15000);
      })]);
    } finally { if (readyTimeout) clearTimeout(readyTimeout); }
    await writeFile(gatePath, 'go');
    const results = await Promise.all(children.map(child => child.done));
    assert.deepEqual(results.map(result => result.code), [0, 0], results.map(result => result.stderr).join('\n'));
    const versions = results.flatMap(result => [...result.stdout.matchAll(/\{"graphVersion":(\d+|null)\}/g)].map(match => match[1]));
    assert.deepEqual(versions.sort(), ['2', 'null']);
    const verify = new CoreDatabase(f.path);
    try {
      const graph = new PlanningRepository(verify).getGoalDependencyGraph(f.project.id);
      assert.equal(graph.graphVersion, 2);
      assert.equal(graph.dependencies.length, 1);
      assert.notEqual(graph.dependencies[0].predecessorGoalId, graph.dependencies[0].successorGoalId);
    } finally { verify.close(); }
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Goal version hashes match normalized persisted fields and exclude extra input fields', async () => {
  const f = await fixture();
  try {
    const firstInput = { ...goalVersion('  Goal title  '), extraRuntimeField: 'not persisted' } as GoalVersionInput & { extraRuntimeField: string };
    const goal = f.planning.createGoal({ projectId: f.project.id, kind: 'stage', version: firstInput });
    let versions = f.planning.listGoalVersions(goal.id);
    assert.equal(versions[0].title, 'Goal title');
    assert.equal(versions[0].contentHash, goalVersionHash(versions[0]), 'hash can be recomputed from persisted history');
    assert.equal(versions[0].contentHash, goalVersionHash(firstInput), 'unpersisted extra input fields are excluded');
    assert.equal('extraRuntimeField' in versions[0], false);

    const revisionInput = { ...goalVersion('  Revised title  ', true), extraRuntimeField: 'also ignored' } as GoalVersionInput & { extraRuntimeField: string };
    assert.equal(f.planning.reviseGoal(goal.id, 1, revisionInput), true);
    versions = f.planning.listGoalVersions(goal.id);
    assert.deepEqual(versions.map(version => version.title), ['Goal title', 'Revised title']);
    assert.deepEqual(versions.map(version => version.contentHash), versions.map(goalVersionHash),
      'each historical hash is reproducible from the data actually saved');
    assert.deepEqual(versions.map(version => version.contentHash), [goalVersionHash(firstInput), goalVersionHash(revisionInput)]);
    assert.equal(f.planning.reviseGoal(goal.id, 2, goalVersion('next revision')), true);
    assert.deepEqual(f.planning.listGoalVersions(goal.id).slice(0, 2), versions, 'prior history remains immutable');
    assert.throws(() => f.db.transaction(db => {
      db.prepare(`UPDATE planning_goal_versions SET title = 'mutated' WHERE id = ?`).run(versions[0].id);
    }), /goal versions are immutable/);
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('approved main Vision switches atomically and advances both aggregate versions', async () => {
  const f = await fixture();
  try {
    const first = f.planning.createVision(f.project.id, json({ statement: 'First' }), 'approved_main');
    const candidate = f.planning.createVision(f.project.id, json({ statement: 'Candidate' }));
    assert.throws(() => f.planning.setVisionStatus(first.id, 1, 'archived'), /approveMainVision/);
    assert.equal(f.planning.approveMainVision(candidate.id, 1), true);
    assert.deepEqual([
      [f.planning.getVision(first.id)?.status, f.planning.getVision(first.id)?.aggregateVersion],
      [f.planning.getVision(candidate.id)?.status, f.planning.getVision(candidate.id)?.aggregateVersion]
    ], [['archived', 2], ['approved_main', 2]]);
    assert.equal(f.planning.approveMainVision(candidate.id, 1), false, 'stale promotion is rejected');
    assert.equal(f.planning.getVision(first.id)?.status, 'archived');
    assert.deepEqual(f.db.read(db => db.prepare(`SELECT count(*) AS count FROM planning_visions
      WHERE project_id = ? AND status = 'approved_main'`).get(f.project.id)), { count: 1 });
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('planning constraints enforce project ownership, statuses, and deferred current-version pointers', async () => {
  const f = await fixture();
  try {
    const other = new ProjectRepository(f.db).create('Other project', 'other-project');
    const mainVision = f.planning.createVision(f.project.id, json({ statement: 'Main' }), 'approved_main');
    assert.throws(() => f.planning.createVision(f.project.id, json({ statement: 'Second main' }), 'approved_main'), /UNIQUE/);
    const otherVision = f.planning.createVision(other.id, json({ statement: 'Other main' }), 'approved_main');
    const parent = f.planning.createGoal({ projectId: f.project.id, visionId: mainVision.id, kind: 'strategic', version: goalVersion('Parent') });
    const child = f.planning.createGoal({ projectId: f.project.id, visionId: mainVision.id, parentGoalId: parent.id, kind: 'capability', version: goalVersion('Child') });
    assert.throws(() => f.planning.createGoal({ projectId: f.project.id, visionId: otherVision.id, kind: 'milestone', version: goalVersion('Bad cross-project') }), /FOREIGN KEY/);
    assert.throws(() => f.planning.createGoal({ projectId: f.project.id, parentGoalId: f.planning.createGoal({ projectId: f.project.id, kind: 'operational', version: goalVersion('Temporary') }).id, kind: 'stage', version: { ...goalVersion('Invalid stage'), plannedWindow: json({}) } }), /Stage Goal planned window/);
    assert.throws(() => f.planning.createGoal({ projectId: f.project.id, kind: 'stage', version: { ...goalVersion('No text'), acceptance: json({ criteria: [{ id: 'A', text: '   ' }] }) } }), /non-empty IDs and text/);
    assert.throws(() => f.planning.createGoal({ projectId: f.project.id, kind: 'stage', version: { ...goalVersion('Duplicate IDs'), acceptance: json({ criteria: [{ id: 'A', text: 'First' }, { id: 'A', text: 'Second' }] }) } }), /IDs must be unique/);
    assert.throws(() => f.planning.moveGoal(parent.id, 1, child.id), /cycle/);
    assert.throws(() => f.planning.moveGoal(parent.id, 1, 'missing-parent'), /Parent Goal must belong/);
    assert.throws(() => f.db.transaction(db => {
      const id = 'incomplete-vision';
      db.prepare(`INSERT INTO planning_visions (id, project_id, current_version_id, status, created_at, updated_at)
        VALUES (?, ?, 'missing-version', 'candidate', 'now', 'now')`).run(id, f.project.id);
    }), /FOREIGN KEY/);
    assert.throws(() => f.db.transaction(db => {
      db.prepare(`INSERT INTO planning_goals (id, project_id, goal_kind, maturity, execution_status, current_version_id, created_at, updated_at)
        VALUES ('bad-enum', ?, 'not-a-kind', 'unexplored', 'proposed', 'missing', 'now', 'now')`).run(f.project.id);
    }), /CHECK/);
    assert.deepEqual(f.db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Goal Tree moves reject cycles and preserve structure on failure', async () => {
  const f = await fixture();
  try {
    const root = f.planning.createGoal({ projectId: f.project.id, kind: 'strategic', version: goalVersion('Root') });
    const child = f.planning.createGoal({ projectId: f.project.id, parentGoalId: root.id, kind: 'stage', version: goalVersion('Child') });
    const grandchild = f.planning.createGoal({ projectId: f.project.id, parentGoalId: child.id, kind: 'capability', version: goalVersion('Grandchild') });
    assert.throws(() => f.planning.moveGoal(root.id, 1, grandchild.id), /cycle/);
    assert.equal(f.planning.getGoal(root.id)?.parentGoalId, null);
    assert.equal(f.planning.getGoal(root.id)?.aggregateVersion, 1);
    assert.equal(f.planning.moveGoal(child.id, 1, null), true);
    assert.equal(f.planning.getGoal(child.id)?.aggregateVersion, 2);
    assert.equal(f.planning.moveGoal(child.id, 1, root.id), false);
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Requirement observations preserve versioned acceptance snapshots and reject source-version drift', async () => {
  const f = await fixture();
  try {
    const first = f.planning.observeRequirement({ projectId: f.project.id, sourceSystem: 'GitHub', externalId: 'REQ-12', snapshot: requirementSnapshot('r1', 'User can create a Goal') });
    const duplicate = f.planning.observeRequirement({ projectId: f.project.id, sourceSystem: 'github', externalId: 'REQ-12', snapshot: requirementSnapshot('r1', 'User can create a Goal') });
    assert.equal(duplicate.id, first.id);
    assert.throws(() => f.planning.observeRequirement({ projectId: f.project.id, sourceSystem: 'github', externalId: 'REQ-12', snapshot: requirementSnapshot('r1', 'changed same version') }), /conflicts/);
    const second = f.planning.observeRequirement({ projectId: f.project.id, sourceSystem: 'github', externalId: 'REQ-12', snapshot: requirementSnapshot('r2', 'User can revise a Goal') });
    const history = f.planning.listRequirementSnapshots(f.project.id, 'github', 'REQ-12');
    assert.equal(history.length, 2);
    assert.deepEqual(history.map(item => [item.sourceVersion, (item.acceptance.criteria as unknown[])[0]]), [
      ['r1', { id: 'REQ-AC-1', text: 'User can create a Goal' }],
      ['r2', { id: 'REQ-AC-1', text: 'User can revise a Goal' }]
    ]);
    assert.notEqual(first.payloadHash, second.payloadHash);
    assert.throws(() => f.db.transaction(db => {
      db.prepare(`INSERT INTO planning_requirement_snapshots
        (id, requirement_reference_id, source_version, lifecycle_observed, verification_status_observed,
         acceptance_snapshot_json, snapshot_json, payload_hash, observed_at)
        VALUES ('duplicate-source-version', ?, 'r1', 'baselined', 'unverified', ?, ?, ?, 'later')`)
        .run(first.requirementReferenceId, JSON.stringify(requirementSnapshot('r1', 'Other').acceptance),
          JSON.stringify(requirementSnapshot('r1', 'Other').snapshot), 'f'.repeat(64));
    }), /UNIQUE/);
    assert.throws(() => f.db.transaction(db => {
      db.prepare('DELETE FROM planning_requirement_snapshots WHERE id = ?').run(first.id);
    }), /append-only/);

    const goal = f.planning.createGoal({ projectId: f.project.id, kind: 'capability', version: goalVersion('Requirement-linked Goal') });
    f.planning.linkGoalRequirement(goal.id, first.requirementReferenceId, 'supports');
    assert.throws(() => f.planning.linkGoalRequirement(goal.id, first.requirementReferenceId, 'supports'), /UNIQUE/);
    const other = new ProjectRepository(f.db).create('Foreign project', 'foreign-project');
    const foreign = f.planning.observeRequirement({ projectId: other.id, sourceSystem: 'github', externalId: 'REQ-12', snapshot: requirementSnapshot('r1', 'Other') });
    assert.throws(() => f.planning.linkGoalRequirement(goal.id, foreign.requirementReferenceId, 'informs'), /same Project/);
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('Requirement observedAt rejects invalid dates and persists canonical UTC ISO timestamps', async () => {
  const f = await fixture();
  try {
    for (const observedAt of ['not-a-date', '2026-02-30T00:00:00.000Z', '2026-12-01', '2026-12-01T25:00:00Z']) {
      assert.throws(() => f.planning.observeRequirement({
        projectId: f.project.id, sourceSystem: 'github', externalId: `invalid-${observedAt}`,
        snapshot: { ...requirementSnapshot('r1', 'valid payload'), observedAt }
      }), /observedAt/);
    }
    const observed = f.planning.observeRequirement({
      projectId: f.project.id, sourceSystem: 'github', externalId: 'REQ-TIME',
      snapshot: { ...requirementSnapshot('r1', 'valid payload'), observedAt: '2026-12-01T03:00:00+03:00' }
    });
    assert.equal(observed.observedAt, '2026-12-01T00:00:00.000Z');
    assert.equal(f.planning.listRequirementSnapshots(f.project.id, 'github', 'REQ-TIME')[0].observedAt, observed.observedAt);
    const duplicate = f.planning.observeRequirement({
      projectId: f.project.id, sourceSystem: 'github', externalId: 'REQ-TIME',
      snapshot: { ...requirementSnapshot('r1', 'valid payload'), observedAt: '2026-12-02T00:00:00Z' }
    });
    assert.equal(duplicate.id, observed.id);
    assert.equal(duplicate.observedAt, observed.observedAt, 'snapshot idempotency retains the original observation time');
    const defaulted = f.planning.observeRequirement({
      projectId: f.project.id, sourceSystem: 'github', externalId: 'REQ-TIME-DEFAULT',
      snapshot: { ...requirementSnapshot('r1', 'default time'), observedAt: undefined }
    });
    assert.match(defaulted.observedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('planning writes roll back incomplete aggregates and stale optimistic updates conflict', async () => {
  const f = await fixture();
  try {
    assert.throws(() => f.db.transaction(db => {
      db.prepare(`INSERT INTO planning_visions (id, project_id, current_version_id, status, created_at, updated_at)
        VALUES ('rolled-back-vision', ?, 'absent', 'candidate', 'now', 'now')`).run(f.project.id);
    }), /FOREIGN KEY/);
    assert.equal(f.planning.getVision('rolled-back-vision'), null);

    const goal = f.planning.createGoal({ projectId: f.project.id, kind: 'milestone', version: goalVersion('Concurrent goal') });
    const otherDb = new CoreDatabase(f.path);
    const otherPlanning = new PlanningRepository(otherDb);
    try {
      const outcomes = [
        f.planning.reviseGoal(goal.id, 1, goalVersion('Writer one')),
        otherPlanning.reviseGoal(goal.id, 1, goalVersion('Writer two'))
      ];
      assert.equal(outcomes.filter(Boolean).length, 1);
      assert.equal(outcomes.filter(value => !value).length, 1);
      assert.equal(f.planning.getGoal(goal.id)?.versionNo, 2);
    } finally {
      otherDb.close();
    }

    const raw = new Database(f.path);
    try {
      assert.throws(() => raw.prepare(`INSERT INTO planning_requirement_references (id, project_id, source_system, external_id, created_at)
        VALUES ('bad-reference', ?, 'github', 'REQ-FAIL', 'now')`).run('missing-project'), /FOREIGN KEY/);
    } finally {
      raw.close();
    }
    assert.deepEqual(f.db.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('separate processes racing on one Goal version allow exactly one writer', async () => {
  const f = await fixture();
  const gatePath = join(f.directory, 'release-writers');
  try {
    const goal = f.planning.createGoal({ projectId: f.project.id, kind: 'capability', version: goalVersion('Race target') });
    const probe = `import { existsSync } from 'node:fs';\nimport { CoreDatabase } from './server/core-database.ts';\nimport { PlanningRepository } from './server/planning-repository.ts';\nconst db = new CoreDatabase(${JSON.stringify(f.path)});\nconst repo = new PlanningRepository(db);\nprocess.stdout.write('ready\\n');\nwhile (!existsSync(${JSON.stringify(gatePath)})) await new Promise(resolve => setTimeout(resolve, 2));\nconst suffix = process.argv[1];\nconst value = { title: suffix, description: suffix, acceptance: { schema_version: 1, criteria: [{ id: 'A', text: suffix }] }, assumptions: { schema_version: 1 }, entryCriteria: { schema_version: 1 }, exitCriteria: { schema_version: 1 }, plannedWindow: { schema_version: 1, scheduled: false } };\nconsole.log(repo.reviseGoal(${JSON.stringify(goal.id)}, 1, value, { actor: { type: 'principal', id: suffix }, correlationId: 'race-' + suffix }) ? 'won' : 'stale');\ndb.close();`;
    let readyCount = 0;
    let readyResolve!: () => void;
    const bothReady = new Promise<void>(resolve => { readyResolve = resolve; });
    const children = ['writer-one', 'writer-two'].map(name => {
      const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', probe, name], { cwd: process.cwd() });
      let stdout = '';
      let stderr = '';
      let readySeen = false;
      child.stdout.setEncoding('utf8').on('data', chunk => {
        stdout += chunk;
        if (!readySeen && stdout.includes('ready\n')) {
          readySeen = true;
          readyCount++;
          if (readyCount === 2) readyResolve();
        }
      });
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
      const done = new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', code => resolve({ code, stdout, stderr }));
      });
      return { child, done };
    });
    try {
      let startupTimeout: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([bothReady, new Promise<never>((_, reject) => {
        startupTimeout = setTimeout(() => reject(new Error('writers did not reach the synchronized gate')), 15000);
      })]);
      if (startupTimeout) clearTimeout(startupTimeout);
      await writeFile(gatePath, 'release');
      const results = await Promise.all(children.map(item => item.done));
      assert.deepEqual(results.map(result => result.code), [0, 0], results.map(result => result.stderr).join('\n'));
      assert.equal(results.filter(result => result.stdout.trim().endsWith('won')).length, 1);
      assert.equal(results.filter(result => result.stdout.trim().endsWith('stale')).length, 1);
      assert.equal(f.planning.getGoal(goal.id)?.versionNo, 2);
      const events = f.planning.listAggregateEvents(f.project.id, 'Goal', goal.id).events;
      assert.equal(events.length, 1);
      assert.equal(events[0].aggregateVersion, 2);
      assert.equal(events[0].eventType, 'GoalRefined');
    } catch (error) {
      for (const { child } of children) if (child.exitCode === null) child.kill('SIGTERM');
      await Promise.allSettled(children.map(item => item.done));
      throw error;
    }
  } finally {
    f.db.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('backup restores Vision, Goal and Requirement history with valid constraints', async () => {
  const f = await fixture();
  const backupPath = join(f.directory, 'planning-backup.sqlite');
  const restoredPath = join(f.directory, 'planning-restored.sqlite');
  try {
    const vision = f.planning.createVision(f.project.id, json({ statement: 'Backed up Vision' }), 'approved_main');
    const goal = f.planning.createGoal({ projectId: f.project.id, visionId: vision.id, kind: 'stage', version: goalVersion('Backed up Stage') });
    const followup = f.planning.createGoal({ projectId: f.project.id, kind: 'milestone', version: goalVersion('Backed up Followup') });
    f.planning.addGoalDependency(f.project.id, goal.id, followup.id, 'prerequisite', json(), 1);
    const requirement = f.planning.observeRequirement({ projectId: f.project.id, sourceSystem: 'github', externalId: 'REQ-BACKUP', snapshot: requirementSnapshot('v1', 'Backup acceptance') });
    f.planning.linkGoalRequirement(goal.id, requirement.requirementReferenceId, 'supports');
    await f.db.backup(backupPath);
    f.db.close();

    const backup = new Database(backupPath, { readonly: true });
    try {
      assert.equal((backup.pragma('integrity_check', { simple: true }) as string), 'ok');
      assert.equal((backup.pragma('foreign_key_check') as unknown[]).length, 0);
      assert.equal((backup.prepare('SELECT count(*) AS count FROM planning_goal_requirements').get() as { count: number }).count, 1);
      await backup.backup(restoredPath);
    } finally {
      backup.close();
    }

    const restored = new CoreDatabase(restoredPath);
    try {
      const restoredPlanning = new PlanningRepository(restored);
      assert.equal(restoredPlanning.getVision(vision.id)?.content.statement, 'Backed up Vision');
      assert.equal(restoredPlanning.getGoal(goal.id)?.title, 'Backed up Stage');
      assert.equal(restoredPlanning.getGoalDependencyGraph(f.project.id).dependencies[0].successorGoalId, followup.id);
      assert.equal(Array.isArray(restoredPlanning.listRequirementSnapshots(f.project.id, 'github', 'REQ-BACKUP')[0].acceptance.criteria), true);
      assert.deepEqual(restored.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
    } finally {
      restored.close();
    }
  } finally {
    await rm(f.directory, { recursive: true, force: true });
  }
});
