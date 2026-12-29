import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createApp, APP_AUTHORIZATION_ROUTES } from './app.js';
import { Registry } from './registry.js';
import { AgentRegistry } from './agent-registry.js';
import type { AppAuthorizationIdentity } from './app.js';

const principal = Object.freeze({ id: 'test-human', kind: 'human_user' as const, issuer: 'test-host' });

async function listeningApp(identity?: AppAuthorizationIdentity, seedAgent = false) {
  const directory = await mkdtemp(join(tmpdir(), 'aecc-app-auth-'));
  const registry = new Registry(join(directory, 'projects.json'));
  const priorDataDir = process.env.AECC_DATA_DIR;
  process.env.AECC_DATA_DIR = directory;
  const existingAgent = seedAgent ? await new AgentRegistry(join(directory, 'agents.json')).save({ name: 'Hidden agent',
    platform: 'other', capabilities: [], bindings: [{ projectId: 'aecc', maefTaskIds: [] }] }, await registry.list()) : undefined;
  const app = createApp({ registry, ...(identity ? { authorizationIdentity: identity } : {}) });
  if (priorDataDir === undefined) delete process.env.AECC_DATA_DIR;
  else process.env.AECC_DATA_DIR = priorDataDir;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { directory, server, base: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    existingAgentId: existingAgent?.id };
}

function routePath(path: string): string {
  return path.replace(/:id/g, 'aecc-test-id');
}

