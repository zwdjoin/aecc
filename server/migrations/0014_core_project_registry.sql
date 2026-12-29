CREATE TABLE core_project_registry_settings (
  project_id TEXT PRIMARY KEY REFERENCES core_projects(id) ON DELETE RESTRICT,
  repository TEXT NOT NULL CHECK (length(trim(repository)) BETWEEN 3 AND 200),
  display_order INTEGER NOT NULL CHECK (display_order >= 0),
  status_labels_json TEXT NOT NULL CHECK (json_valid(status_labels_json) AND json_type(status_labels_json) = 'object'),
  priority_labels_json TEXT NOT NULL CHECK (json_valid(priority_labels_json) AND json_type(priority_labels_json) = 'object'),
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX core_project_registry_repository_unique
  ON core_project_registry_settings(lower(repository));

CREATE UNIQUE INDEX core_project_registry_display_order_unique
  ON core_project_registry_settings(display_order);

CREATE TABLE core_legacy_project_imports (
  source_key TEXT PRIMARY KEY CHECK (length(trim(source_key)) BETWEEN 1 AND 1000),
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256) = 64),
  imported_project_count INTEGER NOT NULL CHECK (imported_project_count >= 0),
  imported_at TEXT NOT NULL
);
