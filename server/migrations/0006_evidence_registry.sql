CREATE TABLE planning_artifact_references (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('git', 'github', 'ci', 'test_report', 'maef', 'manual', 'provider', 'other')),
  locator_kind TEXT NOT NULL CHECK (locator_kind IN ('repo_path', 'commit', 'url', 'run_id', 'record_id', 'opaque')),
  locator TEXT NOT NULL CHECK (length(trim(locator)) > 0 AND length(locator) <= 2048),
  source_version TEXT CHECK (source_version IS NULL OR length(source_version) <= 500),
  media_type TEXT CHECK (media_type IS NULL OR length(media_type) <= 255),
  content_summary TEXT CHECK (content_summary IS NULL OR length(content_summary) <= 2000),
  claimed_sha256 TEXT CHECK (claimed_sha256 IS NULL OR
    (length(claimed_sha256) = 64 AND claimed_sha256 NOT GLOB '*[^a-f0-9]*')),
  produced_at TEXT CHECK (produced_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', produced_at) IS NOT NULL),
  observed_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', observed_at) IS NOT NULL),
  registered_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', registered_at) IS NOT NULL),
  UNIQUE (project_id, id)
);

CREATE INDEX planning_artifact_references_project_registered
  ON planning_artifact_references(project_id, registered_at DESC, id DESC);

CREATE TABLE planning_artifact_observations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  artifact_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('read', 'unavailable', 'hash_matched', 'hash_mismatched')),
  observer_id TEXT NOT NULL CHECK (length(trim(observer_id)) > 0),
  method TEXT NOT NULL CHECK (length(trim(method)) > 0 AND length(method) <= 500),
  observed_sha256 TEXT CHECK (observed_sha256 IS NULL OR
    (length(observed_sha256) = 64 AND observed_sha256 NOT GLOB '*[^a-f0-9]*')),
  detail_json TEXT NOT NULL DEFAULT '{"schema_version":1}' CHECK (
    json_valid(detail_json) AND json_type(detail_json) = 'object'
    AND json_extract(detail_json, '$.schema_version') = 1
  ),
  observed_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', observed_at) IS NOT NULL),
  CHECK (outcome NOT IN ('hash_matched', 'hash_mismatched') OR observed_sha256 IS NOT NULL),
  FOREIGN KEY (project_id, artifact_id) REFERENCES planning_artifact_references(project_id, id) ON DELETE RESTRICT,
  UNIQUE (project_id, id)
);

CREATE INDEX planning_artifact_observations_history
  ON planning_artifact_observations(project_id, artifact_id, observed_at, id);

CREATE TABLE planning_evidence (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  aggregate_version INTEGER NOT NULL CHECK (aggregate_version > 0),
  current_version_no INTEGER NOT NULL CHECK (current_version_no > 0),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  updated_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL),
  UNIQUE (project_id, id),
  CHECK (aggregate_version = current_version_no),
  FOREIGN KEY (project_id, id, current_version_no)
    REFERENCES planning_evidence_versions(project_id, evidence_id, version_no)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX planning_evidence_project_updated
  ON planning_evidence(project_id, updated_at DESC, id DESC);

CREATE TABLE planning_evidence_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  version_no INTEGER NOT NULL CHECK (version_no > 0),
  claim TEXT NOT NULL CHECK (length(trim(claim)) > 0 AND length(claim) <= 8000),
  verification_status TEXT NOT NULL CHECK (verification_status IN ('unverified', 'verified', 'rejected', 'disputed', 'expired')),
  produced_at TEXT CHECK (produced_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', produced_at) IS NOT NULL),
  observed_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', observed_at) IS NOT NULL),
  verifier_id TEXT,
  verification_method TEXT,
  verification_result TEXT,
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64 AND content_hash NOT GLOB '*[^a-f0-9]*'),
  created_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL),
  CHECK (
    (verification_status <> 'unverified' AND verifier_id IS NOT NULL AND length(trim(verifier_id)) > 0
      AND verification_method IS NOT NULL AND length(trim(verification_method)) > 0
      AND verification_result IS NOT NULL AND length(trim(verification_result)) > 0)
    OR
    (verification_status = 'unverified' AND verifier_id IS NULL
      AND verification_method IS NULL AND verification_result IS NULL)
  ),
  FOREIGN KEY (project_id, evidence_id) REFERENCES planning_evidence(project_id, id) ON DELETE RESTRICT,
  UNIQUE (project_id, evidence_id, version_no),
  UNIQUE (evidence_id, version_no),
  UNIQUE (evidence_id, id)
);

CREATE TABLE planning_evidence_sources (
  project_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  evidence_version_no INTEGER NOT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('git', 'github', 'ci', 'test_report', 'maef', 'manual', 'provider', 'other')),
  source_ref TEXT NOT NULL CHECK (length(trim(source_ref)) > 0 AND length(source_ref) <= 2048),
  source_version TEXT CHECK (source_version IS NULL OR length(source_version) <= 500),
  observed_at TEXT CHECK (observed_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', observed_at) IS NOT NULL),
  PRIMARY KEY (project_id, evidence_id, evidence_version_no, source_kind, source_ref),
  FOREIGN KEY (project_id, evidence_id, evidence_version_no)
    REFERENCES planning_evidence_versions(project_id, evidence_id, version_no) ON DELETE RESTRICT
);

