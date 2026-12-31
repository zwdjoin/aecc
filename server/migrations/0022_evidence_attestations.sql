-- Legacy verified versions deliberately receive no trust receipt.
CREATE TABLE planning_evidence_attestations (
  project_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  version_no INTEGER NOT NULL,
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  kind TEXT NOT NULL CHECK (kind IN ('provider','human')),
  verifier_id TEXT NOT NULL CHECK (length(trim(verifier_id)) > 0),
  verified_at TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (length(trim(scope)) > 0),
  basis TEXT NOT NULL CHECK (length(trim(basis)) > 0),
  PRIMARY KEY (project_id, evidence_id, version_no),
  FOREIGN KEY (project_id, evidence_id, version_no)
    REFERENCES planning_evidence_versions(project_id, evidence_id, version_no) ON DELETE RESTRICT
);
CREATE TRIGGER evidence_attestation_no_update BEFORE UPDATE ON planning_evidence_attestations
BEGIN SELECT RAISE(ABORT, 'Evidence attestations are immutable'); END;
CREATE TRIGGER evidence_attestation_no_delete BEFORE DELETE ON planning_evidence_attestations
BEGIN SELECT RAISE(ABORT, 'Evidence attestations are immutable'); END;
CREATE TRIGGER evidence_attestation_status BEFORE INSERT ON planning_evidence_attestations
WHEN NOT EXISTS (SELECT 1 FROM planning_evidence_versions v WHERE v.project_id=NEW.project_id
  AND v.evidence_id=NEW.evidence_id AND v.version_no=NEW.version_no
  AND v.verification_status='verified' AND v.content_hash=NEW.content_hash AND v.verifier_id=NEW.verifier_id)
BEGIN SELECT RAISE(ABORT, 'Evidence attestation does not match version'); END;
CREATE TRIGGER evidence_sources_sealed BEFORE INSERT ON planning_evidence_sources
WHEN EXISTS (SELECT 1 FROM planning_evidence_attestations a WHERE a.project_id=NEW.project_id
  AND a.evidence_id=NEW.evidence_id AND a.version_no=NEW.evidence_version_no)
BEGIN SELECT RAISE(ABORT, 'Attested Evidence links are immutable'); END;
CREATE TRIGGER evidence_subjects_sealed BEFORE INSERT ON planning_evidence_subjects
WHEN EXISTS (SELECT 1 FROM planning_evidence_attestations a WHERE a.project_id=NEW.project_id
  AND a.evidence_id=NEW.evidence_id AND a.version_no=NEW.evidence_version_no)
BEGIN SELECT RAISE(ABORT, 'Attested Evidence links are immutable'); END;
CREATE TRIGGER evidence_artifacts_sealed BEFORE INSERT ON planning_evidence_artifacts
WHEN EXISTS (SELECT 1 FROM planning_evidence_attestations a WHERE a.project_id=NEW.project_id
  AND a.evidence_id=NEW.evidence_id AND a.version_no=NEW.evidence_version_no)
BEGIN SELECT RAISE(ABORT, 'Attested Evidence links are immutable'); END;
CREATE TABLE planning_acceptance_evidence_assessments (
  project_id TEXT NOT NULL,
  evaluation_id TEXT NOT NULL,
  criterion_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  version_no INTEGER NOT NULL,
  assessment_json TEXT NOT NULL CHECK (json_valid(assessment_json)),
  PRIMARY KEY (project_id,evaluation_id,criterion_id,evidence_id,version_no),
  FOREIGN KEY (project_id,evaluation_id,criterion_id)
    REFERENCES planning_acceptance_criterion_results(project_id,evaluation_id,criterion_id) ON DELETE RESTRICT
);
CREATE TRIGGER evidence_assessment_no_update BEFORE UPDATE ON planning_acceptance_evidence_assessments
BEGIN SELECT RAISE(ABORT, 'Evidence assessments are immutable'); END;
CREATE TRIGGER evidence_assessment_no_delete BEFORE DELETE ON planning_acceptance_evidence_assessments
BEGIN SELECT RAISE(ABORT, 'Evidence assessments are immutable'); END;
CREATE TRIGGER evidence_attestation_guard BEFORE INSERT ON planning_evidence_attestations
WHEN aecc_evidence_attestation_write_allowed() <> 1
BEGIN SELECT RAISE(ABORT, 'Trusted Evidence verifier required'); END;
CREATE TRIGGER evidence_assessment_sealed BEFORE INSERT ON planning_acceptance_evidence_assessments
WHEN EXISTS (SELECT 1 FROM integration_domain_events d WHERE d.project_id=NEW.project_id
  AND d.aggregate_type='AcceptanceEvaluation' AND d.aggregate_id=NEW.evaluation_id)
BEGIN SELECT RAISE(ABORT, 'Acceptance assessment is immutable'); END;
CREATE TRIGGER acceptance_evidence_link_sealed BEFORE INSERT ON planning_acceptance_evidence_links
WHEN EXISTS (SELECT 1 FROM integration_domain_events d WHERE d.project_id=NEW.project_id
  AND d.aggregate_type='AcceptanceEvaluation' AND d.aggregate_id=NEW.evaluation_id)
BEGIN SELECT RAISE(ABORT, 'Acceptance evidence links are immutable'); END;
CREATE TRIGGER acceptance_criterion_sealed BEFORE INSERT ON planning_acceptance_criterion_results
WHEN EXISTS (SELECT 1 FROM integration_domain_events d WHERE d.project_id=NEW.project_id
  AND d.aggregate_type='AcceptanceEvaluation' AND d.aggregate_id=NEW.evaluation_id)
BEGIN SELECT RAISE(ABORT, 'Acceptance criteria results are immutable'); END;
