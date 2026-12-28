CREATE TABLE runtime_workspaces (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  repository_id TEXT NOT NULL REFERENCES core_repositories(id) ON DELETE RESTRICT,
  repository_purpose TEXT NOT NULL CHECK (repository_purpose IN ('source', 'requirements', 'documentation', 'delivery')),
  root_ref TEXT NOT NULL CHECK (length(trim(root_ref)) BETWEEN 1 AND 200),
  workspace_kind TEXT NOT NULL CHECK (workspace_kind IN ('git_worktree')),
  lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN (
    'requested', 'provisioning', 'ready', 'in_use', 'quiescing', 'releasing', 'released',
    'provisioning_failed', 'degraded', 'recovery_required', 'quarantined'
  )),
  generation INTEGER NOT NULL DEFAULT 0 CHECK (generation >= 0),
  aggregate_version INTEGER NOT NULL CHECK (aggregate_version > 0),
  health_code TEXT CHECK (health_code IS NULL OR length(trim(health_code)) BETWEEN 1 AND 100),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  updated_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL),
  UNIQUE (project_id, id),
  UNIQUE (project_id, root_ref),
  FOREIGN KEY (project_id, repository_id, repository_purpose)
    REFERENCES core_project_repositories(project_id, repository_id, purpose) ON DELETE RESTRICT
);

CREATE INDEX runtime_workspaces_project_status
  ON runtime_workspaces(project_id, lifecycle_status, updated_at DESC, id);

CREATE TABLE runtime_workspace_leases (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  owner_kind TEXT NOT NULL CHECK (owner_kind IN ('human', 'runtime', 'agent', 'task', 'run')),
  owner_id TEXT NOT NULL CHECK (length(trim(owner_id)) BETWEEN 1 AND 200),
  mode TEXT NOT NULL CHECK (mode IN ('read', 'write')),
  status TEXT NOT NULL CHECK (status IN ('active', 'released', 'recovery_required')),
  generation INTEGER NOT NULL CHECK (generation >= 0),
  version INTEGER NOT NULL CHECK (version > 0),
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 200),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  expires_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) IS NOT NULL),
  heartbeat_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', heartbeat_at) IS NOT NULL),
  released_at TEXT CHECK (released_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', released_at) IS NOT NULL),
  UNIQUE (project_id, id),
  UNIQUE (project_id, workspace_id, id),
  UNIQUE (project_id, idempotency_key),
  FOREIGN KEY (project_id, workspace_id) REFERENCES runtime_workspaces(project_id, id) ON DELETE RESTRICT,
  CHECK ((status = 'released') = (released_at IS NOT NULL))
);

CREATE UNIQUE INDEX runtime_workspace_one_active_writer
  ON runtime_workspace_leases(project_id, workspace_id)
  WHERE status = 'active' AND mode = 'write';
CREATE INDEX runtime_workspace_leases_owner_status
  ON runtime_workspace_leases(project_id, owner_kind, owner_id, status);

CREATE TABLE runtime_workspace_task_links (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('development', 'review', 'integration', 'comparison')),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  UNIQUE (project_id, workspace_id, task_id, purpose),
  FOREIGN KEY (project_id, workspace_id) REFERENCES runtime_workspaces(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, task_id) REFERENCES execution_tasks(project_id, id) ON DELETE RESTRICT
);

CREATE TABLE runtime_workspace_run_links (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  lease_id TEXT,
  workspace_generation INTEGER NOT NULL CHECK (workspace_generation >= 0),
  purpose TEXT NOT NULL CHECK (purpose IN ('execution', 'review', 'recovery')),
  linked_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', linked_at) IS NOT NULL),
  UNIQUE (project_id, run_id),
  FOREIGN KEY (project_id, workspace_id) REFERENCES runtime_workspaces(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, run_id) REFERENCES execution_runs(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, workspace_id, lease_id)
    REFERENCES runtime_workspace_leases(project_id, workspace_id, id) ON DELETE RESTRICT,
  CHECK (purpose <> 'execution' OR lease_id IS NOT NULL)
);

CREATE TABLE runtime_workspace_events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  aggregate_version INTEGER NOT NULL CHECK (aggregate_version > 0),
  generation INTEGER NOT NULL CHECK (generation >= 0),
  event_type TEXT NOT NULL CHECK (length(trim(event_type)) BETWEEN 1 AND 100),
  payload_json TEXT NOT NULL CHECK (
    json_valid(payload_json) AND json_type(payload_json) = 'object' AND json_extract(payload_json, '$.schema_version') = 1
  ),
  recorded_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', recorded_at) IS NOT NULL),
  UNIQUE (project_id, workspace_id, aggregate_version),
  FOREIGN KEY (project_id, workspace_id) REFERENCES runtime_workspaces(project_id, id) ON DELETE RESTRICT
);

CREATE INDEX runtime_workspace_events_history
  ON runtime_workspace_events(project_id, workspace_id, aggregate_version);

CREATE TRIGGER runtime_workspace_events_no_update BEFORE UPDATE ON runtime_workspace_events
BEGIN SELECT RAISE(ABORT, 'Workspace event history is immutable'); END;
CREATE TRIGGER runtime_workspace_events_no_delete BEFORE DELETE ON runtime_workspace_events
BEGIN SELECT RAISE(ABORT, 'Workspace event history is immutable'); END;
CREATE TRIGGER runtime_workspace_task_links_no_update BEFORE UPDATE ON runtime_workspace_task_links
BEGIN SELECT RAISE(ABORT, 'Workspace Task links are immutable'); END;
CREATE TRIGGER runtime_workspace_task_links_no_delete BEFORE DELETE ON runtime_workspace_task_links
BEGIN SELECT RAISE(ABORT, 'Workspace Task links are immutable'); END;
CREATE TRIGGER runtime_workspace_run_links_no_update BEFORE UPDATE ON runtime_workspace_run_links
BEGIN SELECT RAISE(ABORT, 'Workspace Run links are immutable'); END;
CREATE TRIGGER runtime_workspace_run_links_no_delete BEFORE DELETE ON runtime_workspace_run_links
BEGIN SELECT RAISE(ABORT, 'Workspace Run links are immutable'); END;
