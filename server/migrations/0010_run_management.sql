CREATE TABLE execution_plans (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  task_id TEXT NOT NULL,
  task_version_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL CHECK (
    json_valid(snapshot_json) AND json_type(snapshot_json) = 'object' AND json_extract(snapshot_json, '$.schema_version') = 1
  ),
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  UNIQUE (project_id, id),
  UNIQUE (project_id, id, task_id),
  FOREIGN KEY (project_id, task_id, task_version_id)
    REFERENCES execution_task_versions(project_id, task_id, id) ON DELETE RESTRICT
);

CREATE INDEX execution_plans_project_created ON execution_plans(project_id, created_at DESC, id);

CREATE TABLE execution_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'created', 'prepared', 'dispatch_requested', 'dispatched', 'running', 'awaiting_input',
    'cancel_requested', 'succeeded', 'failed', 'cancelled', 'unknown', 'reconciliation_required'
  )),
  aggregate_version INTEGER NOT NULL CHECK (aggregate_version > 0),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  updated_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL),
  UNIQUE (project_id, id),
  UNIQUE (project_id, plan_id),
  FOREIGN KEY (project_id, plan_id, task_id) REFERENCES execution_plans(project_id, id, task_id) ON DELETE RESTRICT
);

CREATE INDEX execution_runs_project_status_updated ON execution_runs(project_id, status, updated_at DESC, id);

CREATE TABLE execution_run_transitions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  aggregate_version INTEGER NOT NULL CHECK (aggregate_version > 1),
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  actor_id TEXT NOT NULL CHECK (length(trim(actor_id)) BETWEEN 1 AND 200),
  payload_json TEXT NOT NULL CHECK (
    json_valid(payload_json) AND json_type(payload_json) = 'object' AND json_extract(payload_json, '$.schema_version') = 1
  ),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  UNIQUE (project_id, run_id, aggregate_version),
  FOREIGN KEY (project_id, run_id) REFERENCES execution_runs(project_id, id) ON DELETE RESTRICT
);

CREATE TABLE execution_plan_commands (
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 200),
  plan_id TEXT NOT NULL,
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  result_json TEXT NOT NULL CHECK (json_valid(result_json) AND json_type(result_json) = 'object' AND json_extract(result_json, '$.schema_version') = 1),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  PRIMARY KEY (project_id, idempotency_key),
  FOREIGN KEY (project_id, plan_id) REFERENCES execution_plans(project_id, id) ON DELETE RESTRICT
);

CREATE TABLE execution_run_commands (
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 200),
  run_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('create', 'prepare', 'cancel')),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  result_json TEXT NOT NULL CHECK (json_valid(result_json) AND json_type(result_json) = 'object' AND json_extract(result_json, '$.schema_version') = 1),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  PRIMARY KEY (project_id, idempotency_key),
  FOREIGN KEY (project_id, run_id) REFERENCES execution_runs(project_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER execution_plans_no_update BEFORE UPDATE ON execution_plans
BEGIN SELECT RAISE(ABORT, 'ExecutionPlans are immutable'); END;
CREATE TRIGGER execution_plans_no_delete BEFORE DELETE ON execution_plans
BEGIN SELECT RAISE(ABORT, 'ExecutionPlans are immutable'); END;
CREATE TRIGGER execution_run_transitions_no_update BEFORE UPDATE ON execution_run_transitions
BEGIN SELECT RAISE(ABORT, 'Run transition history is immutable'); END;
CREATE TRIGGER execution_run_transitions_no_delete BEFORE DELETE ON execution_run_transitions
BEGIN SELECT RAISE(ABORT, 'Run transition history is immutable'); END;
CREATE TRIGGER execution_plan_commands_no_update BEFORE UPDATE ON execution_plan_commands
BEGIN SELECT RAISE(ABORT, 'ExecutionPlan command receipts are immutable'); END;
CREATE TRIGGER execution_plan_commands_no_delete BEFORE DELETE ON execution_plan_commands
BEGIN SELECT RAISE(ABORT, 'ExecutionPlan command receipts are immutable'); END;
CREATE TRIGGER execution_run_commands_no_update BEFORE UPDATE ON execution_run_commands
BEGIN SELECT RAISE(ABORT, 'Run command receipts are immutable'); END;
CREATE TRIGGER execution_run_commands_no_delete BEFORE DELETE ON execution_run_commands
BEGIN SELECT RAISE(ABORT, 'Run command receipts are immutable'); END;
