# AECC MVP-1 GoalDependency Design

## Scope and requirements

This slice implements the project-scoped dependency DAG between Goals. It keeps
dependency edges separate from the parent/child Goal Tree and does not change
AECC-PRB-1.0. It covers persistence, typed edges, graph version fencing, cycle
prevention, scoped service/API operations, and database-backed tests.

## Domain model

`GoalDependency` has an immutable identity, project ID, predecessor Goal ID,
successor Goal ID, type, optional versioned JSON condition, and creation time.
The supported types are `prerequisite`, `blocking`, `collaboration`, and
`outcome`. They respectively declare ordering, an explicit blocker relation,
coordinated work, and an outcome contribution. Edges point from predecessor to
successor. This slice persists and returns those declarations; it does not
derive readiness or alter either Goal's lifecycle status.

Dependency satisfaction is currently `unknown`. Neither an edge nor a Goal's
execution status proves that its requirement has been met. A later Acceptance
Engine/Evidence Registry slice may supply a verifiable determination. This slice
does not mutate Goal status or emit a durable domain event.

## Persistence and consistency

Migration 0004 adds a per-project dependency graph version and a relation table.
Composite foreign keys bind both endpoints to the same project. CHECK and UNIQUE
constraints reject invalid types, self edges, duplicate typed edges, and
malformed condition JSON. `BEGIN IMMEDIATE` serializes graph updates. A caller
provides the expected graph version; the transaction checks it, detects whether
the proposed edge closes a path, inserts/deletes the edge, then increments the
graph version atomically. Stale graph versions return a conflict.

## API and authorization

Operations are exposed under the existing project-scoped planning API. They use
the injected trusted identity and existing `goal:read`/`goal:write` permissions.
The project ID always comes from the route context. Endpoints create, list/query,
and remove dependencies. A graph query returns nodes and typed edges separately
from Goal Tree parent-child relations.

The default server still has no configured production identity adapter. This
slice does not invent one or add a UI that would call the API with a fabricated
principal. UI integration remains blocked until the project provides a safe
production identity/authentication decision.

## Verification boundary

Tests use the production `CoreDatabase` and `better-sqlite3` adapter. They cover
migration upgrade and atomic failure rollback, constraints, project isolation,
cycle detection, stale graph versions, concurrent writes, CRUD/query behavior,
and separation from Goal Tree relations. Blocker propagation and satisfaction
evaluation are deferred until verified Acceptance/Evidence semantics exist; this
slice exposes declared edges with satisfaction `unknown`. They do not establish
acceptance of MVP-G0.
