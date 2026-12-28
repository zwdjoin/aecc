CREATE TABLE execution_task_dependencies (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  dependent_task_id TEXT NOT NULL,
  prerequisite_task_id TEXT NOT NULL,
  condition TEXT NOT NULL CHECK (condition IN ('approved', 'ready')),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  CHECK (dependent_task_id <> prerequisite_task_id),
  UNIQUE (project_id, dependent_task_id, prerequisite_task_id),
  FOREIGN KEY (project_id, dependent_task_id) REFERENCES execution_tasks(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, prerequisite_task_id) REFERENCES execution_tasks(project_id, id) ON DELETE RESTRICT
);
CREATE INDEX execution_task_dependencies_prerequisite ON execution_task_dependencies(project_id, prerequisite_task_id);

CREATE TABLE execution_task_dependency_commands (
  project_id TEXT NOT NULL,
  dependent_task_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  result_json TEXT NOT NULL CHECK (json_valid(result_json) AND json_extract(result_json, '$.schema_version') = 1),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  PRIMARY KEY (project_id, dependent_task_id, idempotency_key),
  FOREIGN KEY (project_id, dependent_task_id) REFERENCES execution_tasks(project_id, id) ON DELETE RESTRICT
);
