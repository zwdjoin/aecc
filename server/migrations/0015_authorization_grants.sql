CREATE TABLE policy_grants (
  id TEXT PRIMARY KEY CHECK (length(trim(id)) BETWEEN 1 AND 200),
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  principal_id TEXT NOT NULL CHECK (length(trim(principal_id)) BETWEEN 1 AND 200),
  principal_kind TEXT NOT NULL CHECK (principal_kind IN ('human_user', 'local_runtime', 'remote_runtime', 'agent', 'service')),
  issuer TEXT NOT NULL CHECK (length(trim(issuer)) BETWEEN 1 AND 128),
  permission TEXT NOT NULL CHECK (length(trim(permission)) BETWEEN 1 AND 200 AND instr(permission, '*') = 0),
  resource_scope_json TEXT NOT NULL CHECK (
    json_valid(resource_scope_json) AND json_type(resource_scope_json) = 'object' AND
    json_extract(resource_scope_json, '$.schema_version') = 1 AND
    json_type(resource_scope_json, '$.resourceType') = 'text' AND length(trim(json_extract(resource_scope_json, '$.resourceType'))) BETWEEN 1 AND 100 AND
    json_type(resource_scope_json, '$.resourceId') = 'text' AND length(trim(json_extract(resource_scope_json, '$.resourceId'))) BETWEEN 1 AND 200
  ),
  purpose_ref TEXT CHECK (purpose_ref IS NULL OR length(trim(purpose_ref)) BETWEEN 1 AND 200),
  valid_from TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', valid_from) IS NOT NULL),
  expires_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) IS NOT NULL AND expires_at > valid_from),
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
  created_by TEXT NOT NULL CHECK (length(trim(created_by)) BETWEEN 1 AND 200),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  revoked_at TEXT CHECK (revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', revoked_at) IS NOT NULL),
  revoked_by TEXT CHECK (revoked_by IS NULL OR length(trim(revoked_by)) BETWEEN 1 AND 200),
  revocation_reason TEXT CHECK (revocation_reason IS NULL OR length(trim(revocation_reason)) BETWEEN 1 AND 2000),
  version INTEGER NOT NULL CHECK (version > 0),
  UNIQUE (project_id, id),
  CHECK ((status = 'active' AND revoked_at IS NULL AND revoked_by IS NULL AND revocation_reason IS NULL) OR
         (status = 'revoked' AND revoked_at IS NOT NULL AND revoked_by IS NOT NULL AND revocation_reason IS NOT NULL))
);

CREATE INDEX policy_grants_principal_status_expiry
  ON policy_grants(project_id, principal_id, status, expires_at);

CREATE INDEX policy_grants_permission_scope
  ON policy_grants(project_id, permission, principal_kind, resource_scope_json);

CREATE TABLE policy_grant_commands (
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 1 AND 200),
  grant_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('create', 'revoke')),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  result_json TEXT NOT NULL CHECK (json_valid(result_json) AND json_type(result_json) = 'object' AND json_extract(result_json, '$.schema_version') = 1),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  PRIMARY KEY (project_id, idempotency_key),
  FOREIGN KEY (project_id, grant_id) REFERENCES policy_grants(project_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER policy_grants_no_delete
BEFORE DELETE ON policy_grants
BEGIN SELECT RAISE(ABORT, 'Authorization Grants are retained for audit'); END;

CREATE TRIGGER policy_grant_commands_no_update
BEFORE UPDATE ON policy_grant_commands
BEGIN SELECT RAISE(ABORT, 'Authorization Grant command receipts are immutable'); END;

CREATE TRIGGER policy_grant_commands_no_delete
BEFORE DELETE ON policy_grant_commands
BEGIN SELECT RAISE(ABORT, 'Authorization Grant command receipts are immutable'); END;
