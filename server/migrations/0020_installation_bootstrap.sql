CREATE TABLE core_installation_bootstrap (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  owner_principal_id TEXT NOT NULL CHECK (length(trim(owner_principal_id)) BETWEEN 1 AND 200),
  owner_issuer TEXT NOT NULL CHECK (length(trim(owner_issuer)) BETWEEN 1 AND 128),
  project_id TEXT NOT NULL UNIQUE REFERENCES core_projects(id) ON DELETE RESTRICT,
  initialized_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', initialized_at) IS NOT NULL)
);
