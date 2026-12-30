import test from 'node:test';
import assert from 'node:assert/strict';
import { runCli } from './cli.js';

function output() {
  let stdout = '';
  let stderr = '';
  return { stdout: { write: (value: string) => { stdout += value; return true; } },
    stderr: { write: (value: string) => { stderr += value; return true; } },
    read: () => ({ stdout, stderr }) };
}

test('CLI version and help are local, deterministic commands', async () => {
  const version = output();
  assert.equal(await runCli(['version', '--json'], version), 0);
  assert.deepEqual(JSON.parse(version.read().stdout), { version: '0.1.0' });
  const help = output();
  assert.equal(await runCli(['--help'], help), 0);
  assert.match(help.read().stdout, /project list/);
  assert.match(help.read().stdout, /provider codex probe/);
});

test('Codex preflight is local and does not query the API or credentials', async () => {
  let apiCalls = 0;
  let credentialCalls = 0;
  const result = output();
  const code = await runCli(['provider', 'codex', 'probe', '--json'], {
    fetcher: (async () => { apiCalls++; return new Response('{}'); }) as typeof fetch,
    credentialProvider: { getBearerToken: async () => { credentialCalls++; return 'credential'; } },
    codexProbe: async () => ({
      installed: true, version: '0.172.0-alpha.2', failure: null, executionAttempted: false, authenticationUsed: false,
      capabilities: {
        provider: 'codex', transport: 'codex-cli-json', protocolVersion: '0.172.0-alpha.2', configured: true,
        compatibility: 'unverified',
        capabilities: Object.fromEntries(['probe', 'start', 'attach', 'events', 'cancel', 'result', 'reconcile', 'resume', 'tokenUsage']
          .map(key => [key, { state: 'unknown', detail: 'no evidence', evidence: null }]))
      } as never
    }),
    ...result
  });
  assert.equal(code, 0);
  assert.equal(apiCalls, 0);
  assert.equal(credentialCalls, 0);
  assert.equal(JSON.parse(result.read().stdout).executionAttempted, false);
  assert.equal(JSON.parse(result.read().stdout).capabilities.capabilities.start.state, 'unknown');
});

test('CLI project and planning commands call only production API routes', async () => {
  const calls: Array<{ url: string; authorization: string | null }> = [];
  const dependencies = { apiUrl: 'http://127.0.0.1:3000', credentialProvider: { getBearerToken: async () => 'opaque-token' },
    fetcher: (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), authorization: new Headers(init?.headers).get('authorization') });
      const payload = String(input).endsWith('/goal-tree') ? { goals: [] } : [];
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch };
  const result = output();
  assert.equal(await runCli(['goal', 'tree', '--project', 'project-1', '--json'], { ...dependencies, ...result }), 0);
  assert.deepEqual(calls, [{ url: 'http://127.0.0.1:3000/api/v1/projects/project-1/goal-tree', authorization: 'Bearer opaque-token' }]);
  assert.deepEqual(JSON.parse(result.read().stdout), { goals: [] });
});

test('CLI never invents identity and maps authorization failures to stable exit codes', async () => {
  let credentialCalls = 0;
  const result = output();
  const exitCode = await runCli(['task', 'list', '--project', 'p1', '--json'], {
    credentialProvider: { getBearerToken: async () => { credentialCalls++; return null; } },
    fetcher: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(new Headers(init?.headers).has('authorization'), false);
      return new Response(JSON.stringify({ error: 'authentication required' }), { status: 401 });
    }) as typeof fetch, ...result });
  assert.equal(credentialCalls, 1);
  assert.equal(exitCode, 3);
  assert.equal(JSON.parse(result.read().stderr).error.code, 'AUTHENTICATION_REQUIRED');
});

test('bootstrap command reports unavailable trusted host setup without sending a privileged request', async () => {
  const methods: string[] = [];
  const result = output();
  const exitCode = await runCli(['auth', 'bootstrap', '--json'], {
    fetcher: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      methods.push(init?.method ?? 'GET');
      return new Response(JSON.stringify({ initialized: false, providerAvailable: false }), { status: 200 });
    }) as typeof fetch, ...result });
  assert.equal(exitCode, 0);
  assert.deepEqual(methods, ['GET']);
  assert.equal(JSON.parse(result.read().stdout).action, 'not-performed');
});

test('project create sends a normal production API request and rejects missing input', async () => {
  let body = '';
  const good = output();
  const code = await runCli(['project', 'create', 'Example', 'owner/repo', '--json'], {
    credentialProvider: { getBearerToken: async () => 'token' },
    fetcher: (async (_input: RequestInfo | URL, init?: RequestInit) => { body = String(init?.body); return new Response('{"id":"p"}', { status: 201 }); }) as typeof fetch,
    ...good });
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(body), { name: 'Example', repository: 'owner/repo', statusLabels: {}, priorityLabels: {} });
  const bad = output();
  assert.equal(await runCli(['project', 'create'], bad), 2);
});

