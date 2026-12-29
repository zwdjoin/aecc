/** Provider-neutral identity values. This module does not authenticate requests. */
export const principalKinds = ['human_user', 'local_runtime', 'remote_runtime', 'agent', 'service'] as const;
export type PrincipalKind = typeof principalKinds[number];

export interface AuthenticatedPrincipal {
  readonly id: string;
  readonly kind: PrincipalKind;
  /** Server-owned trust-domain identifier; never a client-supplied credential or role. */
  readonly issuer: string;
}

const kinds = new Set<string>(principalKinds);

/** Copy and freeze only the minimal identity returned by a trusted resolver. */
export function parseAuthenticatedPrincipal(value: unknown): AuthenticatedPrincipal | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const keys = Object.keys(candidate).sort();
  if (keys.length !== 3 || keys[0] !== 'id' || keys[1] !== 'issuer' || keys[2] !== 'kind') return null;
  if (typeof candidate.id !== 'string' || candidate.id.length < 1 || candidate.id.length > 200 || candidate.id.trim() !== candidate.id) return null;
  if (typeof candidate.issuer !== 'string' || candidate.issuer.length < 1 || candidate.issuer.length > 128 || candidate.issuer.trim() !== candidate.issuer) return null;
  if (typeof candidate.kind !== 'string' || !kinds.has(candidate.kind)) return null;
  return Object.freeze({ id: candidate.id, kind: candidate.kind as PrincipalKind, issuer: candidate.issuer });
}
