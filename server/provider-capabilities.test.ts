import test from 'node:test';
import assert from 'node:assert/strict';
import { codexCapabilitySnapshot, type ProviderOperation } from './provider-capabilities.js';

const state = (transport: 'codex-app-server' | 'codex-cli-json', version: string | null, operation: ProviderOperation) =>
  codexCapabilitySnapshot({ transport, configured: true, protocolVersion: version }).capabilities[operation].state;

test('unconfigured transports report not configured instead of unsupported or verified', () => {
  for (const transport of ['codex-app-server', 'codex-cli-json'] as const) {
    const snapshot = codexCapabilitySnapshot({ transport, configured: false, protocolVersion: null });
    assert.equal(snapshot.compatibility, 'not_configured');
    assert.ok(Object.values(snapshot.capabilities).every(capability => capability.state === 'not_configured'));
  }
});

test('configured transport without an observed version keeps every operation unknown', () => {
  const snapshot = codexCapabilitySnapshot({ transport: 'codex-app-server', configured: true, protocolVersion: null });
  assert.equal(snapshot.compatibility, 'unverified');
  assert.ok(Object.values(snapshot.capabilities).every(capability => capability.state === 'unknown'));
});

test('Codex App Server 0.166 snapshot is partial and distinguishes observation from controls', () => {
  assert.equal(state('codex-app-server', '0.166.0', 'probe'), 'supported');
  assert.equal(state('codex-app-server', '0.166.0', 'events'), 'supported');
  assert.equal(state('codex-app-server', '0.166.0', 'reconcile'), 'supported');
  assert.equal(state('codex-app-server', '0.166.0', 'start'), 'unsupported');
  assert.equal(state('codex-app-server', '0.166.0', 'attach'), 'unsupported');
  assert.equal(state('codex-app-server', '0.166.0', 'cancel'), 'unsupported');
  assert.equal(state('codex-app-server', '0.166.0', 'result'), 'unknown');
  assert.equal(state('codex-app-server', '0.166.0', 'tokenUsage'), 'unknown');
});

test('Codex CLI JSON 0.166 reports its real start/event/usage scope without claiming resume or full results', () => {
  assert.equal(state('codex-cli-json', '0.166.0', 'probe'), 'supported');
  assert.equal(state('codex-cli-json', '0.166.0', 'start'), 'supported');
  assert.equal(state('codex-cli-json', '0.166.0', 'events'), 'supported');
  assert.equal(state('codex-cli-json', '0.166.0', 'tokenUsage'), 'supported');
  assert.equal(state('codex-cli-json', '0.166.0', 'attach'), 'unsupported');
  assert.equal(state('codex-cli-json', '0.166.0', 'cancel'), 'unsupported');
  assert.equal(state('codex-cli-json', '0.166.0', 'result'), 'unknown');
  assert.equal(state('codex-cli-json', '0.166.0', 'reconcile'), 'unknown');
  assert.equal(state('codex-cli-json', '0.166.0', 'resume'), 'unsupported');
});

test('Codex 0.172 alpha only marks the observed app-server metadata probe supported', () => {
  const snapshot = codexCapabilitySnapshot({ transport: 'codex-app-server', configured: true, protocolVersion: '0.172.0-alpha.2' });
  assert.equal(snapshot.compatibility, 'partial');
  assert.equal(snapshot.capabilities.probe.state, 'supported');
  for (const operation of ['start', 'attach', 'events', 'cancel', 'result', 'reconcile', 'resume', 'tokenUsage'] as const) {
    assert.equal(snapshot.capabilities[operation].state, 'unknown');
  }
  assert.match(snapshot.capabilities.start.detail, /缺少/);
});

test('unknown versions fail closed for every operation on either transport', () => {
  for (const transport of ['codex-app-server', 'codex-cli-json'] as const) {
    const snapshot = codexCapabilitySnapshot({ transport, configured: true, protocolVersion: '0.177.4' });
    assert.equal(snapshot.compatibility, 'unverified');
    assert.ok(Object.values(snapshot.capabilities).every(capability => capability.state === 'unknown'));
  }
});
