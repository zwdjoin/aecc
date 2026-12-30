import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createCoreBootstrap } from './core-bootstrap.js';
import { localIdentityIssuer } from './local-identity.js';

test('trusted first-owner bootstrap is atomic, one-time, and restart-persistent', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-local-bootstrap-'));
  const tokens = new Map<string, string>();
  const humanIdentity = { authenticateEnrollment: () => ({ id: 'host-user-1', kind: 'human_user', issuer: localIdentityIssuer }) };
  const credentialVault = { storeCredential: async (x: { credentialId: string; token: string }) => { tokens.set(x.credentialId, x.token); },
    getCredential: async (id: string) => tokens.get(id) ?? null, removeCredential: async (id: string) => { tokens.delete(id); } };
  const path = join(directory, 'core.sqlite');
  const core = createCoreBootstrap({ databasePath: path, legacyProjectsPath: join(directory, 'missing.json'), humanIdentity, credentialVault });
  try {
    assert.deepEqual(core.localBootstrap.status(), { initialized: false, providerAvailable: true, projectId: null });
    const request = {} as never;
    const results = await Promise.allSettled([
      core.localBootstrap.initialize(request, { name: 'First', repository: 'zwdjoin/first' }),
      core.localBootstrap.initialize(request, { name: 'Raced', repository: 'zwdjoin/raced' })
    ]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter(result => result.status === 'rejected').length, 1);
    const initialized = results.find((result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof core.localBootstrap.initialize>>> => result.status === 'fulfilled')!.value;
    assert.equal(core.localBootstrap.authorizeSystem(initialized.principal, 'project:create'), true);
    const next = await core.localBootstrap.createProject(initialized.principal, { name: 'Second', repository: 'zwdjoin/second' });
    assert.equal(next.name, 'Second');
    assert.equal((await core.projectRegistry.list()).length, 2);
    const project = (await core.projectRegistry.list())[0]!;
    assert.equal(core.database.read(db => (db.prepare('SELECT count(*) AS count FROM core_project_memberships WHERE role=\'owner\' AND status=\'active\'').get() as {count:number}).count), 2);
    assert.equal(core.database.read(db => (db.prepare(`SELECT count(*) AS count FROM core_projects p WHERE NOT EXISTS (SELECT 1 FROM core_project_memberships m WHERE m.project_id=p.id AND m.role='owner' AND m.status='active')`).get() as {count:number}).count), 0);
    assert.equal(core.database.read(db => (db.prepare('SELECT count(*) AS count FROM core_installation_bootstrap').get() as {count:number}).count), 1);
    assert.equal(core.database.read(db => (db.prepare('SELECT count(*) AS count FROM local_identity_credentials WHERE token_sha256 LIKE \'%aec1.%\'').get() as {count:number}).count), 0);
    assert.ok(['zwdjoin/first', 'zwdjoin/raced'].includes(project.repository));
  } finally { core.close(); }
  const restarted = createCoreBootstrap({ databasePath: path, legacyProjectsPath: join(directory, 'missing.json') });
  try { assert.equal(restarted.localBootstrap.status().initialized, true); assert.equal((await restarted.projectRegistry.list()).length, 2); }
  finally { restarted.close(); await rm(directory, { recursive: true, force: true }); }
});

test('bootstrap refuses an unconfigured host identity adapter', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-local-bootstrap-deny-'));
  const core = createCoreBootstrap({ databasePath: join(directory, 'core.sqlite'), legacyProjectsPath: join(directory, 'missing.json') });
  try {
    await assert.rejects(core.localBootstrap.initialize({} as never, { name: 'Denied', repository: 'zwdjoin/denied' }), /Trusted host identity is not configured/);
    assert.equal((await core.projectRegistry.list()).length, 0);
  } finally { core.close(); await rm(directory, { recursive: true, force: true }); }
});


test('failed first-owner bootstrap revokes the newly issued credential', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-local-bootstrap-rollback-'));
  const tokens = new Map<string, string>();
  const humanIdentity = { authenticateEnrollment: () => ({ id: 'host-user-1', kind: 'human_user', issuer: localIdentityIssuer }) };
  const credentialVault = {
    storeCredential: async (x: { credentialId: string; token: string }) => { tokens.set(x.credentialId, x.token); },
    getCredential: async (id: string) => tokens.get(id) ?? null,
    removeCredential: async (id: string) => { tokens.delete(id); }
  };
  const core = createCoreBootstrap({ databasePath: join(directory, 'core.sqlite'),
    legacyProjectsPath: join(directory, 'missing.json'), humanIdentity, credentialVault });
  try {
    const request = {} as never;
    const first = await core.localBootstrap.initialize(request, { name: 'First', repository: 'zwdjoin/first' });
    assert.equal(tokens.size, 1);
    await assert.rejects(core.localBootstrap.initialize(request, { name: 'Second', repository: 'zwdjoin/second' }), /already initialized/);
    assert.deepEqual([...tokens.values()], [first.credential]);
    assert.equal(core.database.read(db => (db.prepare(
      "SELECT count(*) AS count FROM local_identity_credentials WHERE revoked_at IS NULL"
    ).get() as { count: number }).count), 1);
  } finally {
    core.close();
    await rm(directory, { recursive: true, force: true });
  }
});
