CREATE TABLE execution_run_attempts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  attempt_no INTEGER NOT NULL CHECK (attempt_no > 0),
  status TEXT NOT NULL CHECK (status IN (
    'starting', 'dispatched', 'running', 'awaiting_input', 'cancel_requested',
    'succeeded', 'failed', 'cancelled', 'timed_out', 'unknown', 'reconciliation_required'
  )),
  aggregate_version INTEGER NOT NULL CHECK (aggregate_version > 0),
  result_json TEXT CHECK (result_json IS NULL OR (
    json_valid(result_json) AND json_type(result_json) = 'object' AND json_extract(result_json, '$.schema_version') = 1
  )),
  failure_json TEXT CHECK (failure_json IS NULL OR (
    json_valid(failure_json) AND json_type(failure_json) = 'object' AND json_extract(failure_json, '$.schema_version') = 1
  )),
  resource_usage_json TEXT CHECK (resource_usage_json IS NULL OR (
    json_valid(resource_usage_json) AND json_type(resource_usage_json) = 'object' AND json_extract(resource_usage_json, '$.schema_version') = 1
  )),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  updated_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL),
  finished_at TEXT CHECK (finished_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', finished_at) IS NOT NULL),
  CHECK (result_json IS NULL OR failure_json IS NULL),
  CHECK ((status IN ('succeeded', 'failed', 'cancelled', 'timed_out') AND finished_at IS NOT NULL)
      OR (status NOT IN ('succeeded', 'failed', 'cancelled', 'timed_out') AND finished_at IS NULL)),
  CHECK ((status = 'succeeded' AND result_json IS NOT NULL AND failure_json IS NULL)
      OR (status IN ('failed', 'timed_out') AND result_json IS NULL AND failure_json IS NOT NULL)
      OR (status NOT IN ('succeeded', 'failed', 'timed_out') AND result_json IS NULL AND failure_json IS NULL)),
  UNIQUE (project_id, id),
  UNIQUE (project_id, run_id, id),
  UNIQUE (project_id, run_id, attempt_no),
  FOREIGN KEY (project_id, run_id) REFERENCES execution_runs(project_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX execution_run_attempts_one_active
  ON execution_run_attempts(project_id, run_id)
  WHERE status IN ('starting', 'dispatched', 'running', 'awaiting_input', 'cancel_requested', 'unknown', 'reconciliation_required');

CREATE INDEX execution_run_attempts_run_created
  ON execution_run_attempts(project_id, run_id, attempt_no DESC);

CREATE TRIGGER execution_run_attempts_immutable_identity
BEFORE UPDATE ON execution_run_attempts
WHEN NEW.id != OLD.id OR NEW.project_id != OLD.project_id OR NEW.run_id != OLD.run_id OR NEW.attempt_no != OLD.attempt_no OR
     NEW.created_at != OLD.created_at OR NEW.aggregate_version != OLD.aggregate_version + 1 OR
     (OLD.finished_at IS NOT NULL AND (NEW.status != OLD.status OR NEW.result_json IS NOT OLD.result_json OR
       NEW.failure_json IS NOT OLD.failure_json OR NEW.resource_usage_json IS NOT OLD.resource_usage_json OR NEW.finished_at IS NOT OLD.finished_at))
BEGIN
  SELECT RAISE(ABORT, 'Run Attempt identity/history is immutable');
END;

CREATE TRIGGER execution_run_attempts_no_delete
BEFORE DELETE ON execution_run_attempts
BEGIN SELECT RAISE(ABORT, 'Run Attempts are immutable'); END;

CREATE TABLE execution_run_attempt_events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  aggregate_version INTEGER NOT NULL CHECK (aggregate_version > 0),
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id TEXT NOT NULL CHECK (length(trim(actor_id)) BETWEEN 1 AND 200),
  payload_json TEXT NOT NULL CHECK (
    json_valid(payload_json) AND json_type(payload_json) = 'object' AND json_extract(payload_json, '$.schema_version') = 1
  ),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  UNIQUE (project_id, attempt_id, aggregate_version),
  FOREIGN KEY (project_id, run_id, attempt_id) REFERENCES execution_run_attempts(project_id, run_id, id) ON DELETE RESTRICT
);

CREATE INDEX execution_run_attempt_events_run_version
  ON execution_run_attempt_events(project_id, run_id, attempt_id, aggregate_version);

CREATE TRIGGER execution_run_attempt_events_no_update
BEFORE UPDATE ON execution_run_attempt_events
BEGIN SELECT RAISE(ABORT, 'Run Attempt events are immutable'); END;

CREATE TRIGGER execution_run_attempt_events_no_delete
BEFORE DELETE ON execution_run_attempt_events
BEGIN SELECT RAISE(ABORT, 'Run Attempt events are immutable'); END;

CREATE TABLE execution_run_attempt_commands (
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 200),
  run_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('start', 'observe')),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  result_json TEXT NOT NULL CHECK (
    json_valid(result_json) AND json_type(result_json) = 'object' AND json_extract(result_json, '$.schema_version') = 1
  ),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  PRIMARY KEY (project_id, idempotency_key),
  FOREIGN KEY (project_id, run_id, attempt_id) REFERENCES execution_run_attempts(project_id, run_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER execution_run_attempt_commands_no_update
BEFORE UPDATE ON execution_run_attempt_commands
BEGIN SELECT RAISE(ABORT, 'Run Attempt command receipts are immutable'); END;

CREATE TRIGGER execution_run_attempt_commands_no_delete
BEFORE DELETE ON execution_run_attempt_commands
BEGIN SELECT RAISE(ABORT, 'Run Attempt command receipts are immutable'); END;
