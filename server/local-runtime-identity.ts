import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { CoreDatabase } from './core-database.js';
import { parseAuthenticatedPrincipal, type AuthenticatedPrincipal } from './principal-contract.js';

export const localRuntimeIssuer = 'aecc-local-runtime';

export interface LocalRuntimeEnrollmentProvider {
  /** Must derive the enrolling HumanUser from a trusted host boundary, never request fields. */
  authenticateEnrollment(request: Request): Promise<unknown> | unknown;
}

export interface LocalRuntimeProcessAttestor {
  /** Must derive a stable, non-client-controlled process binding from the host IPC/session boundary. */
  attestProcess(request: Request): Promise<string | null> | string | null;
}

export interface LocalRuntimeCredentialVault {
  storeCredential(input: { runtimeId: string; token: string }): Promise<void>;
  getCredential(runtimeId: string): Promise<string | null>;
  removeCredential(runtimeId: string): Promise<void>;
}

export interface LocalRuntimeEnrollment {
  readonly runtimeId: string;
  readonly principal: AuthenticatedPrincipal;
  readonly enrolledBy: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
  readonly createdAt: string;
  readonly version: number;
}

interface RuntimeRow {
  runtime_id: string;
  issuer: string;
  token_sha256: string;
  process_binding_sha256: string;
  enrolled_by: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  version: number;
}

function tokenHash(token: string): string { return createHash('sha256').update(token, 'utf8').digest('hex'); }
function bindingHash(binding: string): string { return createHash('sha256').update(binding, 'utf8').digest('hex'); }
function validUtc(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString() === value;
}
function map(row: RuntimeRow): LocalRuntimeEnrollment {
  return Object.freeze({ runtimeId: row.runtime_id,
    principal: Object.freeze({ id: row.runtime_id, kind: 'local_runtime', issuer: row.issuer }),
    enrolledBy: row.enrolled_by, expiresAt: row.expires_at, revokedAt: row.revoked_at,
    createdAt: row.created_at, version: row.version });
}

export class LocalRuntimeEnrollmentRepository {
  constructor(private readonly core: CoreDatabase) {}

  create(input: { runtimeId: string; issuer: string; tokenHash: string; bindingHash: string; enrolledBy: string; expiresAt: string; createdAt: string }): LocalRuntimeEnrollment {
    this.core.transaction(db => db.prepare(`INSERT INTO local_runtime_credentials
      (runtime_id, issuer, token_sha256, process_binding_sha256, enrolled_by, expires_at, revoked_at, created_at, version)
      VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 1)`).run(input.runtimeId, input.issuer, input.tokenHash,
      input.bindingHash, input.enrolledBy, input.expiresAt, input.createdAt));
    return this.get(input.runtimeId)!;
  }

  get(runtimeId: string): LocalRuntimeEnrollment | null {
    const row = this.core.read(db => db.prepare(`SELECT runtime_id, issuer, token_sha256, process_binding_sha256,
      enrolled_by, expires_at, revoked_at, created_at, version FROM local_runtime_credentials WHERE runtime_id = ?`)
      .get(runtimeId) as RuntimeRow | undefined);
    return row ? map(row) : null;
  }

  findActive(tokenDigest: string, processDigest: string, now: string): LocalRuntimeEnrollment | null {
    const row = this.core.read(db => db.prepare(`SELECT runtime_id, issuer, token_sha256, process_binding_sha256,
      enrolled_by, expires_at, revoked_at, created_at, version FROM local_runtime_credentials
      WHERE token_sha256 = ? AND process_binding_sha256 = ? AND revoked_at IS NULL AND expires_at > ?`)
      .get(tokenDigest, processDigest, now) as RuntimeRow | undefined);
    return row ? map(row) : null;
  }

  matchesBinding(runtimeId: string, digest: string): boolean {
    return this.core.read(db => Boolean(db.prepare('SELECT 1 FROM local_runtime_credentials WHERE runtime_id = ? AND process_binding_sha256 = ?')
      .get(runtimeId, digest)));
  }

