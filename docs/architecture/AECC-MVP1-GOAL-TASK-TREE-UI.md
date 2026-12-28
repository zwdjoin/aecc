# AECC MVP-1 Goal / Task Tree UI Slice

## Scope

This slice adds a read-only Goal hierarchy and its linked Task references to the existing project Task / Run view. It uses the existing Core `GET /api/v1/projects/:projectId/goal-tree`, Task query, and Run query. It adds no domain model, database migration, identity provider, mutation, or execution behavior.

## View model and relationships

- Goal parent/child nesting comes only from the existing Goal Tree query.
- A Task appears beneath each Goal identified by its `goalLinks`; a Task linked to more than one Goal may appear under each linked Goal.
- Tasks whose Goal links do not resolve in the returned project tree appear in a separate unlinked section.
- GoalDependency remains a separate DAG and is not rendered as parent/child nesting.
- Task status and Run status remain independent. Neither is evidence that a Goal is accepted.

## Scope and asynchronous safety

All three queries use the selected project ID in the API path. The client checks the project ID on every returned Goal, including descendants, and on Task and Run records. A refresh generation prevents an older response from replacing newer data. The API continues to enforce authenticated ProjectContext and `goal:read` / `task:read` / `run:read`; the UI does not supply or infer an identity.

## Failure and empty states

The view shows loading, API error, and confirmed-empty states. A failed request does not become an empty result. A response containing a record from another project is rejected as a scope mismatch. Existing Task and Run details remain read-only.

## Task definition version history

Task detail reads the existing project-scoped `GET /api/v1/projects/:projectId/tasks/:taskId/versions` endpoint under `task:read`. It displays immutable definition snapshots in version order with their creation time, content hash, scope, Definition of Done, acceptance criteria, and Goal / Requirement links. The current version is identified by the Task's current-version reference. This history describes definition revisions only; it is not a Task status transition or full activity timeline.

Task detail also reads the existing `GET /api/v1/projects/:projectId/aggregates/Task/:taskId/events` endpoint under `event:read`. The activity timeline shows recorded Task lifecycle and dependency events, actor, aggregate version, occurrence time, and event payload. It validates the selected Project and Task aggregate identity and discards stale responses. It is distinct from immutable definition snapshots and does not imply Goal acceptance or provider execution.

The activity timeline fetches bounded pages of 100 events and provides an explicit action to load older pages. It validates each page's requested offset and Project/aggregate identity, de-duplicates by event ID, and keeps the API's descending aggregate-version order. Switching or closing Task details fences pending page responses.

The Task Blockers summary derives prerequisite blockers only from dependency records whose `satisfied` field is false. For a `blocked` Task, it shows a reason only when the most recent `TaskStatusChanged` event also records `blocked` and includes a reason; an older blocked reason is not reused after a newer event. Otherwise it explicitly reports that no reason was recorded. The UI does not infer blocker causes or mark a Task complete.

## Verification plan

Exercise nested Goal rendering, Goal-linked and unlinked Tasks, API failure versus empty results, project-scope rejection, stale refresh handling, immutable Task definition versions, Task activity-event scope validation and pagination, and blocker summaries backed by dependency and current status-event evidence. Run the repository check, build, and Playwright E2E suite. This UI slice does not claim production identity integration or formal MVP acceptance.
