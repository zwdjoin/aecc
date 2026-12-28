CREATE TABLE planning_acceptance_criteria_snapshots (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  goal_id TEXT NOT NULL,
  goal_version_no INTEGER NOT NULL CHECK (goal_version_no > 0),
  criteria_json TEXT NOT NULL CHECK (
    json_valid(criteria_json) AND json_type(criteria_json) = 'object'
    AND json_extract(criteria_json, '$.schema_version') = 1
    AND COALESCE(json_type(criteria_json, '$.criteria'), '') = 'array'
  ),
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64 AND content_hash NOT GLOB '*[^a-f0-9]*'),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  UNIQUE (project_id, id),
  UNIQUE (project_id, goal_id, goal_version_no),
  UNIQUE (project_id, id, goal_id, goal_version_no),
  UNIQUE (project_id, goal_id, goal_version_no, id),
  FOREIGN KEY (project_id, goal_id) REFERENCES planning_goals(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (goal_id, goal_version_no) REFERENCES planning_goal_versions(goal_id, version_no) ON DELETE RESTRICT
);

CREATE INDEX planning_acceptance_criteria_snapshots_goal_history
  ON planning_acceptance_criteria_snapshots(project_id, goal_id, goal_version_no DESC);

CREATE TRIGGER planning_acceptance_snapshot_matches_goal_version
BEFORE INSERT ON planning_acceptance_criteria_snapshots
WHEN NOT EXISTS (
  SELECT 1 FROM planning_goal_versions v JOIN planning_goals g ON g.id = v.goal_id
  WHERE g.project_id = NEW.project_id AND v.goal_id = NEW.goal_id
    AND v.version_no = NEW.goal_version_no AND v.acceptance_json = NEW.criteria_json
)
BEGIN SELECT RAISE(ABORT, 'Acceptance Criteria Snapshot must match the same Project Goal Version'); END;

CREATE TABLE planning_acceptance_command_ids (
  command_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  command_type TEXT NOT NULL CHECK (command_type IN ('evaluation', 'decision')),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  UNIQUE (command_id, project_id, command_type)
);

CREATE TABLE planning_acceptance_evaluations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  goal_id TEXT NOT NULL,
  goal_version_no INTEGER NOT NULL CHECK (goal_version_no > 0),
  criteria_snapshot_id TEXT NOT NULL,
  command_id TEXT NOT NULL UNIQUE,
  command_type TEXT NOT NULL DEFAULT 'evaluation' CHECK (command_type = 'evaluation'),
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) > 0 AND length(idempotency_key) <= 200),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64 AND request_hash NOT GLOB '*[^a-f0-9]*'),
  evaluator_id TEXT NOT NULL CHECK (length(trim(evaluator_id)) > 0 AND length(evaluator_id) <= 200),
  method TEXT NOT NULL CHECK (length(trim(method)) > 0 AND length(method) <= 500),
  summary TEXT NOT NULL CHECK (length(trim(summary)) > 0 AND length(summary) <= 4000),
  outcome TEXT NOT NULL CHECK (outcome IN ('satisfied', 'not_satisfied', 'inconclusive')),
  evaluated_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', evaluated_at) IS NOT NULL),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  UNIQUE (project_id, id),
  UNIQUE (project_id, id, goal_id, goal_version_no),
  UNIQUE (project_id, idempotency_key),
  FOREIGN KEY (project_id, goal_id) REFERENCES planning_goals(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (goal_id, goal_version_no) REFERENCES planning_goal_versions(goal_id, version_no) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, goal_id, goal_version_no, criteria_snapshot_id)
    REFERENCES planning_acceptance_criteria_snapshots(project_id, goal_id, goal_version_no, id) ON DELETE RESTRICT,
  FOREIGN KEY (command_id, project_id, command_type)
    REFERENCES planning_acceptance_command_ids(command_id, project_id, command_type) ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX planning_acceptance_evaluations_history
  ON planning_acceptance_evaluations(project_id, goal_id, goal_version_no, evaluated_at DESC, id DESC);

