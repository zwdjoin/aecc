CREATE TABLE core_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE core_repositories (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (length(trim(provider)) > 0),
  canonical_url TEXT NOT NULL CHECK (length(trim(canonical_url)) > 0),
  platform_repo_id TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (provider, canonical_url),
  UNIQUE (provider, platform_repo_id)
);

CREATE TABLE core_project_repositories (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  repository_id TEXT NOT NULL REFERENCES core_repositories(id) ON DELETE RESTRICT,
  purpose TEXT NOT NULL CHECK (purpose IN ('source', 'requirements', 'documentation', 'delivery')),
  default_branch TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (project_id, repository_id, purpose)
);

CREATE INDEX core_project_repositories_project ON core_project_repositories(project_id);
CREATE INDEX core_project_repositories_repository ON core_project_repositories(repository_id);

CREATE TABLE core_source_of_truth_policies (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  artifact_type TEXT NOT NULL CHECK (length(trim(artifact_type)) > 0),
  authority_kind TEXT NOT NULL CHECK (authority_kind IN ('project_repository', 'github', 'maef', 'aecc')),
  authority_ref TEXT NOT NULL CHECK (length(trim(authority_ref)) > 0),
  policy_version INTEGER NOT NULL CHECK (policy_version > 0),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (project_id, artifact_type, policy_version)
);

CREATE UNIQUE INDEX core_source_of_truth_current
  ON core_source_of_truth_policies(project_id, artifact_type)
  WHERE enabled = 1;
