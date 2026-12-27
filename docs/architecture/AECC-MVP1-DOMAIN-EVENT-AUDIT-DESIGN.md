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
