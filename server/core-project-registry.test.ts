import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { createApp } from './app.js';
import { createCoreBootstrap } from './core-bootstrap.js';
import { allowTestAuthorization } from './test-authorization.js';

test('Core Project Registry imports legacy projects once and backs both API and Planning with SQLite', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-core-project-registry-'));
  const databasePath = join(directory, 'core.sqlite');
  const legacyPath = join(directory, 'projects.json');
  const legacy = [
    { id: 'legacy-aecc', name: ' AECC ', repository: 'zwdjoin/aecc', statusLabels: { 'status:doing': '开发中' }, priorityLabels: { 'priority:high': '高' } },
    { id: 'legacy-maef', name: 'MAEF', repository: 'zwdjoin/maef', statusLabels: {}, priorityLabels: {} }
  ];
  const originalBytes = `${JSON.stringify(legacy, null, 2)}\n`;
  await writeFile(legacyPath, originalBytes, { mode: 0o600 });

  const core = createCoreBootstrap({ databasePath, legacyProjectsPath: legacyPath });
  try {
    assert.deepEqual(await core.projectRegistry.list(), [
      { ...legacy[0], name: 'AECC' }, legacy[1]
    ]);
    assert.equal(core.planningApi.projects.get('legacy-aecc')?.name, 'AECC');
    assert.equal((await readFile(legacyPath, 'utf8')), originalBytes);

    const app = createApp({ registry: core.projectRegistry, planningApi: core.planningApi,
      authorizationIdentity: allowTestAuthorization() });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      const listed = await fetch(`${base}/api/projects`);
      assert.equal(listed.status, 200);
      assert.deepEqual(await listed.json(), await core.projectRegistry.list());

      const created = await fetch(`${base}/api/projects`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'New project', repository: 'zwdjoin/new-project', statusLabels: {}, priorityLabels: {} })
      });
      assert.equal(created.status, 503);
      const denied = await fetch(`${base}/api/v1/projects/legacy-aecc/visions`);
      assert.equal(denied.status, 401);
    } finally {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }

    await core.projectRegistry.save({ name: 'Renamed AECC', repository: 'zwdjoin/aecc',
      statusLabels: { 'status:doing': '开发中' }, priorityLabels: { 'priority:high': '高' } }, 'legacy-aecc');
  } finally {
    core.close();
  }

  // Startup does not replay stale legacy bytes over newer SQLite edits.
  await writeFile(legacyPath, originalBytes, { mode: 0o600 });
  const reopened = createCoreBootstrap({ databasePath, legacyProjectsPath: legacyPath });
  try {
    assert.equal((await reopened.projectRegistry.list()).find(project => project.id === 'legacy-aecc')?.name, 'Renamed AECC');
    assert.equal(new ProjectRepository(reopened.database).get('legacy-aecc')?.name, 'Renamed AECC');
    assert.deepEqual(reopened.database.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally {
    reopened.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('fresh Core installation imports no unowned default Projects', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-core-project-empty-'));
  const core = createCoreBootstrap({ databasePath: join(directory, 'core.sqlite'),
    legacyProjectsPath: join(directory, 'projects.json') });
  try {
    assert.deepEqual(await core.projectRegistry.list(), []);
    assert.equal(core.database.read(db => db.prepare('SELECT count(*) AS count FROM core_projects').get() as { count: number }).count, 0);
    assert.deepEqual(core.database.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally {
    core.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('invalid legacy Project JSON aborts bootstrap atomically and remains untouched', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-core-project-invalid-'));
  const databasePath = join(directory, 'core.sqlite');
  const legacyPath = join(directory, 'projects.json');
  const invalid = '{ invalid json';
  await writeFile(legacyPath, invalid, { mode: 0o600 });
  try {
    assert.throws(() => createCoreBootstrap({ databasePath, legacyProjectsPath: legacyPath }));
    assert.equal(await readFile(legacyPath, 'utf8'), invalid);
    const reopened = new CoreDatabase(databasePath);
    try {
      assert.equal(reopened.read(db => db.prepare('SELECT count(*) AS count FROM core_projects').get() as { count: number }).count, 0);
      assert.equal(reopened.read(db => db.prepare('SELECT count(*) AS count FROM core_legacy_project_imports').get() as { count: number }).count, 0);
    } finally { reopened.close(); }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('concurrent Core Project saves cannot register one repository under two Projects', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-core-project-concurrent-'));
  const databasePath = join(directory, 'core.sqlite');
  const legacyPath = join(directory, 'projects.json');
  await writeFile(legacyPath, '[]', { mode: 0o600 });
  const core = createCoreBootstrap({ databasePath, legacyProjectsPath: legacyPath });
  try {
    const results = await Promise.allSettled([
      core.projectRegistry.save({ name: 'Project A', repository: 'zwdjoin/shared-repository' }),
      core.projectRegistry.save({ name: 'Project B', repository: 'ZWDJOIN/shared-repository' })
    ]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal((await core.projectRegistry.list()).length, 1);
    assert.deepEqual(core.database.integrityCheck(), { integrity: 'ok', foreignKeyViolations: 0 });
  } finally {
    core.close();
    await rm(directory, { recursive: true, force: true });
  }
});
