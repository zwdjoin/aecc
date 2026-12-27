CREATE TABLE planning_goal_dependency_graphs (
  project_id TEXT PRIMARY KEY REFERENCES core_projects(id) ON DELETE RESTRICT,
  graph_version INTEGER NOT NULL DEFAULT 1 CHECK (graph_version > 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE planning_goal_relations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  from_goal_id TEXT NOT NULL,
  to_goal_id TEXT NOT NULL,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('prerequisite', 'blocking', 'collaboration', 'outcome')),
  condition_json TEXT NOT NULL DEFAULT '{"schema_version":1}' CHECK (
    json_valid(condition_json) AND json_type(condition_json) = 'object'
    AND json_extract(condition_json, '$.schema_version') = 1
  ),
  created_at TEXT NOT NULL,
  CHECK (from_goal_id <> to_goal_id),
  FOREIGN KEY (project_id, from_goal_id) REFERENCES planning_goals(project_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (project_id, to_goal_id) REFERENCES planning_goals(project_id, id) ON DELETE RESTRICT,
  UNIQUE (project_id, from_goal_id, to_goal_id, relation_type)
);

CREATE INDEX planning_goal_relations_project_to
  ON planning_goal_relations(project_id, to_goal_id, relation_type, from_goal_id);

CREATE INDEX planning_goal_relations_project_from
  ON planning_goal_relations(project_id, from_goal_id, relation_type, to_goal_id);

INSERT INTO planning_goal_dependency_graphs(project_id, graph_version, updated_at)
SELECT id, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM core_projects;
