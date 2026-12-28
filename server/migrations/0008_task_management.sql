CREATE TABLE execution_tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  work_status TEXT NOT NULL CHECK (work_status IN (
    'proposed', 'approved', 'ready', 'queued', 'in_progress', 'awaiting_decision',
    'blocked', 'reviewing', 'completed', 'failed', 'cancelled', 'reconciliation_required'
  )),
  current_version_id TEXT NOT NULL,
  aggregate_version INTEGER NOT NULL DEFAULT 1 CHECK (aggregate_version > 0),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  updated_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL),
  UNIQUE (project_id, id),
  FOREIGN KEY (project_id, id, current_version_id)
    REFERENCES execution_task_versions(project_id, task_id, id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX execution_tasks_project_status_updated
  ON execution_tasks(project_id, work_status, updated_at DESC, id);

CREATE TABLE execution_task_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  version_no INTEGER NOT NULL CHECK (version_no > 0),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  description TEXT NOT NULL CHECK (length(description) <= 20000),
  work_type TEXT NOT NULL CHECK (work_type IN ('product', 'engineering', 'research', 'review', 'operations')),
  priority TEXT NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  scope_json TEXT NOT NULL CHECK (
    json_valid(scope_json) AND json_type(scope_json) = 'object' AND json_extract(scope_json, '$.schema_version') = 1
  ),
  definition_of_done_json TEXT NOT NULL CHECK (
    json_valid(definition_of_done_json) AND json_type(definition_of_done_json) = 'object' AND json_extract(definition_of_done_json, '$.schema_version') = 1
  ),
  acceptance_criteria_json TEXT NOT NULL CHECK (
    json_valid(acceptance_criteria_json) AND json_type(acceptance_criteria_json) = 'object' AND json_extract(acceptance_criteria_json, '$.schema_version') = 1
  ),
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  UNIQUE (project_id, task_id, version_no),
  UNIQUE (project_id, task_id, id),
  FOREIGN KEY (project_id, task_id) REFERENCES execution_tasks(project_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE execution_task_version_goals (
  project_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  task_version_id TEXT NOT NULL,
  goal_id TEXT NOT NULL,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('supports', 'constrains', 'informs')),
  PRIMARY KEY (task_version_id, goal_id, relation_type),
  FOREIGN KEY (project_id, task_id, task_version_id)
    REFERENCES execution_task_versions(project_id, task_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, goal_id) REFERENCES planning_goals(project_id, id) ON DELETE RESTRICT
);

CREATE TABLE execution_task_version_requirements (
  project_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  task_version_id TEXT NOT NULL,
  requirement_reference_id TEXT NOT NULL,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('implements', 'constrains', 'informs')),
  PRIMARY KEY (task_version_id, requirement_reference_id, relation_type),
  FOREIGN KEY (project_id, task_id, task_version_id)
    REFERENCES execution_task_versions(project_id, task_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, requirement_reference_id)
    REFERENCES planning_requirement_references(project_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER execution_task_versions_no_update
BEFORE UPDATE ON execution_task_versions
BEGIN
  SELECT RAISE(ABORT, 'task versions are immutable');
END;

CREATE TRIGGER execution_task_versions_no_delete
BEFORE DELETE ON execution_task_versions
BEGIN
  SELECT RAISE(ABORT, 'task versions are immutable');
END;

CREATE TRIGGER execution_task_version_goals_no_update
BEFORE UPDATE ON execution_task_version_goals
BEGIN
  SELECT RAISE(ABORT, 'task version links are immutable');
END;

CREATE TRIGGER execution_task_version_goals_no_delete
BEFORE DELETE ON execution_task_version_goals
BEGIN
  SELECT RAISE(ABORT, 'task version links are immutable');
END;

CREATE TRIGGER execution_task_version_requirements_no_update
BEFORE UPDATE ON execution_task_version_requirements
BEGIN
  SELECT RAISE(ABORT, 'task version links are immutable');
END;

CREATE TRIGGER execution_task_version_requirements_no_delete
BEFORE DELETE ON execution_task_version_requirements
BEGIN
  SELECT RAISE(ABORT, 'task version links are immutable');
END;
