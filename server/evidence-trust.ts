// Internal, single-use capabilities. No request payload can manufacture one.
export interface EvidenceProof {
  projectId: string;
  evidenceId: string;
  version: number;
  contentHash: string;
  kind: 'provider' | 'human';
  verifierId: string;
  scope: string;
  basis: string;
}
const issued = new WeakSet<object>();
export function issueEvidenceProof(proof: EvidenceProof): EvidenceProof {
  const token = Object.freeze({ ...proof });
  issued.add(token);
  return token;
}
export function consumeEvidenceProof(proof: EvidenceProof | undefined, projectId: string, evidenceId: string,
  version: number, contentHash: string, verifierId: string): EvidenceProof {
  if (!proof || !issued.has(proof) || proof.projectId !== projectId || proof.evidenceId !== evidenceId ||
      proof.version !== version || proof.contentHash !== contentHash || proof.verifierId !== verifierId) {
    throw new Error('Trusted Evidence verification is required');
  }
  issued.delete(proof);
  return proof;
}

// Each SQLite connection rejects direct attestation INSERTs unless the registry
// is currently persisting a consumed proof. External connections lack this function.
import type Database from 'better-sqlite3';
const writing = new WeakSet<Database.Database>();
export function installEvidenceWriteGuard(db: Database.Database): void {
  db.function('aecc_evidence_attestation_write_allowed', () => writing.has(db) ? 1 : 0);
}
export function persistEvidenceAttestation<T>(db: Database.Database, write: () => T): T {
  if (writing.has(db)) throw new Error('Nested Evidence attestation write is invalid');
  writing.add(db);
  try { return write(); } finally { writing.delete(db); }
}
