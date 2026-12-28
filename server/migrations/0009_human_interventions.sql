CREATE TABLE human_interventions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  task_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('open', 'resolved', 'dismissed')),
  aggregate_version INTEGER NOT NULL CHECK (aggregate_version > 0),
  current_version_id TEXT NOT NULL,
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  updated_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL),
  UNIQUE (project_id, id),
  FOREIGN KEY (project_id, task_id) REFERENCES execution_tasks(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, id, current_version_id)
    REFERENCES human_intervention_versions(project_id, intervention_id, id) DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX human_interventions_project_status_updated
  ON human_interventions(project_id, status, updated_at DESC, id);

CREATE TABLE human_intervention_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  intervention_id TEXT NOT NULL,
  version_no INTEGER NOT NULL CHECK (version_no > 0),
  category TEXT NOT NULL CHECK (category IN ('decision', 'input', 'authorization', 'review', 'risk', 'other')),
  priority TEXT NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 10000),
  requested_decision TEXT NOT NULL CHECK (length(trim(requested_decision)) BETWEEN 1 AND 4000),
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  UNIQUE (project_id, intervention_id, version_no),
  UNIQUE (project_id, intervention_id, id),
  FOREIGN KEY (project_id, intervention_id) REFERENCES human_interventions(project_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE human_intervention_evidence_versions (
  project_id TEXT NOT NULL,
  intervention_id TEXT NOT NULL,
  intervention_version_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  evidence_version_no INTEGER NOT NULL CHECK (evidence_version_no > 0),
  relation TEXT NOT NULL CHECK (length(trim(relation)) BETWEEN 1 AND 100),
  PRIMARY KEY (intervention_version_id, evidence_id, evidence_version_no, relation),
  FOREIGN KEY (project_id, intervention_id, intervention_version_id)
    REFERENCES human_intervention_versions(project_id, intervention_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, evidence_id, evidence_version_no)
    REFERENCES planning_evidence_versions(project_id, evidence_id, version_no) ON DELETE RESTRICT
);

CREATE TABLE human_intervention_decisions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  intervention_id TEXT NOT NULL,
  aggregate_version INTEGER NOT NULL CHECK (aggregate_version > 1),
  outcome TEXT NOT NULL CHECK (outcome IN ('resolved', 'dismissed')),
  rationale TEXT NOT NULL CHECK (length(trim(rationale)) BETWEEN 1 AND 4000),
  actor_id TEXT NOT NULL CHECK (length(trim(actor_id)) BETWEEN 1 AND 200),
  decided_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', decided_at) IS NOT NULL),
  UNIQUE (project_id, intervention_id, aggregate_version),
  FOREIGN KEY (project_id, intervention_id) REFERENCES human_interventions(project_id, id) ON DELETE RESTRICT
);

CREATE TABLE human_intervention_commands (
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 200),
  intervention_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('create', 'resolve', 'dismiss')),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  result_json TEXT NOT NULL CHECK (json_valid(result_json) AND json_type(result_json) = 'object' AND json_extract(result_json, '$.schema_version') = 1),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  PRIMARY KEY (project_id, idempotency_key),
  FOREIGN KEY (project_id, intervention_id) REFERENCES human_interventions(project_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER human_intervention_versions_no_update BEFORE UPDATE ON human_intervention_versions
BEGIN SELECT RAISE(ABORT, 'human intervention versions are immutable'); END;
CREATE TRIGGER human_intervention_versions_no_delete BEFORE DELETE ON human_intervention_versions
BEGIN SELECT RAISE(ABORT, 'human intervention versions are immutable'); END;
CREATE TRIGGER human_intervention_evidence_versions_no_update BEFORE UPDATE ON human_intervention_evidence_versions
BEGIN SELECT RAISE(ABORT, 'human intervention evidence links are immutable'); END;
CREATE TRIGGER human_intervention_evidence_versions_no_delete BEFORE DELETE ON human_intervention_evidence_versions
BEGIN SELECT RAISE(ABORT, 'human intervention evidence links are immutable'); END;
CREATE TRIGGER human_intervention_decisions_no_update BEFORE UPDATE ON human_intervention_decisions
BEGIN SELECT RAISE(ABORT, 'human intervention decisions are immutable'); END;
CREATE TRIGGER human_intervention_decisions_no_delete BEFORE DELETE ON human_intervention_decisions
BEGIN SELECT RAISE(ABORT, 'human intervention decisions are immutable'); END;
CREATE TRIGGER human_intervention_commands_no_update BEFORE UPDATE ON human_intervention_commands
BEGIN SELECT RAISE(ABORT, 'human intervention command receipts are immutable'); END;
CREATE TRIGGER human_intervention_commands_no_delete BEFORE DELETE ON human_intervention_commands
BEGIN SELECT RAISE(ABORT, 'human intervention command receipts are immutable'); END;
