import type Database from 'better-sqlite3';

interface Authority { projectId: string; actorId: string; operation: 'approve' | 'revoke' }
const authorities = new WeakSet<object>();
const writes = new WeakSet<Database.Database>();

// Issued by the application service after checking acceptance:decide.
export function applicabilityAuthority(projectId: string, actorId: string, operation: Authority['operation']): Authority {
  const authority = Object.freeze({ projectId, actorId, operation });
  authorities.add(authority);
  return authority;
}
export function consumeApplicabilityAuthority(authority: Authority | undefined, projectId: string, actorId: string,
  operation: Authority['operation']): void {
  if (!authority || !authorities.has(authority) || authority.projectId !== projectId ||
      authority.actorId !== actorId || authority.operation !== operation) throw Error('Applicability approval authorization is required');
  authorities.delete(authority);
}
export type ApplicabilityAuthority = Authority;

export function installApplicabilityGuard(db: Database.Database): void {
  db.function('aecc_applicability_write_allowed', () => writes.has(db) ? 1 : 0);
}
export function writeApplicabilityRecord<T>(db: Database.Database, work: () => T): T {
  if (writes.has(db)) throw Error('Nested applicability write is invalid');
  writes.add(db);
  try { return work(); } finally { writes.delete(db); }
}
