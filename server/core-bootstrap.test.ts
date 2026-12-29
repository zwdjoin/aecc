import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { createApp } from './app.js';
import { createCoreBootstrap } from './core-bootstrap.js';

test('default Core composition migrates persistently and keeps Planning API fail-closed', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-core-bootstrap-'));
  const databasePath = join(directory, 'core.sqlite');
  const first = createCoreBootstrap({ databasePath });
  const project = first.planningApi.projects.create('Persisted Core project', 'bootstrap-project');
  assert.equal(first.database.appliedMigrations.length > 0, true);
  assert.equal(first.database.foreignKeysEnabled, true);

  const app = createApp({ planningApi: first.planningApi });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const anonymous = await fetch(`${base}/api/v1/projects/${project.id}/visions`);
    assert.equal(anonymous.status, 401);
    assert.equal((await anonymous.json() as any).error.code, 'UNAUTHENTICATED');

    const forgedTestIdentity = await fetch(`${base}/api/v1/projects/${project.id}/visions`, {
      headers: { 'x-test-auth': 'ok' }
    });
    assert.equal(forgedTestIdentity.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    first.close();
  }

  const reopened = createCoreBootstrap({ databasePath });
  try {
    assert.equal(reopened.planningApi.projects.get(project.id)?.name, 'Persisted Core project');
    assert.equal(reopened.database.integrityCheck().integrity, 'ok');
    assert.equal(reopened.database.integrityCheck().foreignKeyViolations, 0);
  } finally {
    reopened.close();
    await rm(directory, { recursive: true, force: true });
  }
});
