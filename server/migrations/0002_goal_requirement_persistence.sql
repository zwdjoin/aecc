CREATE TABLE planning_visions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  current_version_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('candidate', 'approved_main', 'archived')),
  aggregate_version INTEGER NOT NULL DEFAULT 1 CHECK (aggregate_version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, id),
  FOREIGN KEY (id, current_version_id)
    REFERENCES planning_vision_versions(vision_id, id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE UNIQUE INDEX planning_visions_single_approved_main
  ON planning_visions(project_id)
  WHERE status = 'approved_main';

CREATE TABLE planning_vision_versions (
  id TEXT PRIMARY KEY,
  vision_id TEXT NOT NULL REFERENCES planning_visions(id) ON DELETE RESTRICT,
  version_no INTEGER NOT NULL CHECK (version_no > 0),
  content_json TEXT NOT NULL CHECK (
    json_valid(content_json) AND json_type(content_json) = 'object'
    AND json_extract(content_json, '$.schema_version') = 1
  ),
  source_ref TEXT,
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  created_at TEXT NOT NULL,
  UNIQUE (vision_id, version_no),
  UNIQUE (vision_id, id)
);

CREATE TABLE planning_goals (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  vision_id TEXT,
  parent_goal_id TEXT,
  goal_kind TEXT NOT NULL CHECK (goal_kind IN ('strategic', 'stage', 'capability', 'milestone', 'operational')),
  maturity TEXT NOT NULL CHECK (maturity IN ('unexplored', 'exploring', 'refining', 'defined')),
  execution_status TEXT NOT NULL CHECK (execution_status IN ('proposed', 'active', 'paused', 'blocked', 'achieved', 'cancelled')),
  current_version_id TEXT NOT NULL,
  aggregate_version INTEGER NOT NULL DEFAULT 1 CHECK (aggregate_version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (parent_goal_id IS NULL OR parent_goal_id <> id),
  UNIQUE (project_id, id),
  FOREIGN KEY (project_id, vision_id) REFERENCES planning_visions(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, parent_goal_id) REFERENCES planning_goals(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (id, current_version_id)
    REFERENCES planning_goal_versions(goal_id, id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX planning_goals_project_parent ON planning_goals(project_id, parent_goal_id);
CREATE INDEX planning_goals_project_status ON planning_goals(project_id, execution_status);

CREATE TABLE planning_goal_versions (
  id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL REFERENCES planning_goals(id) ON DELETE RESTRICT,
  version_no INTEGER NOT NULL CHECK (version_no > 0),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL,
  acceptance_json TEXT NOT NULL CHECK (
    json_valid(acceptance_json) AND json_type(acceptance_json) = 'object'
    AND json_extract(acceptance_json, '$.schema_version') = 1
  ),
  assumptions_json TEXT NOT NULL CHECK (
    json_valid(assumptions_json) AND json_type(assumptions_json) = 'object'
    AND json_extract(assumptions_json, '$.schema_version') = 1
  ),
  entry_criteria_json TEXT NOT NULL CHECK (
    json_valid(entry_criteria_json) AND json_type(entry_criteria_json) = 'object'
    AND json_extract(entry_criteria_json, '$.schema_version') = 1
  ),
  exit_criteria_json TEXT NOT NULL CHECK (
    json_valid(exit_criteria_json) AND json_type(exit_criteria_json) = 'object'
    AND json_extract(exit_criteria_json, '$.schema_version') = 1
  ),
  planned_window_json TEXT NOT NULL CHECK (
    json_valid(planned_window_json) AND json_type(planned_window_json) = 'object'
    AND json_extract(planned_window_json, '$.schema_version') = 1
  ),
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  created_at TEXT NOT NULL,
  UNIQUE (goal_id, version_no),
  UNIQUE (goal_id, id)
);

CREATE TABLE planning_requirement_references (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  source_system TEXT NOT NULL CHECK (length(trim(source_system)) > 0),
  external_id TEXT NOT NULL CHECK (length(trim(external_id)) > 0),
  created_at TEXT NOT NULL,
  UNIQUE (project_id, id),
  UNIQUE (project_id, source_system, external_id)
);

CREATE TABLE planning_requirement_snapshots (
  id TEXT PRIMARY KEY,
  requirement_reference_id TEXT NOT NULL REFERENCES planning_requirement_references(id) ON DELETE RESTRICT,
  source_version TEXT,
  lifecycle_observed TEXT NOT NULL CHECK (lifecycle_observed IN ('draft', 'proposed', 'baselined', 'implementing', 'superseded', 'rejected', 'cancelled')),
  verification_status_observed TEXT NOT NULL CHECK (verification_status_observed IN ('unverified', 'partially_verified', 'verified', 'disputed', 'not_applicable')),
  acceptance_snapshot_json TEXT NOT NULL CHECK (
    json_valid(acceptance_snapshot_json) AND json_type(acceptance_snapshot_json) = 'object'
    AND json_extract(acceptance_snapshot_json, '$.schema_version') = 1
  ),
  snapshot_json TEXT NOT NULL CHECK (
    json_valid(snapshot_json) AND json_type(snapshot_json) = 'object'
    AND json_extract(snapshot_json, '$.schema_version') = 1
  ),
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  observed_at TEXT NOT NULL
);

CREATE INDEX planning_requirement_snapshots_history
  ON planning_requirement_snapshots(requirement_reference_id, observed_at, id);

CREATE UNIQUE INDEX planning_requirement_snapshots_source_version
  ON planning_requirement_snapshots(requirement_reference_id, source_version)
  WHERE source_version IS NOT NULL;

CREATE TABLE planning_goal_requirements (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  goal_id TEXT NOT NULL,
  requirement_reference_id TEXT NOT NULL,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('supports', 'constrains', 'informs')),
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id, goal_id) REFERENCES planning_goals(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, requirement_reference_id) REFERENCES planning_requirement_references(project_id, id) ON DELETE RESTRICT,
  UNIQUE (goal_id, requirement_reference_id, relation_type)
);

CREATE TRIGGER planning_vision_versions_no_update
BEFORE UPDATE ON planning_vision_versions
BEGIN
  SELECT RAISE(ABORT, 'vision versions are immutable');
END;

CREATE TRIGGER planning_vision_versions_no_delete
BEFORE DELETE ON planning_vision_versions
BEGIN
  SELECT RAISE(ABORT, 'vision versions are immutable');
END;

CREATE TRIGGER planning_goal_versions_no_update
BEFORE UPDATE ON planning_goal_versions
BEGIN
  SELECT RAISE(ABORT, 'goal versions are immutable');
END;

CREATE TRIGGER planning_goal_versions_no_delete
BEFORE DELETE ON planning_goal_versions
BEGIN
  SELECT RAISE(ABORT, 'goal versions are immutable');
END;

CREATE TRIGGER planning_requirement_snapshots_no_update
BEFORE UPDATE ON planning_requirement_snapshots
BEGIN
  SELECT RAISE(ABORT, 'requirement snapshots are append-only');
END;

CREATE TRIGGER planning_requirement_snapshots_no_delete
BEFORE DELETE ON planning_requirement_snapshots
BEGIN
  SELECT RAISE(ABORT, 'requirement snapshots are append-only');
END;
