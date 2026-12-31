# AECC MVP-1 Domain Event and Event Audit Design

## Scope

This slice adds an append-only local Domain Event log and project/aggregate
queries. It is an audit trail beside authoritative state, not Event Sourcing,
an outbox dispatcher, or a message broker. Existing requirements and lifecycle
semantics remain unchanged.

The first integrations are Vision, Goal, GoalDependency, and Requirement
Reference commands. Each successful state change writes its event in the same
SQLite transaction. Stale, unchanged, rejected, failed, and idempotent duplicate
observations emit no success event. Requirement observations keep their trusted
source and observed-time data in the payload.

## Event envelope

Each event records event ID, project ID, aggregate type/ID/version, event type,
actor, correlation ID, optional causation ID, source, schema version, occurred
time, recorded time, and versioned JSON payload. IDs and routing fields are
indexed. Payloads and actor metadata remain bounded JSON records.

## Transaction and audit behavior

Repository writes append events before committing the same `BEGIN IMMEDIATE`
transaction. If event insertion fails, the state mutation rolls back. Event
rows are immutable. Project and aggregate queries use bounded limit/offset
pagination and project-scoped authorization.

## HTTP and authorization

The injectable planning API exposes project activity and aggregate history with
an explicit `event:read` permission. Event actor identity and correlation ID
come from trusted server request context, never request-body fields. No default
production identity adapter is invented in this slice.

## Deferred work

The initial event catalog is limited to state changes integrated by this slice.
Task, Run, Intervention, and other event families are connected incrementally.
No event is published for a business change that has not been committed. Outbox
delivery and full Event Sourcing remain outside this scope.

## MVP-1 activity coverage

| Activity | Recorded representation |
| --- | --- |
| Project | ProjectCreated for locally bootstrapped projects |
| Vision / Goal | Creation, revision and lifecycle events |
| Requirement | Reference creation and metadata updates; RequirementObserved records a supplied observation time |
| Task | Creation, version revision, status and dependency changes |
| Plan | ExecutionPlanCreated; plans are immutable, adjustments create a new plan |
| Run / Attempt | Run creation, preparation, cancellation and attempt start/status events; attempt details are in the Run payload |
| Evidence | Creation and verification/status events |
| Acceptance | Criteria snapshot, evaluation, decision and applicability revocation |
| Human intervention | Opened, resolved and dismissed |
| Git commit | ArtifactRegistered can record a reported commit reference. Automatic Git commit observation is deferred |

Project queries are paginated and can filter by Task, Requirement and Run through
persisted project relationships. The Run filter also includes its Plan. Evidence
and artifact events appear in filtered results when linked to the selected
business objects. Event source identifies the AECC recording operation. An
artifact registration or requirement observation does not establish that an
external action occurred. Compare occurred and recorded timestamps and inspect
the event type and payload for provenance. Imported history is not backfilled.
Restart persistence and scoped queries are covered by project activity tests.
