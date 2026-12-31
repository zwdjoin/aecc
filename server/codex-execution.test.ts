import test from 'node:test';
import assert from 'node:assert/strict';
import { executionMode, PrivateOutputCapture, CodexJsonStream, codexExecutionArgs, codexExecutionConfig, executeCodex } from './codex-execution.js';
import { runCli } from './cli.js';
import type { ExecutionRunRepository } from './execution-runs.js';

test('JSONL projection handles fragmented and combined messages without retaining content', () => {
  const events: string[] = [];
  const stream = new CodexJsonStream('0.180.0', snapshot => events.push(snapshot.event));
  const data = [
    { type: 'thread.started', thread_id: 'thread-1' },
    { type: 'turn.started' },
    { type: 'item.completed', item: { text: 'private content' } },
    { type: 'turn.completed', usage: { input_tokens: 20, output_tokens: 3 } }
  ].map(x => JSON.stringify(x)).join('\n');
  stream.push(data.slice(0, 17));
  stream.push(data.slice(17));
  stream.finish();
  assert.deepEqual(events, ['thread.started', 'turn.started', 'turn.completed']);
  assert.equal(stream.terminal, 'completed');
  assert.equal(stream.snapshot?.cliVersion, '0.180.0');
  assert.equal(stream.invalid, false);
  assert.ok(!JSON.stringify(stream.snapshot).includes('private content'));
});

test('invalid, duplicated and incomplete terminal events cannot imply success', () => {
  const broken = new CodexJsonStream('0.166.0');
  broken.push('not json\n');
  assert.equal(broken.invalid, true);
  const missing = new CodexJsonStream('0.166.0');
  missing.push('{"type":"thread.started","thread_id":"t"}\n{"type":"turn.completed"}\n');
  assert.equal(missing.terminal, null);
  const duplicate = new CodexJsonStream('0.166.0');
  duplicate.push(['{"type":"thread.started","thread_id":"t"}','{"type":"turn.started"}',
    '{"type":"turn.completed"}','{"type":"turn.completed"}',''].join('\n'));
  assert.equal(duplicate.invalid, true);
});

test('execution configuration and arguments fail closed', async () => {
  assert.throws(() => codexExecutionConfig({}));
  assert.throws(() => codexExecutionConfig({ AECC_CODEX_EXECUTABLE: '/bin/example', AECC_WORKSPACE_ROOT: '/work', AECC_CODEX_WORKSPACES: '{"x":"relative"}' }));
  assert.equal(executionMode('read-only'), 'read');
  assert.equal(executionMode('workspace-write'), 'write');
  for (const invalid of [['read-only'], ['workspace-write'], {}, null, 1]) assert.equal(executionMode(invalid), null);
  const args = codexExecutionArgs('/work/path with spaces');
  assert.equal(args.at(-2), '/work/path with spaces');
  assert.equal(args.at(-1), '-');
  assert.ok(args.includes('--ignore-user-config'));
  assert.equal(args[0], 'exec');
  assert.ok(!args.includes('-P'));
  const readOnly = codexExecutionArgs('/work', 'read');
  assert.ok(readOnly.some(arg => arg.includes('"."="read"')));
  assert.ok(!readOnly.some(arg => arg.includes('"."="write"')));

  await assert.rejects(executeCodex({ getRun: () => null } as unknown as ExecutionRunRepository,
    { executable: '/bin/none', workspaceRoot: '/work', workspaces: {} },
    { projectId: 'p', runId: 'r', expectedVersion: 1, prompt: 'test', timeoutMs: 1000,
      artifactDirectory: '/unused', repository: 'owner/repo', context: { actor: { type: 'principal', id: 'user' }, correlationId: 'c' } }), /missing, stale/);
});

test('CLI requires explicit confirmation before requesting execution', async () => {
  let called = false;
  const output = { write: () => true };
  const code = await runCli(['run', 'execute', 'run', '--project', 'p'], {
    localRequest: async () => { called = true; }, stdout: output, stderr: output
  });
  assert.equal(code, 2);
  assert.equal(called, false);
});