test('project list, show and repository add reuse protected production API routes', async () => {
  const calls: Array<{ path: string; method: string; body?: unknown }> = [];
  const deps = { credentialProvider: { getBearerToken: async () => 'credential' },
    fetcher: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      calls.push({ path, method: init?.method ?? 'GET', ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      const value = path === '/api/projects' ? [{ id: 'p1', name: 'One', repository: 'old/repo', statusLabels: {}, priorityLabels: {} }] : { id: 'p1', repository: 'new/repo' };
      return new Response(JSON.stringify(value), { status: 200 });
    }) as typeof fetch };
  const list = output();
  assert.equal(await runCli(['project', 'list', '--json'], { ...deps, ...list }), 0);
  const show = output();
  assert.equal(await runCli(['project', 'show', 'p1', '--json'], { ...deps, ...show }), 0);
  const repository = output();
  assert.equal(await runCli(['repository', 'add', 'p1', 'new/repo', '--json'], { ...deps, ...repository }), 0);
  assert.deepEqual(calls.map(call => [call.path, call.method]), [
    ['/api/projects', 'GET'], ['/api/projects', 'GET'],
    ['/api/projects', 'GET'], ['/api/projects/p1', 'PUT']
  ]);
  assert.deepEqual(calls.at(-1)?.body, { id: 'p1', name: 'One', repository: 'new/repo', statusLabels: {}, priorityLabels: {} });
});

test('CLI refuses remote plaintext API endpoints and redacts credential echoes', async () => {
  const plaintext = output();
  assert.equal(await runCli(['project', 'list'], { apiUrl: 'http://aecc.example.test', ...plaintext }), 2);
  assert.match(plaintext.read().stderr, /require HTTPS/);
  const token = 'opaque-secret-value';
  const redacted = output();
  const code = await runCli(['project', 'list'], {
    apiUrl: 'https://aecc.example.test', trustedApiOrigin: 'https://aecc.example.test', credentialProvider: { getBearerToken: async () => token },
    fetcher: (async () => new Response(JSON.stringify({ error: `bad ${token}` }), { status: 500 })) as typeof fetch,
    ...redacted });
  assert.equal(code, 1);
  assert.doesNotMatch(redacted.read().stderr, new RegExp(token));
  assert.match(redacted.read().stderr, /\[REDACTED\]/);
});

test('remote API origin must match the explicit trust pin and redirects are disabled', async () => {
  let calls = 0;
  const mismatched = output();
  assert.equal(await runCli(['project', 'list'], { apiUrl: 'https://aecc.example.test', trustedApiOrigin: 'https://other.example.test',
    fetcher: (async () => { calls++; return new Response('[]'); }) as typeof fetch, ...mismatched }), 2);
  assert.equal(calls, 0);
  let redirect: RequestRedirect | undefined;
  const accepted = output();
  assert.equal(await runCli(['project', 'list', '--json'], { apiUrl: 'https://aecc.example.test', trustedApiOrigin: 'https://aecc.example.test',
    fetcher: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      redirect = init?.redirect;
      return new Response(JSON.stringify([{ id: 'p', repository: 'x/y' }]));
    }) as typeof fetch, ...accepted }), 0);
  assert.equal(redirect, 'error');
});

test('API URL rejects userinfo, query strings and fragments without echoing them', async () => {
  for (const apiUrl of ['https://user:secret@aecc.example.test', 'https://aecc.example.test?token=secret', 'https://aecc.example.test#secret']) {
    const result = output();
    assert.equal(await runCli(['status'], { apiUrl, trustedApiOrigin: 'https://aecc.example.test', ...result }), 2);
    assert.doesNotMatch(result.read().stderr, /secret/);
    assert.match(result.read().stderr, /must not contain/);
  }
});

test('successful API payloads redact credential echoes before output', async () => {
  const token = 'opaque-secret-value';
  const result = output();
  assert.equal(await runCli(['project', 'list', '--json'], { credentialProvider: { getBearerToken: async () => token },
    fetcher: (async () => new Response(JSON.stringify([{ name: token }]), { status: 200 })) as typeof fetch, ...result }), 0);
  assert.doesNotMatch(result.read().stdout, new RegExp(token));
  assert.match(result.read().stdout, /\[REDACTED\]/);
});


test('planning commands reject a missing project ID instead of treating the subcommand as the ID', async () => {
  let requests = 0;
  const result = output();
  const code = await runCli(['goal', 'tree', '--json'], {
    fetcher: (async () => { requests++; return new Response(JSON.stringify({ goals: [] }), { status: 200 }); }) as typeof fetch,
    ...result
  });
  assert.equal(code, 2);
  assert.equal(requests, 0);
  assert.equal(JSON.parse(result.read().stderr).error.code, 'USAGE');
});

test('planning commands accept the project ID as the third positional argument', async () => {
  const calls: string[] = [];
  const result = output();
  const code = await runCli(['goal', 'tree', 'project-42', '--json'], {
    fetcher: (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ goals: [] }), { status: 200 });
    }) as typeof fetch,
    ...result
  });
  assert.equal(code, 0);
  assert.deepEqual(calls, ['http://127.0.0.1:3000/api/v1/projects/project-42/goal-tree']);
});


test('repository add accepts the global --project option without a duplicate positional project ID', async () => {
  const calls: Array<{ path: string; method: string; body?: unknown }> = [];
  const result = output();
  const code = await runCli(['repository', 'add', '--project', 'p1', 'new/repo', '--json'], {
    credentialProvider: { getBearerToken: async () => 'credential' },
    fetcher: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      calls.push({ path, method: init?.method ?? 'GET', ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      const value = path === '/api/projects'
        ? [{ id: 'p1', name: 'One', repository: 'old/repo', statusLabels: {}, priorityLabels: {} }]
        : { id: 'p1', repository: 'new/repo' };
      return new Response(JSON.stringify(value), { status: 200 });
    }) as typeof fetch,
    ...result
  });
  assert.equal(code, 0);
  assert.deepEqual(calls.map(call => [call.path, call.method]), [
    ['/api/projects', 'GET'], ['/api/projects/p1', 'PUT']
  ]);
  assert.deepEqual(calls.at(-1)?.body, { id: 'p1', name: 'One', repository: 'new/repo', statusLabels: {}, priorityLabels: {} });
});
