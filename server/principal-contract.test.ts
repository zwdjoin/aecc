import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAuthenticatedPrincipal, principalKinds } from './principal-contract.js';

test('Principal kinds remain distinct and resolver values are copied into immutable references', () => {
  assert.deepEqual(principalKinds, ['human_user', 'local_runtime', 'remote_runtime', 'agent', 'service']);
  for (const kind of principalKinds) {
    const source = { id: `id-${kind}`, kind, issuer: 'aecc.test' };
    const principal = parseAuthenticatedPrincipal(source);
    assert.deepEqual(principal, source);
    assert.ok(Object.isFrozen(principal));
    source.id = 'caller-mutated';
    assert.equal(principal?.id, `id-${kind}`);
  }
});

test('Principal contract rejects malformed identities, caller claims and unknown kinds', () => {
  assert.equal(parseAuthenticatedPrincipal(null), null);
  assert.equal(parseAuthenticatedPrincipal({ id: 'p', kind: 'human_user' }), null);
  assert.equal(parseAuthenticatedPrincipal({ id: 'p', kind: 'human_user', issuer: 'test', role: 'admin' }), null);
  assert.equal(parseAuthenticatedPrincipal({ id: 'p', kind: 'browser', issuer: 'test' }), null);
  assert.equal(parseAuthenticatedPrincipal({ id: ' p', kind: 'human_user', issuer: 'test' }), null);
  assert.equal(parseAuthenticatedPrincipal({ id: 'p', kind: 'human_user', issuer: ' ' }), null);
});
