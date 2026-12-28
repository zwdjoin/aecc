# MVP-1 ExecutionPlan and Run Management Design

## Requirement trace and scope

This slice supports `MVP-FR-012` (Task/Plan/Run), `MVP-FR-020` (failure recovery), and the traceability and test-realism requirements in `NFR-011` and `NFR-012`. It adds durable execution intent and attempt records on the existing Core SQLite, Task, and Domain Event foundations.

The first slice records an immutable ExecutionPlan, creates a Run identity from that plan, and supports local preparation and cancellation before dispatch. Creating or preparing a Run does not invoke a Provider, Runtime, Workspace, shell command, or external side effect. It cannot claim `Dispatched`, `Running`, `Succeeded`, or `Failed`; those states require Provider/Runtime observations and a later integration slice. This makes Cloud persistence behavior testable without presenting mocks as real Provider validation.

## Domain model

An ExecutionPlan is immutable and project-scoped. It pins the exact TaskVersion ID, version number, and content hash. Its versioned snapshot also records known repository/base SHA, requested Provider/Profile/Runtime/Workspace references, permission and budget envelopes, context, and acceptance criteria. Unavailable external references are stored as explicit `null`/unknown values, not inferred from labels or test fixtures. A plan's content hash covers the normalized persisted snapshot.

A Run is one attempt identity linked to one immutable ExecutionPlan and therefore one exact TaskVersion. Repeating an idempotent create request returns the original Run. A retry creates another plan and a new Run ID; historical attempts are never reset or reused. Run aggregate version provides optimistic concurrency for lifecycle changes. Preparation captures a versioned resolved-context snapshot and baseline SHA; it does not prove provider capability or execution. A local cancel before dispatch can be confirmed because no external side effect has been requested.

The persistence contract supports the architecture's future Run states, but this slice only exposes `created`, `prepared`, and `cancelled`. Dispatch, observations, reconciliation, result recording, and terminal execution outcomes remain unavailable until the real Provider/Runtime adapter is integrated.

## Transactions and events

Plan creation writes one immutable plan and `ExecutionPlanCreated` in the same transaction. Run creation writes the Run identity, idempotency receipt, and `RunCreated` atomically. Prepare/cancel use expected aggregate version and append-only transition history plus matching Domain Events in one transaction. A failed event write rolls back the complete command. Idempotency key reuse with different normalized request content conflicts.

Composite foreign keys enforce same-project Task and TaskVersion references. Immutable Plan snapshots, Run transition history, and command receipts reject update/delete. All timestamps use canonical UTC ISO format and all JSON objects have a checked `schema_version`.

## API boundary

- `POST /execution-plans`, `GET /execution-plans/:planId`, and a bounded project-scoped plan list.
- `POST /runs`, `GET /runs/:runId`, and a bounded project-scoped Run list.
- `POST /runs/:runId/prepare` with expected aggregate version, base SHA, and resolved context snapshot.
- `POST /runs/:runId/cancel` with expected aggregate version and a reason; accepted only before dispatch.

Use distinct `run:read` and `run:write` permissions under trusted project context. Cross-project IDs are hidden as not found, stale versions return conflicts, and no API accepts arbitrary commands or provider process-control fields.

## Migration and verification

Migration `0010_run_management.sql` adds immutable `execution_plans`, project-scoped `execution_runs`, append-only transition history, and idempotency receipts. Check and foreign-key constraints enforce lifecycle, version, plan/Task consistency, canonical time, and versioned JSON.

Tests cover clean migration, populated v9 upgrade, migration failure rollback, same-project TaskVersion constraints, normalized plan hashes, plan immutability, idempotent Run creation, CAS prepare/cancel races, event failure rollback, history integrity, backup/restore, and API authorization. Existing Task, Intervention, Evidence, Acceptance, Domain Event, SQLite, and security suites remain in regression scope. No test in this slice claims a real Provider ran.
