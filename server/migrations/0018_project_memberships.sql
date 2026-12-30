CREATE TABLE core_project_memberships (
  id TEXT PRIMARY KEY CHECK (length(trim(id)) BETWEEN 1 AND 200),
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  principal_id TEXT NOT NULL CHECK (length(trim(principal_id)) BETWEEN 1 AND 200),
  principal_kind TEXT NOT NULL CHECK (principal_kind IN ('human_user', 'local_runtime', 'remote_runtime', 'agent', 'service')),
  issuer TEXT NOT NULL CHECK (length(trim(issuer)) BETWEEN 1 AND 128),
  role TEXT NOT NULL CHECK (length(trim(role)) BETWEEN 1 AND 100),
  status TEXT NOT NULL CHECK (status IN ('active', 'suspended', 'revoked')),
  version INTEGER NOT NULL CHECK (version > 0),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  updated_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL),
  revoked_at TEXT CHECK (revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', revoked_at) IS NOT NULL),
  UNIQUE (project_id, principal_id, principal_kind, issuer),
  CHECK ((status = 'revoked' AND revoked_at IS NOT NULL) OR (status <> 'revoked' AND revoked_at IS NULL))
);

CREATE INDEX core_project_memberships_active_lookup
  ON core_project_memberships(project_id, principal_id, principal_kind, issuer, status);

CREATE TRIGGER core_project_memberships_no_delete
BEFORE DELETE ON core_project_memberships
BEGIN SELECT RAISE(ABORT, 'Project memberships are retained for audit'); END;
