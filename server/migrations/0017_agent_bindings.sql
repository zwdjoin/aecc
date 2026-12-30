CREATE TABLE agent_bindings (
  agent_id TEXT PRIMARY KEY CHECK (length(trim(agent_id)) BETWEEN 1 AND 200),
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  runtime_id TEXT NOT NULL REFERENCES local_runtime_credentials(runtime_id) ON DELETE RESTRICT,
  delegated_by_id TEXT NOT NULL CHECK (length(trim(delegated_by_id)) BETWEEN 1 AND 200),
  delegated_by_kind TEXT NOT NULL CHECK (delegated_by_kind IN ('human_user', 'local_runtime', 'remote_runtime', 'agent', 'service')),
  delegated_by_issuer TEXT NOT NULL CHECK (length(trim(delegated_by_issuer)) BETWEEN 1 AND 128),
  permission_ceiling_json TEXT NOT NULL CHECK (
    json_valid(permission_ceiling_json) AND json_type(permission_ceiling_json) = 'array' AND
    json_array_length(permission_ceiling_json) BETWEEN 1 AND 100 AND instr(permission_ceiling_json, '*') = 0
  ),
  expires_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) IS NOT NULL),
  revoked_at TEXT CHECK (revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', revoked_at) IS NOT NULL),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  version INTEGER NOT NULL CHECK (version > 0),
  UNIQUE (project_id, agent_id)
);

CREATE INDEX agent_bindings_project_runtime_active
  ON agent_bindings(project_id, runtime_id, expires_at) WHERE revoked_at IS NULL;

CREATE TRIGGER agent_bindings_no_delete
BEFORE DELETE ON agent_bindings
BEGIN SELECT RAISE(ABORT, 'Agent binding history is retained'); END;

CREATE TRIGGER local_runtime_credentials_update_guard
BEFORE UPDATE ON local_runtime_credentials
WHEN OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR NEW.version <> OLD.version + 1 OR
  NEW.runtime_id <> OLD.runtime_id OR NEW.issuer <> OLD.issuer OR NEW.token_sha256 <> OLD.token_sha256 OR
  NEW.process_binding_sha256 <> OLD.process_binding_sha256 OR NEW.enrolled_by <> OLD.enrolled_by OR
  NEW.expires_at <> OLD.expires_at OR NEW.created_at <> OLD.created_at
BEGIN SELECT RAISE(ABORT, 'Local Runtime enrollment is immutable except for one revocation'); END;

CREATE TRIGGER agent_bindings_update_guard
BEFORE UPDATE ON agent_bindings
WHEN OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR NEW.version <> OLD.version + 1 OR
  NEW.agent_id <> OLD.agent_id OR NEW.project_id <> OLD.project_id OR NEW.runtime_id <> OLD.runtime_id OR
  NEW.delegated_by_id <> OLD.delegated_by_id OR NEW.delegated_by_kind <> OLD.delegated_by_kind OR
  NEW.delegated_by_issuer <> OLD.delegated_by_issuer OR NEW.permission_ceiling_json <> OLD.permission_ceiling_json OR
  NEW.expires_at <> OLD.expires_at OR NEW.created_at <> OLD.created_at
BEGIN SELECT RAISE(ABORT, 'Agent binding is immutable except for one revocation'); END;

CREATE TRIGGER agent_bindings_validate_permissions
BEFORE INSERT ON agent_bindings
WHEN EXISTS (SELECT 1 FROM json_each(NEW.permission_ceiling_json)
  WHERE type <> 'text' OR length(trim(value)) NOT BETWEEN 1 AND 200 OR instr(value, '*') > 0)
BEGIN SELECT RAISE(ABORT, 'Agent permission ceiling must contain exact permission strings'); END;
