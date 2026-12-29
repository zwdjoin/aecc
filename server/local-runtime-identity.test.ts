import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Request } from 'express';
import { CoreDatabase } from './core-database.js';
import { LocalRuntimeEnrollmentRepository, LocalRuntimeIdentityAdapter, localRuntimeIssuer } from './local-runtime-identity.js';
import type { AuthenticatedPrincipal } from './principal-contract.js';

const human: AuthenticatedPrincipal = Object.freeze({ id: 'human-runtime-owner', kind: 'human_user', issuer: 'test-host' });
function request(authorization?: string): Request {
  return { get: (name: string) => name.toLowerCase() === 'authorization' ? authorization : undefined } as unknown as Request;
}
function fixture(options: { human?: unknown; binding?: string | null; failStore?: boolean } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'aecc-local-runtime-'));
  const database = new CoreDatabase(join(directory, 'core.sqlite'));
  const repository = new LocalRuntimeEnrollmentRepository(database);
  let binding = options.binding === undefined ? 'trusted-process-binding-1' : options.binding;
  const stored = new Map<string, string>();
  const adapter = new LocalRuntimeIdentityAdapter(repository,
    { authenticateEnrollment: () => options.human === undefined ? human : options.human },
    { attestProcess: () => binding },
    { async storeCredential(input) { if (options.failStore) throw new Error('vault unavailable'); stored.set(input.runtimeId, input.token); },
      async getCredential(id) { return stored.get(id) ?? null; },
      async removeCredential(id) { stored.delete(id); } },
    () => new Date('2026-12-29T09:00:00.000Z'));
  return { directory, database, repository, adapter, stored, setBinding(value: string | null) { binding = value; } };
}

test('LocalRuntime credentials resolve only for the attested process and are never persisted in plaintext', async () => {
  const f = fixture();
  try {
    assert.equal(await f.adapter.resolvePrincipal(request()), null);
    const enrolled = await f.adapter.register(request(), '2026-12-30T09:00:00.000Z');
    const token = f.stored.get(enrolled.runtimeId)!;
    assert.deepEqual(enrolled.principal, { id: enrolled.runtimeId, kind: 'local_runtime', issuer: localRuntimeIssuer });
    assert.match(token, /^aer1\.[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(await f.adapter.resolvePrincipal(request(`Bearer ${token}`)), enrolled.principal);
    assert.equal(await f.adapter.retrieveCredential(request(), enrolled.runtimeId), token);
    assert.equal(JSON.stringify(enrolled).includes(token), false);
    const row = f.database.read(db => db.prepare('SELECT token_sha256, process_binding_sha256 FROM local_runtime_credentials WHERE runtime_id = ?')
      .get(enrolled.runtimeId) as { token_sha256: string; process_binding_sha256: string });
    assert.notEqual(row.token_sha256, token);
    assert.notEqual(row.process_binding_sha256, 'trusted-process-binding-1');
    assert.throws(() => f.database.transaction(db => db.prepare('UPDATE local_runtime_credentials SET process_binding_sha256 = ? WHERE runtime_id = ?')
      .run('c'.repeat(64), enrolled.runtimeId)), /immutable except for one revocation/);
    f.setBinding('different-process-binding');
    assert.equal(await f.adapter.resolvePrincipal(request(`Bearer ${token}`)), null);
    assert.equal(await f.adapter.retrieveCredential(request(), enrolled.runtimeId), null);
  } finally { f.database.close(); rmSync(f.directory, { recursive: true, force: true }); }
});

test('Runtime enrollment rejects untrusted human/process identities and invalid expiry', async () => {
  for (const badHuman of [null, { ...human, kind: 'agent' }, { ...human, admin: true }]) {
    const f = fixture({ human: badHuman });
    try { await assert.rejects(f.adapter.register(request(), '2026-12-30T09:00:00.000Z'), /Trusted HumanUser enrollment/); }
    finally { f.database.close(); rmSync(f.directory, { recursive: true, force: true }); }
  }
  const f = fixture({ binding: null });
  try {
    await assert.rejects(f.adapter.register(request(), '2026-12-30T09:00:00.000Z'), /process attestation/);
    await assert.rejects(f.adapter.register(request(), '2026-12-29T09:00:00Z'), /future UTC ISO timestamp/);
  } finally { f.database.close(); rmSync(f.directory, { recursive: true, force: true }); }
});

test('Runtime expiry and revocation fail closed on every later resolution', async () => {
  const f = fixture();
  try {
    const expired = await f.adapter.register(request(), '2026-12-29T09:00:01.000Z');
    const expiredAdapter = new LocalRuntimeIdentityAdapter(f.repository, { authenticateEnrollment: () => human },
      { attestProcess: () => 'trusted-process-binding-1' }, { storeCredential: async () => undefined,
        getCredential: async () => null, removeCredential: async () => undefined }, () => new Date(expired.expiresAt));
    assert.equal(await expiredAdapter.resolvePrincipal(request(`Bearer ${f.stored.get(expired.runtimeId)}`)), null);
    const active = await f.adapter.register(request(), '2026-12-30T09:00:00.000Z');
    const token = f.stored.get(active.runtimeId)!;
    assert.equal(await f.adapter.revokeRuntime(request(`Bearer ${token}`), active.runtimeId), true);
    assert.equal(await f.adapter.resolvePrincipal(request(`Bearer ${token}`)), null);
    assert.equal(f.repository.get(active.runtimeId)?.version, 2);
  } finally { f.database.close(); rmSync(f.directory, { recursive: true, force: true }); }
});

test('Only the enrolling human can revoke a runtime by host identity; vault failure revokes enrollment', async () => {
  const f = fixture();
  try {
    const owned = await f.adapter.register(request(), '2026-12-30T09:00:00.000Z');
    const stranger: AuthenticatedPrincipal = { id: 'other-human', kind: 'human_user', issuer: 'test-host' };
    const other = new LocalRuntimeIdentityAdapter(f.repository, { authenticateEnrollment: () => stranger },
      { attestProcess: () => 'trusted-process-binding-1' }, { storeCredential: async () => undefined,
        getCredential: async id => f.stored.get(id) ?? null, removeCredential: async id => { f.stored.delete(id); } });
    assert.equal(await other.retrieveCredential(request(), owned.runtimeId), null);
    assert.equal(await other.revokeRuntime(request(), owned.runtimeId), false);
    assert.equal(await f.adapter.revokeRuntime(request(), owned.runtimeId), true);
  } finally { f.database.close(); rmSync(f.directory, { recursive: true, force: true }); }
  const failed = fixture({ failStore: true });
  try {
    await assert.rejects(failed.adapter.register(request(), '2026-12-30T09:00:00.000Z'), /vault unavailable/);
    assert.equal(failed.database.read(db => (db.prepare('SELECT revoked_at FROM local_runtime_credentials').get() as { revoked_at: string | null }).revoked_at !== null), true);
  } finally { failed.database.close(); rmSync(failed.directory, { recursive: true, force: true }); }
});
