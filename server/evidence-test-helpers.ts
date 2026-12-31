import { issueEvidenceProof } from './evidence-trust.js';
import type { EvidenceRegistryRepository } from './evidence-registry.js';
import type { DomainEventContext } from './domain-events.js';

// Test-only fixture for exercising storage and concurrency independently of identity adapters.
export function attestFixture(repo: EvidenceRegistryRepository, projectId: string, id: string, event: DomainEventContext,
  scope = 'fixture') {
  const current = repo.getEvidence(projectId, id)!.current;
  const verifierId = 'fixture-reviewer';
  const proof = issueEvidenceProof({ projectId, evidenceId: id, version: current.versionNo, contentHash: current.contentHash,
    kind: 'human', verifierId, scope, basis: 'Test fixture review' });
  return repo.verifyEvidence(projectId, id, current.versionNo, 'verified', verifierId,
    'human-attestation-v1', 'Test fixture review', '2026-12-01T00:01:00Z', event, proof)!;
}
