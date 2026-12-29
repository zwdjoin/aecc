CREATE TABLE local_identity_credentials (
  id TEXT PRIMARY KEY CHECK (length(trim(id)) BETWEEN 1 AND 200),
  principal_id TEXT NOT NULL CHECK (length(trim(principal_id)) BETWEEN 1 AND 200),
  issuer TEXT NOT NULL CHECK (length(trim(issuer)) BETWEEN 1 AND 128),
  token_sha256 TEXT NOT NULL UNIQUE CHECK (length(token_sha256) = 64),
  expires_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) IS NOT NULL),
  revoked_at TEXT CHECK (revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', revoked_at) IS NOT NULL),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE INDEX local_identity_credentials_active_principal
  ON local_identity_credentials(issuer, principal_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE TRIGGER local_identity_credentials_no_delete
BEFORE DELETE ON local_identity_credentials
BEGIN SELECT RAISE(ABORT, 'Local identity credentials are retained for audit'); END;