CREATE TABLE planning_acceptance_criterion_results (
  project_id TEXT NOT NULL,
  evaluation_id TEXT NOT NULL,
  criterion_id TEXT NOT NULL CHECK (length(trim(criterion_id)) > 0 AND length(criterion_id) <= 200),
  criterion_text TEXT NOT NULL CHECK (length(trim(criterion_text)) > 0 AND length(criterion_text) <= 4000),
  outcome TEXT NOT NULL CHECK (outcome IN ('satisfied', 'not_satisfied', 'unknown', 'not_applicable')),
  rationale TEXT NOT NULL CHECK (length(rationale) <= 4000),
  not_applicable_approved_by_id TEXT,
  PRIMARY KEY (project_id, evaluation_id, criterion_id),
  CHECK (
    (outcome = 'not_applicable' AND not_applicable_approved_by_id IS NOT NULL
      AND length(trim(not_applicable_approved_by_id)) > 0 AND length(trim(rationale)) > 0)
    OR
    (outcome <> 'not_applicable' AND not_applicable_approved_by_id IS NULL)
  ),
  FOREIGN KEY (project_id, evaluation_id) REFERENCES planning_acceptance_evaluations(project_id, id) ON DELETE RESTRICT
);

CREATE TABLE planning_acceptance_evidence_links (
  project_id TEXT NOT NULL,
  evaluation_id TEXT NOT NULL,
  criterion_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  evidence_version_no INTEGER NOT NULL CHECK (evidence_version_no > 0),
  PRIMARY KEY (project_id, evaluation_id, criterion_id, evidence_id, evidence_version_no),
  FOREIGN KEY (project_id, evaluation_id, criterion_id)
    REFERENCES planning_acceptance_criterion_results(project_id, evaluation_id, criterion_id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, evidence_id, evidence_version_no)
    REFERENCES planning_evidence_versions(project_id, evidence_id, version_no) ON DELETE RESTRICT
);

CREATE INDEX planning_acceptance_evidence_lookup
  ON planning_acceptance_evidence_links(project_id, evidence_id, evidence_version_no);

CREATE TABLE planning_acceptance_records (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  goal_id TEXT NOT NULL,
  goal_version_no INTEGER NOT NULL CHECK (goal_version_no > 0),
  decision_version INTEGER NOT NULL CHECK (decision_version > 0),
  evaluation_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('accepted', 'rejected')),
  decider_id TEXT NOT NULL CHECK (length(trim(decider_id)) > 0 AND length(decider_id) <= 200),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0 AND length(reason) <= 4000),
  decided_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', decided_at) IS NOT NULL),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  command_id TEXT NOT NULL UNIQUE,
  command_type TEXT NOT NULL DEFAULT 'decision' CHECK (command_type = 'decision'),
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) > 0 AND length(idempotency_key) <= 200),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64 AND request_hash NOT GLOB '*[^a-f0-9]*'),
  UNIQUE (project_id, id),
  UNIQUE (project_id, goal_id, goal_version_no, id, decision_version),
  UNIQUE (project_id, goal_id, goal_version_no, decision_version),
  UNIQUE (project_id, idempotency_key),
  FOREIGN KEY (project_id, goal_id) REFERENCES planning_goals(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (goal_id, goal_version_no) REFERENCES planning_goal_versions(goal_id, version_no) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, evaluation_id, goal_id, goal_version_no)
    REFERENCES planning_acceptance_evaluations(project_id, id, goal_id, goal_version_no) ON DELETE RESTRICT,
  FOREIGN KEY (command_id, project_id, command_type)
    REFERENCES planning_acceptance_command_ids(command_id, project_id, command_type) ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX planning_acceptance_records_history
  ON planning_acceptance_records(project_id, goal_id, goal_version_no, decision_version DESC);

CREATE TABLE planning_acceptance_decision_heads (
  project_id TEXT NOT NULL,
  goal_id TEXT NOT NULL,
  goal_version_no INTEGER NOT NULL CHECK (goal_version_no > 0),
  decision_version INTEGER NOT NULL CHECK (decision_version > 0),
  current_record_id TEXT NOT NULL,
  updated_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL),
  PRIMARY KEY (project_id, goal_id, goal_version_no),
  FOREIGN KEY (project_id, goal_id) REFERENCES planning_goals(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (goal_id, goal_version_no) REFERENCES planning_goal_versions(goal_id, version_no) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, goal_id, goal_version_no, current_record_id, decision_version)
    REFERENCES planning_acceptance_records(project_id, goal_id, goal_version_no, id, decision_version)
    ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);

