ALTER TABLE planning_goals
  ADD COLUMN archived_at TEXT;

ALTER TABLE planning_goals
  ADD COLUMN sibling_order INTEGER NOT NULL DEFAULT 0 CHECK (sibling_order >= 0);

UPDATE planning_goals AS goal
SET sibling_order = (
  SELECT count(*) - 1
  FROM planning_goals AS peer
  WHERE peer.project_id = goal.project_id
    AND peer.parent_goal_id IS goal.parent_goal_id
    AND (peer.created_at < goal.created_at OR (peer.created_at = goal.created_at AND peer.id <= goal.id))
);

CREATE INDEX planning_goals_project_parent_order
  ON planning_goals(project_id, parent_goal_id, sibling_order, created_at, id);

ALTER TABLE planning_requirement_references
  ADD COLUMN aggregate_version INTEGER NOT NULL DEFAULT 1 CHECK (aggregate_version > 0);

ALTER TABLE planning_requirement_references
  ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{"schema_version":1}' CHECK (
    json_valid(metadata_json) AND json_type(metadata_json) = 'object'
    AND json_extract(metadata_json, '$.schema_version') = 1
  );