test('root application route manifest exactly covers registered non-Planning API handlers', async () => {
  const source = await readFile(new URL('./app.ts', import.meta.url), 'utf8');
  const registered = [...source.matchAll(/\bapp\.(get|post|put|patch|delete)\('([^']+)'/g)]
    .map(match => `${match[1]!.toUpperCase()} ${match[2]}`)
    .filter(entry => entry.includes('/api/') && !entry.includes('/api/v1/') && !entry.includes('/api/bootstrap/'))
    .sort();
  const declared = APP_AUTHORIZATION_ROUTES.map(route => `${route.method} ${route.path}`).sort();
  assert.deepEqual(registered, declared);
  assert.equal(new Set(declared).size, declared.length);
  assert.match(source, /app\.get\('\/api\/bootstrap\/status'/);
  assert.match(source, /app\.post\('\/api\/bootstrap\/initialize'/);
  assert.ok(APP_AUTHORIZATION_ROUTES.every(route => route.decision === 'project-membership+exact-grant' ||
    (route.path === '/api/projects' && route.method === 'POST' && route.decision === 'system-policy')));

  const planningSource = await readFile(new URL('./planning-api.ts', import.meta.url), 'utf8');
  const projectRoutes = planningSource.split('\n').filter(line => /\brouter\.(get|post|put|patch|delete)\(/.test(line));
  assert.ok(projectRoutes.length > 20);
  assert.ok(projectRoutes.every(line => /\broute\(/.test(line)), 'every Planning route must declare an authorization permission');
});

test('bootstrap status is safe for first-launch display and does not reveal project identity', async () => {
  const f = await listeningApp();
  try {
    const response = await fetch(f.base + '/api/bootstrap/status');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { initialized: false, providerAvailable: false });
  } finally {
    await new Promise<void>(resolve => f.server.close(() => resolve()));
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('malformed Agent update cannot distinguish an unauthorized existing Agent', async () => {
  const identity: AppAuthorizationIdentity = {
    resolvePrincipal: () => principal,
    authorize: () => false,
    authorizeMany: () => [],
    authorizeProjects: () => []
  };
  const f = await listeningApp(identity, true);
  try {
    const request = (id: string) => fetch(f.base + `/api/agents/${id}`, { method: 'PUT',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bindings: 'malformed' }) });
    const existing = await request(f.existingAgentId!);
    const missing = await request('missing-agent');
    assert.equal(existing.status, 404);
    assert.equal(missing.status, 404);
    assert.deepEqual(await existing.json(), await missing.json());
  } finally {
    await new Promise<void>(resolve => f.server.close(() => resolve()));
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('every production app route denies an unauthenticated request by default', async () => {
  const f = await listeningApp();
  try {
    for (const route of APP_AUTHORIZATION_ROUTES) {
      const response = await fetch(f.base + routePath(route.path), {
        method: route.method,
        ...(route.method === 'POST' || route.method === 'PUT'
          ? { headers: { 'content-type': 'application/json' }, body: '{}' } : {})
      });
      assert.equal(response.status, 401, `${route.method} ${route.path}`);
    }
    assert.equal((await fetch(f.base + '/api/projects/aecc/unlisted')).status, 404);
  } finally {
    await new Promise<void>(resolve => f.server.close(() => resolve()));
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('project lists are identity-filtered and repository changes require one multi-permission decision', async () => {
  const decisions: Array<{ projectId: string; permissions: string[] }> = [];
  const identity: AppAuthorizationIdentity = {
    resolvePrincipal: () => principal,
    authorize: (_user, projectId, permission) => projectId === 'aecc' && permission !== 'project:repository:bind',
    authorizeMany: (_user, projectId, permissions) => {
      decisions.push({ projectId, permissions: [...permissions] });
      return projectId === 'aecc' ? permissions : [];
    },
    authorizeProjects: (_user, projectIds, permissions) => {
      decisions.push({ projectId: `batch:${projectIds.length}`, permissions: [...permissions] });
      return projectIds.filter(projectId => projectId === 'aecc');
    }
  };
  const f = await listeningApp(identity);
  try {
    const projects = await (await fetch(f.base + '/api/projects')).json() as Array<{ id: string }>;
    assert.deepEqual(projects.map(project => project.id), ['aecc']);
    assert.deepEqual(decisions[0], { projectId: 'batch:4', permissions: ['project:read'] });
    const updated = await fetch(f.base + '/api/projects/aecc', { method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'AECC', repository: 'zwdjoin/aecc-secure' }) });
    assert.equal(updated.status, 200);
    assert.deepEqual(decisions.at(-1), { projectId: 'aecc', permissions: ['project:write', 'project:repository:bind'] });
  } finally {
    await new Promise<void>(resolve => f.server.close(() => resolve()));
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('unauthorized and nonexistent project paths return the same response', async () => {
  const identity: AppAuthorizationIdentity = {
    resolvePrincipal: () => principal,
    authorize: () => false,
    authorizeMany: () => [],
    authorizeProjects: () => []
  };
  const f = await listeningApp(identity);
  try {
    const existing = await fetch(f.base + '/api/projects/maef/snapshot');
    const missing = await fetch(f.base + '/api/projects/not-a-project/snapshot');
    assert.equal(existing.status, 404);
    assert.equal(missing.status, 404);
    assert.deepEqual(await existing.json(), await missing.json());
  } finally {
    await new Promise<void>(resolve => f.server.close(() => resolve()));
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('missing Agent and Delegation IDs use the same opaque not-found response', async () => {
  const identity: AppAuthorizationIdentity = {
    resolvePrincipal: () => principal,
    authorize: () => false,
    authorizeMany: () => [],
    authorizeProjects: () => []
  };
  const f = await listeningApp(identity);
  try {
    const agent = await fetch(f.base + '/api/agents/missing-agent', { method: 'PUT',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) });
    const delegation = await fetch(f.base + '/api/delegations/missing-delegation/confirm', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) });
    const unknownProject = await fetch(f.base + '/api/projects/not-a-project/snapshot');
    assert.equal(agent.status, 404);
    assert.equal(delegation.status, 404);
    assert.deepEqual(await agent.json(), await unknownProject.clone().json());
    assert.deepEqual(await delegation.json(), await unknownProject.json());
  } finally {
    await new Promise<void>(resolve => f.server.close(() => resolve()));
    await rm(f.directory, { recursive: true, force: true });
  }
});

test('system authorization cannot create a Project before trusted Owner provisioning exists', async () => {
  const identity: AppAuthorizationIdentity = {
    resolvePrincipal: () => principal,
    authorize: () => false,
    authorizeMany: () => [],
    authorizeProjects: () => [],
    authorizeSystem: () => true
  };
  const f = await listeningApp(identity);
  try {
    const response = await fetch(f.base + '/api/projects', { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Unowned', repository: 'zwdjoin/unowned' }) });
    assert.equal(response.status, 503);
    assert.equal((await response.json() as { error: string }).error, '项目创建服务未配置');
  } finally {
    await new Promise<void>(resolve => f.server.close(() => resolve()));
    await rm(f.directory, { recursive: true, force: true });
  }
});