CREATE TRIGGER planning_acceptance_command_evaluation_matches
BEFORE INSERT ON planning_acceptance_evaluations
WHEN NOT EXISTS (
  SELECT 1 FROM planning_acceptance_command_ids c
  WHERE c.command_id = NEW.command_id AND c.project_id = NEW.project_id
    AND c.command_type = 'evaluation'
)
BEGIN SELECT RAISE(ABORT, 'Acceptance Evaluation command identity is invalid'); END;

CREATE TRIGGER planning_acceptance_command_decision_matches
BEFORE INSERT ON planning_acceptance_records
WHEN NOT EXISTS (
  SELECT 1 FROM planning_acceptance_command_ids c
  WHERE c.command_id = NEW.command_id AND c.project_id = NEW.project_id
    AND c.command_type = 'decision'
)
BEGIN SELECT RAISE(ABORT, 'Acceptance decision command identity is invalid'); END;

CREATE TRIGGER planning_acceptance_criteria_snapshots_no_update
BEFORE UPDATE ON planning_acceptance_criteria_snapshots
BEGIN SELECT RAISE(ABORT, 'Acceptance Criteria Snapshots are immutable'); END;
CREATE TRIGGER planning_acceptance_criteria_snapshots_no_delete
BEFORE DELETE ON planning_acceptance_criteria_snapshots
BEGIN SELECT RAISE(ABORT, 'Acceptance Criteria Snapshots are immutable'); END;

CREATE TRIGGER planning_acceptance_commands_no_update
BEFORE UPDATE ON planning_acceptance_command_ids
BEGIN SELECT RAISE(ABORT, 'Acceptance command identities are immutable'); END;
CREATE TRIGGER planning_acceptance_commands_no_delete
BEFORE DELETE ON planning_acceptance_command_ids
BEGIN SELECT RAISE(ABORT, 'Acceptance command identities are immutable'); END;

CREATE TRIGGER planning_acceptance_evaluations_no_update
BEFORE UPDATE ON planning_acceptance_evaluations
BEGIN SELECT RAISE(ABORT, 'Acceptance Evaluations are immutable'); END;
CREATE TRIGGER planning_acceptance_evaluations_no_delete
BEFORE DELETE ON planning_acceptance_evaluations
BEGIN SELECT RAISE(ABORT, 'Acceptance Evaluations are immutable'); END;

CREATE TRIGGER planning_acceptance_criterion_results_no_update
BEFORE UPDATE ON planning_acceptance_criterion_results
BEGIN SELECT RAISE(ABORT, 'Acceptance Criterion Results are immutable'); END;
CREATE TRIGGER planning_acceptance_criterion_results_no_delete
BEFORE DELETE ON planning_acceptance_criterion_results
BEGIN SELECT RAISE(ABORT, 'Acceptance Criterion Results are immutable'); END;

CREATE TRIGGER planning_acceptance_evidence_links_no_update
BEFORE UPDATE ON planning_acceptance_evidence_links
BEGIN SELECT RAISE(ABORT, 'Acceptance Evidence Links are immutable'); END;
CREATE TRIGGER planning_acceptance_evidence_links_no_delete
BEFORE DELETE ON planning_acceptance_evidence_links
BEGIN SELECT RAISE(ABORT, 'Acceptance Evidence Links are immutable'); END;

CREATE TRIGGER planning_acceptance_records_no_update
BEFORE UPDATE ON planning_acceptance_records
BEGIN SELECT RAISE(ABORT, 'Acceptance Records are immutable'); END;
CREATE TRIGGER planning_acceptance_records_no_delete
BEFORE DELETE ON planning_acceptance_records
BEGIN SELECT RAISE(ABORT, 'Acceptance Records are immutable'); END;
