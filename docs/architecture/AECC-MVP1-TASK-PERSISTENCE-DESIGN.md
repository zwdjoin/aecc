# MVP-1 Task persistence design

## Scope

This slice gives AECC a project-scoped Task identity, immutable definition versions, a guarded work-status lifecycle, and a versioned HTTP API. It reuses the existing Core SQLite, project identity, Goal and Requirement references, and Domain Event store. MAEF remains the authority for a single engineering Task's execution evidence and recovery; this aggregate coordinates work across Tasks.

It does not dispatch Providers, create Runs or Workspaces, evaluate Task completion, replace an external Backlog, or claim that a Task status means PR merge, CI success, Goal achievement, or user acceptance. Transitioning to `completed` remains unavailable until the completion evidence contract is connected to the Evidence Registry.

## Aggregate and version content

`Task` is the long-lived identity and owns `workStatus`, `aggregateVersion`, timestamps, and a pointer to its current immutable `TaskVersion`. Every creation or revision writes a new version containing the normalized title, description, work type, priority, scope, Definition of Done, acceptance criteria, and project-local Goal/Requirement links. The version hash covers precisely this persisted projection and sorted links. Historical versions and their links are immutable.

The initial Task status is `proposed`. Status changes use an explicit transition table and compare-and-swap against `expectedVersion`. Terminal `completed` and `cancelled` cannot be reopened by this API. Revisions also use compare-and-swap and are rejected for cancelled Tasks.

## Project boundaries and persistence

Migration `0008_task_management.sql` adds `execution_tasks`, `execution_task_versions`, and per-version Goal and Requirement link tables. Composite foreign keys enforce that Task, Goal, and Requirement Reference belong to the same project. CHECK constraints validate lifecycle and JSON envelopes. Deferred foreign keys support atomic creation of the identity and its first version. Triggers reject updates or deletes to historical version content and links.

The repository writes Task state, immutable version/link rows, and the matching Domain Event in one SQLite transaction. A constraint or event write failure rolls back the whole command. Aggregate version CAS prevents lost updates. Listing is project-scoped and bounded.

## Commands and API

- `POST /api/v1/projects/:projectId/tasks` creates a proposed Task and `TaskCreated` event.
- `GET /api/v1/projects/:projectId/tasks` and `GET .../tasks/:taskId` return only the caller's authorized project data. The list accepts an optional `status` from the Task lifecycle enum; filtering is applied before bounded `offset`/`limit` pagination, and `total`/`nextOffset` describe the filtered result. An unknown or repeated `status` query is rejected as invalid input.
- `PATCH .../tasks/:taskId` creates a new immutable Task Version with expected-version fencing and a `TaskVersionCreated` event.
- `POST .../tasks/:taskId/status` applies one legal transition with expected-version fencing and records `TaskStatusChanged`.
- `GET .../tasks/:taskId/versions` returns immutable version history.

All writes use trusted principal/project context and distinct `task:read` / `task:write` authorization checks. Invalid transitions and stale versions return conflicts. Cross-project related IDs are hidden as not found.

## Verification plan

Tests cover migration upgrade and checksum registration, rollback on invalid schema, foreign keys and CHECK constraints, immutable history, version hash reproducibility, project isolation, invalid transitions, optimistic concurrency, transactional Domain Event failure, backup/restore, and API authorization. Existing migration, planning, Evidence, Acceptance, and Domain Event tests remain in the regression suite.
