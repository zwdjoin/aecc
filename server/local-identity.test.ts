import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Request } from 'express';
import { CoreDatabase } from './core-database.js';
import { localIdentityIssuer, LocalIdentityAdapter, LocalIdentityCredentialRepository, type LocalCredentialVault } from './local-identity.js';
import type { AuthenticatedPrincipal } from './principal-contract.js';

const fixtureNow = () => new Date('2026-12-29T07:00:00.000Z');

const human: AuthenticatedPrincipal = Object.freeze({ id: 'human-17', kind: 'human_user', issuer: localIdentityIssuer });

function request(authorization?: string): Request {
  return { get: (name: string) => name.toLowerCase() === 'authorization' ? authorization : undefined } as unknown as Request;
}

function fixture(options: { enrollment?: unknown; failStore?: boolean } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'aecc-local-identity-'));
  const database = new CoreDatabase(join(directory, 'core.sqlite'));
  const repository = new LocalIdentityCredentialRepository(database);
  const stored = new Map<string, string>();
  const removed: string[] = [];
  const vault: LocalCredentialVault = {
    async storeCredential(input) {
      if (options.failStore) throw new Error('vault unavailable');
      stored.set(input.credentialId, input.token);
    },
    async getCredential(id) { return stored.get(id) ?? null; },
    async removeCredential(id) { removed.push(id); stored.delete(id); }
  };
  const adapter = new LocalIdentityAdapter(repository, {
    authenticateEnrollment: () => Object.hasOwn(options, 'enrollment') ? options.enrollment : human
  }, vault, fixtureNow);
  return { directory, database, repository, adapter, stored, removed, vault };
}

test('local credentials resolve only server-issued opaque bearer tokens and never persist the secret', async () => {
  const f = fixture();
  try {
    assert.equal(f.adapter.resolvePrincipal(request()), null);
    assert.equal(f.adapter.resolvePrincipal(request('Bearer aec1.not-a-token')), null);
    assert.equal(f.adapter.resolvePrincipal(request('Bearer aec1.' + 'A'.repeat(43))), null);
    const issued = await f.adapter.issueCredential(request(), '2026-12-30T07:00:00.000Z');
    assert.equal(f.stored.size, 1);
    assert.equal(JSON.stringify(issued).includes('token'), false);
    const token = await f.adapter.retrieveCredential(request(), issued.id);
    assert.ok(token);
    assert.match(token, /^aec1\.[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(f.adapter.resolvePrincipal(request(`Bearer ${token}`)), human);
    assert.equal(JSON.stringify(f.repository.get(issued.id)).includes(token), false);
    const storedHash = f.database.read(db => db.prepare('SELECT token_sha256 FROM local_identity_credentials WHERE id = ?').get(issued.id) as { token_sha256: string });
    assert.notEqual(storedHash.token_sha256, token);
  } finally {
    f.database.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test('local enrollment rejects forged, non-human, and foreign-issuer principal data', async () => {
  for (const enrollment of [
    { id: 'human-17', kind: 'human_user', issuer: localIdentityIssuer, permissions: ['*'] },
    { id: 'runtime-1', kind: 'local_runtime', issuer: localIdentityIssuer },
    { id: 'human-17', kind: 'human_user', issuer: 'external' },
    null
  ]) {
    const f = fixture({ enrollment });
    try { await assert.rejects(f.adapter.issueCredential(request(), '2026-12-30T07:00:00.000Z'), /Trusted local HumanUser enrollment/); }
    finally { f.database.close(); rmSync(f.directory, { recursive: true, force: true }); }
  }
});

test('expiration is validated and an expired credential is rejected at request time', async () => {
  const f = fixture();
  try {
    await assert.rejects(f.adapter.issueCredential(request(), '2026-12-29T06:59:59.000Z'), /future UTC ISO timestamp/);
    await assert.rejects(f.adapter.issueCredential(request(), '2026-12-30T07:00:00Z'), /future UTC ISO timestamp/);
    const expiresAt = '2026-12-29T07:00:01.000Z';
    const issued = await f.adapter.issueCredential(request(), expiresAt);
    const token = f.stored.get(issued.id)!;
    assert.deepEqual(f.adapter.resolvePrincipal(request(`Bearer ${token}`)), human);
    const expired = new LocalIdentityAdapter(f.repository, { authenticateEnrollment: () => human }, {
      storeCredential: async () => undefined, getCredential: async () => null, removeCredential: async () => undefined
    }, () => new Date(expiresAt));
    assert.equal(expired.resolvePrincipal(request(`Bearer ${token}`)), null);
  } finally {
    f.database.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test('revocation takes effect on the next resolve and cannot revoke another principal credential', async () => {
  const f = fixture();
  try {
    const issued = await f.adapter.issueCredential(request(), '2026-12-30T07:00:00.000Z');
    const token = f.stored.get(issued.id)!;
    const other: AuthenticatedPrincipal = Object.freeze({ id: 'human-18', kind: 'human_user', issuer: localIdentityIssuer });
    const otherAdapter = new LocalIdentityAdapter(f.repository, { authenticateEnrollment: () => other }, f.vault, fixtureNow);
    const otherCredential = await otherAdapter.issueCredential(request(), '2026-12-30T07:00:00.000Z');
    const otherToken = f.stored.get(otherCredential.id)!;
    assert.equal(await f.adapter.retrieveCredential(request(), otherCredential.id), null);
    assert.equal(await f.adapter.revokeCredential(request(`Bearer ${otherToken}`), issued.id), false);
    assert.deepEqual(f.adapter.resolvePrincipal(request(`Bearer ${token}`)), human);
    assert.equal(await f.adapter.revokeCredential(request(`Bearer ${token}`), issued.id), true);
    assert.equal(f.adapter.resolvePrincipal(request(`Bearer ${token}`)), null);
    assert.equal(f.removed.includes(issued.id), true);
    assert.equal(f.repository.get(issued.id)?.version, 2);
  } finally {
    f.database.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test('vault failure leaves the credential revoked and removes any partial vault entry', async () => {
  const f = fixture({ failStore: true });
  try {
    await assert.rejects(f.adapter.issueCredential(request(), '2026-12-30T07:00:00.000Z'), /vault unavailable/);
    const rows = f.database.read(db => db.prepare('SELECT revoked_at FROM local_identity_credentials').all() as Array<{ revoked_at: string | null }>);
    assert.equal(rows.length, 1);
    assert.ok(rows[0].revoked_at);
    assert.equal(f.stored.size, 0);
    assert.equal(f.removed.length, 1);
  } finally {
    f.database.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});