test('repository Git helpers are rejected before workspace inspection', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const root = mkdtempSync(join(process.cwd(), '.provider-test-'));
  const main = join(root, 'main'), workspace = join(root, 'workspace');
  const git = (...args: string[]) => execFileSync('/usr/bin/git', args, { stdio: 'pipe' });
  try {
    mkdirSync(main);
    git('init', '-b', 'main', main);
    git('-C', main, 'config', 'user.name', 'Test');
    git('-C', main, 'config', 'user.email', 'test@example.invalid');
    writeFileSync(join(main, 'README.md'), 'fixture');
    git('-C', main, 'add', 'README.md');
    git('-C', main, '-c', 'commit.gpgsign=false', 'commit', '-m', 'fixture');
    git('-C', main, 'worktree', 'add', '-b', 'fixture', workspace);
    git('-C', main, 'config', 'filter.untrusted.clean', 'false');
    const repo = {
      getRun: () => ({ id: 'run', planId: 'plan', aggregateVersion: 1, status: 'created' }),
      getPlan: () => ({ snapshot: { execution: { providerRef: 'codex', workspaceRef: 'fixture' },
        permissions: { mode: 'workspace-write' }, budget: { timeoutMs: 1000 }, source: { baseSha: 'a'.repeat(40) } } })
    } as unknown as ExecutionRunRepository;
    await assert.rejects(executeCodex(repo, { executable: '/bin/none', workspaceRoot: root, workspaces: { fixture: workspace } },
      { projectId: 'p', runId: 'run', expectedVersion: 1, prompt: 'fixture', timeoutMs: 1000,
        artifactDirectory: '/unused', repository: 'owner/repo', context: { actor: { type: 'principal', id: 'user' }, correlationId: 'c' } }), /Unsupported local Git configuration/);
    git('-C', main, 'config', '--unset', 'filter.untrusted.clean');
    const sha = git('-C', main, 'rev-parse', 'HEAD').toString().trim();
    git('-C', workspace, 'update-index', '--add', '--cacheinfo', '160000,' + sha + ',nested');
    await assert.rejects(executeCodex(repo, { executable: '/bin/none', workspaceRoot: root, workspaces: { fixture: workspace } },
      { projectId: 'p', runId: 'run', expectedVersion: 1, prompt: 'fixture', timeoutMs: 1000,
        artifactDirectory: '/unused', repository: 'owner/repo', context: { actor: { type: 'principal', id: 'user' }, correlationId: 'c' } }), /Git submodules/);

  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('private output capture bounds stored bytes and preserves full stream digest', async () => {
  const { mkdtempSync, readFileSync, statSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { createHash } = await import('node:crypto');
  const directory = mkdtempSync(join(process.cwd(), '.output-test-'));
  try {
    const capture = new PrivateOutputCapture();
    const bytes = Buffer.alloc(1_048_580, 65);
    capture.push(bytes.subarray(0, 10)); capture.push(bytes.subarray(10));
    const result = await capture.save(directory, 'attempt.stdout');
    assert.equal(result.bytes, bytes.length);
    assert.equal(result.storedBytes, 1_048_576);
    assert.equal(result.truncated, true);
    assert.equal(result.sha256, createHash('sha256').update(bytes).digest('hex'));
    const file = join(directory, result.name);
    assert.equal(statSync(file).mode & 0o077, 0);
    assert.equal(result.storedSha256, createHash('sha256').update(readFileSync(file)).digest('hex'));
    await assert.rejects(new PrivateOutputCapture().save(directory, 'attempt.stdout'));
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('global home config is ignored while workspace and ancestor configs are rejected', async () => {
  const { assertNoWorkspaceCodexConfig } = await import('./codex-execution.js');
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = mkdtempSync(join(process.cwd(), '.config-test-'));
  const home=join(root,'home'), workspace=join(home,'project','workspace');
  try {
    mkdirSync(join(home,'.codex'),{recursive:true});
    mkdirSync(workspace,{recursive:true});
    writeFileSync(join(home,'.codex','config.toml'),'# global fixture');
    await assertNoWorkspaceCodexConfig(workspace,home);
    mkdirSync(join(home,'project','.codex'));
    writeFileSync(join(home,'project','.codex','config.toml'),'# project fixture');
    await assert.rejects(assertNoWorkspaceCodexConfig(workspace,home),/configuration is forbidden/);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
