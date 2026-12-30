import test from 'node:test';
import assert from 'node:assert/strict';
import { probeCodexCli } from './codex-version.js';

test('Codex CLI version probe maps an exact historical CLI version to its evidence snapshot', async () => {
  let invocation: { file: string; args: string[]; options: { timeout: number; maxBuffer: number; encoding: 'utf8'; windowsHide: boolean } } | undefined;
  const probe = await probeCodexCli({ execute: async (file, args, options) => {
    invocation = { file, args, options };
    return { stdout: 'codex-cli 0.166.0\n' };
  } });
  assert.deepEqual(invocation, {
    file: 'codex', args: ['--version'], options: { timeout: 3_000, maxBuffer: 2_048, encoding: 'utf8', windowsHide: true }
  });
  assert.equal(probe.installed, true);
  assert.equal(probe.version, '0.166.0');
  assert.equal(probe.capabilities.capabilities.start.state, 'supported');
  assert.equal(probe.executionAttempted, false);
  assert.equal(probe.authenticationUsed, false);
});

test('unverified CLI alpha version stays unknown for CLI JSON capabilities', async () => {
  const probe = await probeCodexCli({ execute: async () => ({ stdout: 'codex-cli 0.172.0-alpha.2\n' }) });
  assert.equal(probe.version, '0.172.0-alpha.2');
  assert.equal(probe.capabilities.compatibility, 'unverified');
  assert.equal(probe.capabilities.capabilities.start.state, 'unknown');
  assert.equal(probe.capabilities.capabilities.events.state, 'unknown');
});

test('missing executable is reported without leaking process diagnostics', async () => {
  const probe = await probeCodexCli({ execute: async () => { throw Object.assign(new Error('secret path'), { code: 'ENOENT' }); } });
  assert.equal(probe.installed, false);
  assert.equal(probe.failure, 'not_found');
  assert.equal(probe.capabilities.capabilities.start.state, 'not_configured');
  assert.equal(JSON.stringify(probe).includes('secret path'), false);
});

test('timeout, nonzero exit and malformed version are explicit failures without stderr exposure', async () => {
  const timeout = await probeCodexCli({ execute: async () => { throw Object.assign(new Error('private output'), { killed: true }); } });
  assert.equal(timeout.failure, 'timeout');
  assert.equal(timeout.installed, true);
  const failed = await probeCodexCli({ execute: async () => { throw Object.assign(new Error('private output'), { code: 1, stderr: 'secret' }); } });
  assert.equal(failed.failure, 'exit_failure');
  const malformed = await probeCodexCli({ execute: async () => ({ stdout: 'codex-cli 0.166.0\nsecret trailing text' }) });
  assert.equal(malformed.failure, 'unrecognized_output');
  assert.equal(malformed.version, null);
  assert.equal([timeout, failed, malformed].map(value => JSON.stringify(value)).join('').includes('secret'), false);
});
