CREATE TABLE integration_domain_events (
  event_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_projects(id) ON DELETE RESTRICT,
  aggregate_type TEXT NOT NULL CHECK (length(trim(aggregate_type)) > 0),
  aggregate_id TEXT NOT NULL CHECK (length(trim(aggregate_id)) > 0),
  aggregate_version INTEGER NOT NULL CHECK (aggregate_version > 0),
  event_type TEXT NOT NULL CHECK (length(trim(event_type)) > 0),
  actor_json TEXT NOT NULL CHECK (
    json_valid(actor_json) AND json_type(actor_json) = 'object'
    AND json_extract(actor_json, '$.schema_version') = 1
    AND json_extract(actor_json, '$.type') = 'principal'
    AND length(trim(json_extract(actor_json, '$.id'))) > 0
  ),
  correlation_id TEXT NOT NULL CHECK (length(trim(correlation_id)) > 0),
  causation_id TEXT,
  source TEXT NOT NULL CHECK (length(trim(source)) > 0),
  schema_version INTEGER NOT NULL CHECK (schema_version > 0),
  occurred_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', occurred_at) IS NOT NULL),
  recorded_at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', recorded_at) IS NOT NULL),
  payload_json TEXT NOT NULL CHECK (
    json_valid(payload_json) AND json_type(payload_json) = 'object'
    AND json_extract(payload_json, '$.schema_version') = 1
  ),
  UNIQUE (project_id, aggregate_type, aggregate_id, aggregate_version)
);

CREATE INDEX integration_domain_events_project_recorded
  ON integration_domain_events(project_id, recorded_at DESC, event_id DESC);

CREATE INDEX integration_domain_events_aggregate_version
  ON integration_domain_events(project_id, aggregate_type, aggregate_id, aggregate_version, recorded_at, event_id);

CREATE INDEX integration_domain_events_type
  ON integration_domain_events(project_id, event_type, recorded_at DESC, event_id DESC);

CREATE TRIGGER integration_domain_events_no_update
BEFORE UPDATE ON integration_domain_events
BEGIN
  SELECT RAISE(ABORT, 'domain events are immutable');
END;

CREATE TRIGGER integration_domain_events_no_delete
BEFORE DELETE ON integration_domain_events
BEGIN
  SELECT RAISE(ABORT, 'domain events are immutable');
END;