CREATE TABLE planning_evidence_subjects (
  project_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  evidence_version_no INTEGER NOT NULL,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('goal', 'goal_version', 'requirement_reference', 'requirement_snapshot',
    'task', 'git_commit', 'pull_request', 'ci_run', 'test_report', 'maef_record')),
  subject_id TEXT NOT NULL CHECK (length(trim(subject_id)) > 0 AND length(subject_id) <= 500),
  subject_version TEXT CHECK (subject_version IS NULL OR length(subject_version) <= 500),
  relation TEXT NOT NULL CHECK (length(trim(relation)) > 0 AND length(relation) <= 160),
  PRIMARY KEY (project_id, evidence_id, evidence_version_no, subject_type, subject_id, relation),
  FOREIGN KEY (project_id, evidence_id, evidence_version_no)
    REFERENCES planning_evidence_versions(project_id, evidence_id, version_no) ON DELETE RESTRICT
);

CREATE INDEX planning_evidence_subject_lookup
  ON planning_evidence_subjects(project_id, subject_type, subject_id, subject_version);

CREATE TABLE planning_evidence_artifacts (
  project_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  evidence_version_no INTEGER NOT NULL,
  artifact_id TEXT NOT NULL,
  relation TEXT NOT NULL CHECK (length(trim(relation)) > 0 AND length(relation) <= 160),
  PRIMARY KEY (project_id, evidence_id, evidence_version_no, artifact_id, relation),
  FOREIGN KEY (project_id, evidence_id, evidence_version_no)
    REFERENCES planning_evidence_versions(project_id, evidence_id, version_no) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, artifact_id) REFERENCES planning_artifact_references(project_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER planning_evidence_subject_goal_project
BEFORE INSERT ON planning_evidence_subjects
WHEN NEW.subject_type = 'goal' AND NOT EXISTS (
  SELECT 1 FROM planning_goals WHERE project_id = NEW.project_id AND id = NEW.subject_id
)
BEGIN SELECT RAISE(ABORT, 'Goal subject must belong to the same Project'); END;

CREATE TRIGGER planning_evidence_subject_goal_version_project
BEFORE INSERT ON planning_evidence_subjects
WHEN NEW.subject_type = 'goal_version' AND NOT EXISTS (
  SELECT 1 FROM planning_goal_versions v JOIN planning_goals g ON g.id = v.goal_id
  WHERE g.project_id = NEW.project_id AND g.id = NEW.subject_id AND CAST(v.version_no AS TEXT) = NEW.subject_version
)
BEGIN SELECT RAISE(ABORT, 'Goal Version subject must belong to the same Project'); END;

CREATE TRIGGER planning_evidence_subject_requirement_project
BEFORE INSERT ON planning_evidence_subjects
WHEN NEW.subject_type = 'requirement_reference' AND NOT EXISTS (
  SELECT 1 FROM planning_requirement_references WHERE project_id = NEW.project_id AND id = NEW.subject_id
)
BEGIN SELECT RAISE(ABORT, 'Requirement Reference subject must belong to the same Project'); END;

CREATE TRIGGER planning_evidence_subject_snapshot_project
BEFORE INSERT ON planning_evidence_subjects
WHEN NEW.subject_type = 'requirement_snapshot' AND NOT EXISTS (
  SELECT 1 FROM planning_requirement_snapshots s
  JOIN planning_requirement_references r ON r.id = s.requirement_reference_id
  WHERE r.project_id = NEW.project_id AND s.id = NEW.subject_id
)
BEGIN SELECT RAISE(ABORT, 'Requirement Snapshot subject must belong to the same Project'); END;

CREATE TRIGGER planning_artifact_references_no_update
BEFORE UPDATE ON planning_artifact_references
BEGIN SELECT RAISE(ABORT, 'Artifact References are immutable'); END;

CREATE TRIGGER planning_artifact_references_no_delete
BEFORE DELETE ON planning_artifact_references
BEGIN SELECT RAISE(ABORT, 'Artifact References are immutable'); END;

CREATE TRIGGER planning_artifact_observations_no_update
BEFORE UPDATE ON planning_artifact_observations
BEGIN SELECT RAISE(ABORT, 'Artifact Observations are immutable'); END;

CREATE TRIGGER planning_artifact_observations_no_delete
BEFORE DELETE ON planning_artifact_observations
BEGIN SELECT RAISE(ABORT, 'Artifact Observations are immutable'); END;

CREATE TRIGGER planning_evidence_versions_no_update
BEFORE UPDATE ON planning_evidence_versions
BEGIN SELECT RAISE(ABORT, 'Evidence Versions are immutable'); END;

CREATE TRIGGER planning_evidence_versions_no_delete
BEFORE DELETE ON planning_evidence_versions
BEGIN SELECT RAISE(ABORT, 'Evidence Versions are immutable'); END;

CREATE TRIGGER planning_evidence_sources_no_update
BEFORE UPDATE ON planning_evidence_sources
BEGIN SELECT RAISE(ABORT, 'Evidence Sources are immutable'); END;

CREATE TRIGGER planning_evidence_sources_no_delete
BEFORE DELETE ON planning_evidence_sources
BEGIN SELECT RAISE(ABORT, 'Evidence Sources are immutable'); END;

CREATE TRIGGER planning_evidence_subjects_no_update
BEFORE UPDATE ON planning_evidence_subjects
BEGIN SELECT RAISE(ABORT, 'Evidence Subjects are immutable'); END;

CREATE TRIGGER planning_evidence_subjects_no_delete
BEFORE DELETE ON planning_evidence_subjects
BEGIN SELECT RAISE(ABORT, 'Evidence Subjects are immutable'); END;

CREATE TRIGGER planning_evidence_artifacts_no_update
BEFORE UPDATE ON planning_evidence_artifacts
BEGIN SELECT RAISE(ABORT, 'Evidence Artifact Links are immutable'); END;

CREATE TRIGGER planning_evidence_artifacts_no_delete
BEFORE DELETE ON planning_evidence_artifacts
BEGIN SELECT RAISE(ABORT, 'Evidence Artifact Links are immutable'); END;
