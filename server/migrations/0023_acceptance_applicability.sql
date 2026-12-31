-- Existing evaluations remain unchanged and receive no retroactive approvals.
CREATE TABLE planning_acceptance_applicability_approvals (
  project_id TEXT NOT NULL,
  evaluation_id TEXT NOT NULL,
  criterion_id TEXT NOT NULL,
  goal_id TEXT NOT NULL,
  goal_version_no INTEGER NOT NULL,
  approved_by TEXT NOT NULL CHECK (length(trim(approved_by)) > 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  approved_at TEXT NOT NULL,
  PRIMARY KEY (project_id,evaluation_id,criterion_id),
  FOREIGN KEY (project_id,evaluation_id,criterion_id)
    REFERENCES planning_acceptance_criterion_results(project_id,evaluation_id,criterion_id),
  FOREIGN KEY (project_id,evaluation_id,goal_id,goal_version_no)
    REFERENCES planning_acceptance_evaluations(project_id,id,goal_id,goal_version_no)
);
CREATE TABLE planning_acceptance_applicability_revocations (
  project_id TEXT NOT NULL,
  evaluation_id TEXT NOT NULL,
  criterion_id TEXT NOT NULL,
  revoked_by TEXT NOT NULL CHECK (length(trim(revoked_by)) > 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  revoked_at TEXT NOT NULL,
  PRIMARY KEY (project_id,evaluation_id,criterion_id),
  FOREIGN KEY (project_id,evaluation_id,criterion_id)
    REFERENCES planning_acceptance_applicability_approvals(project_id,evaluation_id,criterion_id)
);
CREATE TRIGGER applicability_approval_guard BEFORE INSERT ON planning_acceptance_applicability_approvals
WHEN aecc_applicability_write_allowed() <> 1
BEGIN SELECT RAISE(ABORT, 'Authorized applicability approval required'); END;
CREATE TRIGGER applicability_revocation_guard BEFORE INSERT ON planning_acceptance_applicability_revocations
WHEN aecc_applicability_write_allowed() <> 1
BEGIN SELECT RAISE(ABORT, 'Authorized applicability revocation required'); END;
CREATE TRIGGER applicability_approval_matches BEFORE INSERT ON planning_acceptance_applicability_approvals
WHEN NOT EXISTS (SELECT 1 FROM planning_acceptance_criterion_results r
  WHERE r.project_id=NEW.project_id AND r.evaluation_id=NEW.evaluation_id AND r.criterion_id=NEW.criterion_id
    AND r.outcome='not_applicable' AND r.not_applicable_approved_by_id=NEW.approved_by AND r.rationale=NEW.reason)
BEGIN SELECT RAISE(ABORT, 'Applicability approval does not match criterion'); END;
CREATE TRIGGER applicability_approval_no_update BEFORE UPDATE ON planning_acceptance_applicability_approvals
BEGIN SELECT RAISE(ABORT, 'Applicability approvals are immutable'); END;
CREATE TRIGGER applicability_approval_no_delete BEFORE DELETE ON planning_acceptance_applicability_approvals
BEGIN SELECT RAISE(ABORT, 'Applicability approvals are immutable'); END;
CREATE TRIGGER applicability_revocation_no_update BEFORE UPDATE ON planning_acceptance_applicability_revocations
BEGIN SELECT RAISE(ABORT, 'Applicability revocations are immutable'); END;
CREATE TRIGGER applicability_revocation_no_delete BEFORE DELETE ON planning_acceptance_applicability_revocations
BEGIN SELECT RAISE(ABORT, 'Applicability revocations are immutable'); END;