  revoke(runtimeId: string, now: string): LocalRuntimeEnrollment | null {
    this.core.transaction(db => db.prepare(`UPDATE local_runtime_credentials SET revoked_at = ?, version = version + 1
      WHERE runtime_id = ? AND revoked_at IS NULL`).run(now, runtimeId));
    return this.get(runtimeId);
  }
}

/** Provider-neutral LocalRuntime adapter. Trusted host process attestation and a host secure vault are required. */
export class LocalRuntimeIdentityAdapter {
  constructor(private readonly enrollments: LocalRuntimeEnrollmentRepository,
    private readonly humanProvider: LocalRuntimeEnrollmentProvider,
    private readonly processAttestor: LocalRuntimeProcessAttestor,
    private readonly vault: LocalRuntimeCredentialVault,
    private readonly now: () => Date = () => new Date()) {}

  async register(request: Request, expiresAt: string): Promise<LocalRuntimeEnrollment> {
    const now = this.now().toISOString();
    if (!validUtc(expiresAt) || expiresAt <= now) throw new Error('Runtime expiration must be a future UTC ISO timestamp');
    const human = parseAuthenticatedPrincipal(await this.humanProvider.authenticateEnrollment(request));
    if (!human || human.kind !== 'human_user') throw new Error('Trusted HumanUser enrollment is required');
    const binding = await this.processAttestor.attestProcess(request);
    if (typeof binding !== 'string' || binding.trim().length < 1 || binding.trim().length > 512) {
      throw new Error('Trusted LocalRuntime process attestation is required');
    }
    const runtimeId = randomUUID();
    const token = `aer1.${randomBytes(32).toString('base64url')}`;
    const enrollment = this.enrollments.create({ runtimeId, issuer: localRuntimeIssuer, tokenHash: tokenHash(token),
      bindingHash: bindingHash(binding), enrolledBy: human.id, expiresAt, createdAt: now });
    try {
      await this.vault.storeCredential({ runtimeId, token });
    } catch (error) {
      this.enrollments.revoke(runtimeId, this.now().toISOString());
      await this.vault.removeCredential(runtimeId).catch(() => undefined);
      throw error;
    }
    return enrollment;
  }

  async retrieveCredential(request: Request, runtimeId: string): Promise<string | null> {
    const human = parseAuthenticatedPrincipal(await this.humanProvider.authenticateEnrollment(request));
    if (!human || human.kind !== 'human_user') return null;
    const enrollment = this.enrollments.get(runtimeId);
    if (!enrollment || enrollment.enrolledBy !== human.id || enrollment.revokedAt || enrollment.expiresAt <= this.now().toISOString()) return null;
    const binding = await this.processAttestor.attestProcess(request);
    if (!binding || !this.enrollments.matchesBinding(runtimeId, bindingHash(binding))) return null;
    return this.vault.getCredential(runtimeId);
  }

  async resolvePrincipal(request: Request): Promise<AuthenticatedPrincipal | null> {
    const authorization = request.get('authorization');
    if (!authorization || !/^Bearer aer1\.[A-Za-z0-9_-]{43}$/.test(authorization)) return null;
    const binding = await this.processAttestor.attestProcess(request);
    if (!binding) return null;
    const enrollment = this.enrollments.findActive(tokenHash(authorization.slice('Bearer '.length)), bindingHash(binding), this.now().toISOString());
    return enrollment?.principal ?? null;
  }

  async revokeRuntime(request: Request, runtimeId: string): Promise<boolean> {
    const principal = await this.resolvePrincipal(request);
    const human = principal ? null : parseAuthenticatedPrincipal(await this.humanProvider.authenticateEnrollment(request));
    const enrollment = this.enrollments.get(runtimeId);
    if (!enrollment || (principal?.id !== runtimeId && (!human || human.kind !== 'human_user' || human.id !== enrollment.enrolledBy))) return false;
    if (enrollment.revokedAt) return true;
    this.enrollments.revoke(runtimeId, this.now().toISOString());
    await this.vault.removeCredential(runtimeId);
    return true;
  }

}
