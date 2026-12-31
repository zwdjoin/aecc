-- Physical identities are hashes of local filesystem identity, never raw paths.
CREATE TABLE runtime_workspace_physical_bindings (
  project_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  identity_hash TEXT NOT NULL CHECK(length(identity_hash) = 64),
  PRIMARY KEY(project_id, workspace_id),
  FOREIGN KEY(project_id, workspace_id) REFERENCES runtime_workspaces(project_id, id) ON DELETE RESTRICT
);
CREATE TABLE runtime_workspace_attempt_links (
  project_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  lease_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  generation INTEGER NOT NULL,
  PRIMARY KEY(project_id, attempt_id),
  FOREIGN KEY(project_id, workspace_id, lease_id) REFERENCES runtime_workspace_leases(project_id, workspace_id, id) ON DELETE RESTRICT,
  FOREIGN KEY(project_id, run_id, attempt_id) REFERENCES execution_run_attempts(project_id, run_id, id) ON DELETE RESTRICT
);
CREATE TRIGGER workspace_physical_binding_immutable BEFORE UPDATE ON runtime_workspace_physical_bindings
BEGIN SELECT RAISE(ABORT, 'Physical binding is immutable'); END;
CREATE TRIGGER workspace_physical_binding_no_delete BEFORE DELETE ON runtime_workspace_physical_bindings
BEGIN SELECT RAISE(ABORT, 'Physical binding is immutable'); END;
CREATE TRIGGER workspace_attempt_link_immutable BEFORE UPDATE ON runtime_workspace_attempt_links
BEGIN SELECT RAISE(ABORT, 'Attempt binding is immutable'); END;
CREATE TRIGGER workspace_attempt_link_no_delete BEFORE DELETE ON runtime_workspace_attempt_links
BEGIN SELECT RAISE(ABORT, 'Attempt binding is immutable'); END;
