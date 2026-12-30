CREATE TABLE local_runtime_credentials (
  runtime_id TEXT PRIMARY KEY CHECK (length(trim(runtime_id)) BETWEEN 1 AND 200),
  issuer TEXT NOT NULL CHECK (length(trim(issuer)) BETWEEN 1 AND 128),
  token_sha256 TEXT NOT NULL UNIQUE CHECK (length(token_sha256) = 64),
  process_binding_sha256 TEXT NOT NULL CHECK (length(process_binding_sha256) = 64),
  enrolled_by TEXT NOT NULL CHECK (length(trim(enrolled_by)) BETWEEN 1 AND 200),
  expires_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) IS NOT NULL),
  revoked_at TEXT CHECK (revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', revoked_at) IS NOT NULL),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  version INTEGER NOT NULL CHECK (version > 0)
);

CREATE INDEX local_runtime_credentials_active_expiry
  ON local_runtime_credentials(runtime_id, expires_at) WHERE revoked_at IS NULL;

CREATE TRIGGER local_runtime_credentials_no_delete
BEFORE DELETE ON local_runtime_credentials
BEGIN SELECT RAISE(ABORT, 'Local Runtime credential history is retained'); END;
