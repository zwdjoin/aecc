import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { CoreDatabase } from './core-database.js';
import { parseAuthenticatedPrincipal, type AuthenticatedPrincipal } from './principal-contract.js';

export const localIdentityIssuer = 'aecc-local';

export interface LocalHumanIdentityProvider {
  /** Must derive this binding from a trusted host authentication boundary, never request fields. */
  authenticateEnrollment(request: Request): Promise<unknown> | unknown;
}

export interface LocalCredentialVault {
  /** Implementations must store the opaque secret in a host-approved secure store. */
  storeCredential(input: { credentialId: string; principalId: string; token: string }): Promise<void>;
  /** Retrieval is limited to the trusted host adapter path; never expose it as an unauthenticated HTTP operation. */
  getCredential(credentialId: string): Promise<string | null>;
  removeCredential(credentialId: string): Promise<void>;
}

export interface LocalIdentityCredential {
  readonly id: string;
  readonly principalId: string;
  readonly issuer: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
  readonly createdAt: string;
  readonly version: number;
}

interface CredentialRow {
  id: string;
  principal_id: string;
  issuer: string;
  token_sha256: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  version: number;
}

function record(row: CredentialRow): LocalIdentityCredential {
  return Object.freeze({ id: row.id, principalId: row.principal_id, issuer: row.issuer,
    expiresAt: row.expires_at, revokedAt: row.revoked_at, createdAt: row.created_at, version: row.version });
}

function validUtc(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString() === value;
}

function tokenDigest(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export class LocalIdentityCredentialRepository {
  constructor(private readonly database: CoreDatabase) {}

  create(input: { id: string; principalId: string; issuer: string; tokenSha256: string; expiresAt: string; createdAt: string }): LocalIdentityCredential {
    this.database.transaction(db => db.prepare(`INSERT INTO local_identity_credentials
      (id, principal_id, issuer, token_sha256, expires_at, revoked_at, created_at, version)
      VALUES (?, ?, ?, ?, ?, NULL, ?, 1)`).run(input.id, input.principalId, input.issuer, input.tokenSha256, input.expiresAt, input.createdAt));
    return this.get(input.id)!;
  }

  findActiveByTokenDigest(digest: string, now: string): LocalIdentityCredential | null {
    const row = this.database.read(db => db.prepare(`SELECT id, principal_id, issuer, token_sha256, expires_at, revoked_at, created_at, version
      FROM local_identity_credentials WHERE token_sha256 = ? AND revoked_at IS NULL AND expires_at > ?`).get(digest, now) as CredentialRow | undefined);
    return row ? record(row) : null;
  }

  get(id: string): LocalIdentityCredential | null {
    const row = this.database.read(db => db.prepare(`SELECT id, principal_id, issuer, token_sha256, expires_at, revoked_at, created_at, version
      FROM local_identity_credentials WHERE id = ?`).get(id) as CredentialRow | undefined);
    return row ? record(row) : null;
  }

  findActiveById(id: string, principalId: string, now: string): LocalIdentityCredential | null {
    const row = this.database.read(db => db.prepare(`SELECT id, principal_id, issuer, token_sha256, expires_at, revoked_at, created_at, version
      FROM local_identity_credentials WHERE id = ? AND principal_id = ? AND revoked_at IS NULL AND expires_at > ?`)
      .get(id, principalId, now) as CredentialRow | undefined);
    return row ? record(row) : null;
  }

  revoke(id: string, principalId: string, now: string): LocalIdentityCredential | null {
    this.database.transaction(db => db.prepare(`UPDATE local_identity_credentials
      SET revoked_at = ?, version = version + 1 WHERE id = ? AND principal_id = ? AND revoked_at IS NULL`)
      .run(now, id, principalId));
    const current = this.get(id);
    return current?.principalId === principalId ? current : null;
  }
}

/**
 * A production-capable, provider-neutral Local HumanUser credential adapter.
 * It requires trusted host enrollment and an injected host credential vault;
 * it is not wired into the default HTTP app until those adapters are configured.
 */
export class LocalIdentityAdapter {
  constructor(
    private readonly credentials: LocalIdentityCredentialRepository,
    private readonly humanIdentity: LocalHumanIdentityProvider,
    private readonly vault: LocalCredentialVault,
    private readonly now: () => Date = () => new Date()
  ) {}

  async issueCredential(request: Request, expiresAt: string): Promise<LocalIdentityCredential> {
    const current = this.now().toISOString();
    if (!validUtc(expiresAt) || expiresAt <= current) throw new Error('Credential expiration must be a future UTC ISO timestamp');
    const principal = parseAuthenticatedPrincipal(await this.humanIdentity.authenticateEnrollment(request));
    if (!principal || principal.kind !== 'human_user' || principal.issuer !== localIdentityIssuer) {
      throw new Error('Trusted local HumanUser enrollment is required');
    }
    const id = randomUUID();
    const token = `aec1.${randomBytes(32).toString('base64url')}`;
    const created = this.credentials.create({ id, principalId: principal.id, issuer: principal.issuer,
      tokenSha256: tokenDigest(token), expiresAt, createdAt: current });
    try {
      await this.vault.storeCredential({ credentialId: id, principalId: principal.id, token });
    } catch (error) {
      this.credentials.revoke(id, principal.id, this.now().toISOString());
      await this.vault.removeCredential(id).catch(() => undefined);
      throw error;
    }
    return created;
  }

  /** Return the initial secret only through the trusted host identity boundary. */
  async retrieveCredential(request: Request, credentialId: string): Promise<string | null> {
    const principal = parseAuthenticatedPrincipal(await this.humanIdentity.authenticateEnrollment(request));
    if (!principal || principal.kind !== 'human_user' || principal.issuer !== localIdentityIssuer) return null;
    const credential = this.credentials.findActiveById(credentialId, principal.id, this.now().toISOString());
    return credential ? this.vault.getCredential(credential.id) : null;
  }

  resolvePrincipal(request: Request): AuthenticatedPrincipal | null {
    const authorization = request.get('authorization');
    if (!authorization || !/^Bearer aec1\.[A-Za-z0-9_-]{43}$/.test(authorization)) return null;
    const credential = this.credentials.findActiveByTokenDigest(tokenDigest(authorization.slice('Bearer '.length)), this.now().toISOString());
    if (!credential) return null;
    return parseAuthenticatedPrincipal({ id: credential.principalId, kind: 'human_user', issuer: credential.issuer });
  }

  async revokeCredential(request: Request, credentialId: string): Promise<boolean> {
    const principal = this.resolvePrincipal(request);
    if (!principal || principal.kind !== 'human_user' || principal.issuer !== localIdentityIssuer) return false;
    const credential = this.credentials.revoke(credentialId, principal.id, this.now().toISOString());
    if (!credential) return false;
    await this.vault.removeCredential(credential.id);
    return true;
  }

  /** Roll back a newly issued credential before its Bearer token is returned. */
  async revokeCredentialForTrustedHost(request: Request, credentialId: string): Promise<boolean> {
    const principal = parseAuthenticatedPrincipal(await this.humanIdentity.authenticateEnrollment(request));
    if (!principal || principal.kind !== 'human_user' || principal.issuer !== localIdentityIssuer) return false;
    const credential = this.credentials.revoke(credentialId, principal.id, this.now().toISOString());
    if (!credential) return false;
    await this.vault.removeCredential(credential.id);
    return true;
  }
}
