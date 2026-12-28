# MVP-1 ExecutionPlan and Run Management Design

## Requirement trace and scope

This slice supports `MVP-FR-012` (Task/Plan/Run), `MVP-FR-020` (failure recovery), and the traceability and test-realism requirements in `NFR-011` and `NFR-012`. It adds durable execution intent and attempt records on the existing Core SQLite, Task, and Domain Event foundations.

The first slice records an immutable ExecutionPlan, creates a Run identity from that plan, and supports local preparation and cancellation before dispatch. Creating or preparing a Run does not invoke a Provider, Runtime, Workspace, shell command, or external side effect. It cannot claim `Dispatched`, `Running`, `Succeeded`, or `Failed`; those states require Provider/Runtime observations and a later integration slice. This makes Cloud persistence behavior testable without presenting mocks as real Provider validation.

## Domain model

An ExecutionPlan is immutable and project-scoped. It pins the exact TaskVersion ID, version number, and content hash. Its versioned snapshot also records known repository/base SHA, requested Provider/Profile/Runtime/Workspace references, permission and budget envelopes, context, and acceptance criteria. Unavailable external references are stored as explicit `null`/unknown values, not inferred from labels or test fixtures. A plan's content hash covers the normalized persisted snapshot.

A Run is a durable execution intent linked to one immutable ExecutionPlan and therefore one exact TaskVersion. Repeating an idempotent create request returns the original Run. Run aggregate version provides optimistic concurrency for lifecycle changes. Preparation captures a versioned resolved-context snapshot and baseline SHA; it does not prove provider capability or execution. A local cancel before dispatch can be confirmed because no external side effect has been requested.

The persistence contract supports the architecture's future Run states, but this slice only exposes `created`, `prepared`, and `cancelled`. Dispatch, observations, reconciliation, result recording, and terminal execution outcomes remain unavailable until the real Provider/Runtime adapter is integrated.

## Run Attempt lifecycle extension (authorized MVP-1 follow-up)

`Run` is the durable execution intent pinned to one immutable ExecutionPlan. `RunAttempt` is a distinct invocation record under that Run. A Run may have sequential attempts; an attempt is never reset or reused. Retrying a Run therefore preserves its plan and prior attempt history while assigning a new attempt number and ID. This extends the original pre-dispatch-only slice without changing the frozen product baseline.

Attempt creation records a dispatch intent but does not call a Provider or Runtime. The initial `starting` state means only that the intent was recorded. Later states (`dispatched`, `running`, `awaiting_input`, and terminal `succeeded`, `failed`, `cancelled`, `timed_out`, `unknown`, or `reconciliation_required`) require an explicit trusted observation at the application boundary. No test adapter or synthetic observation is a real Provider verification.

Each attempt has its own monotonically increasing version and append-only event history. Commands use expected attempt version plus an idempotency key. A Run has at most one nonterminal attempt. New attempts are allowed only when no attempt exists or the latest attempt is known terminal (`failed`, `cancelled`, or `timed_out`); `unknown` and `reconciliation_required` block retry until reconciliation is implemented. The Run's status is updated in the same transaction as the attempt event and its matching project-scoped Domain Event, so a failed append rolls back both projections. Terminal outcomes keep a versioned result or failure object and optional bounded resource usage; result and failure cannot both be present. Events and terminal outcome snapshots are immutable. Cancellation requests require a nonempty reason.

The existing Run status constraint is preserved as an immutable migration contract. A `timed_out` Attempt projects to Run status `failed`; the Attempt record and event retain the exact timeout status and failure details.

Run-level cancellation remains valid only before any attempt is created. Once an attempt exists, cancellation is an attempt command and must carry its expected version. A cancellation request is not a confirmed cancellation; `cancel_requested` remains nonterminal until an observation confirms `cancelled` or reports another outcome. A timeout observation is terminal only when the runtime reports execution stopped; an uncertain stop must be recorded as `unknown`, not as a safe-to-retry timeout.

The follow-up implementation is limited to the Cloud persistence/domain/API boundary and tests. Observations require the distinct `run:observe` permission and an injected trusted Runtime observation verifier. Without a verifier, the API fails closed with 503; an untrusted observation gets 403. Test verifiers exercise this boundary only and are not real Provider evidence. The implementation does not dispatch a real Provider, add scheduling, choose an authentication vendor, or claim production execution validation.

## Transactions and events

Plan creation writes one immutable plan and `ExecutionPlanCreated` in the same transaction. Run creation writes the Run identity, idempotency receipt, and `RunCreated` atomically. Prepare/cancel use expected aggregate version and append-only transition history plus matching Domain Events in one transaction. A failed event write rolls back the complete command. Idempotency key reuse with different normalized request content conflicts.

Composite foreign keys enforce same-project Task and TaskVersion references. Immutable Plan snapshots, Run transition history, and command receipts reject update/delete. All timestamps use canonical UTC ISO format and all JSON objects have a checked `schema_version`.

## API boundary

- `POST /execution-plans`, `GET /execution-plans/:planId`, and a bounded project-scoped plan list.
- `POST /runs`, `GET /runs/:runId`, and a bounded project-scoped Run list.
- `POST /runs/:runId/prepare` with expected aggregate version, base SHA, and resolved context snapshot.
- `POST /runs/:runId/cancel` with expected aggregate version and a reason; accepted only before dispatch.
- `POST /runs/:runId/attempts` with expected Run version and idempotency key; records a `starting` intent without dispatch.
- `POST /runs/:runId/attempts/:attemptId/observations` with expected Attempt version and idempotency key; requires `run:observe` plus the trusted Runtime verifier.
- `POST /runs/:runId/attempts/:attemptId/cancel` with expected Attempt version; records a cancellation request, not a confirmed stop.
- `GET /runs/:runId` includes at most the first 50 ordered Run transitions and a latest Attempt summary. Run lists do not inline history. `/runs/:runId/transitions`, `/runs/:runId/attempts`, and `/runs/:runId/attempts/:attemptId/events` return bounded pages; Attempt details are available separately.

Use distinct `run:read`, `run:write`, and `run:observe` permissions under trusted project context. Cross-project IDs are hidden as not found, stale versions return conflicts, and no API accepts arbitrary commands or provider process-control fields.

## Migration and verification

Migration `0010_run_management.sql` adds immutable `execution_plans`, project-scoped `execution_runs`, append-only transition history, and idempotency receipts. Migration `0013_run_attempts.sql` adds project/Run-scoped Attempts, append-only Attempt events, an active-attempt uniqueness fence, and immutable idempotency receipts. Check and composite foreign-key constraints enforce lifecycle, version, Run/Attempt identity, plan/Task consistency, canonical time, and versioned JSON.

Tests cover clean migration, populated v9 upgrade, migration failure rollback, same-project TaskVersion constraints, normalized plan hashes, plan immutability, idempotent Run creation, CAS prepare/cancel races, event failure rollback, history integrity, backup/restore, and API authorization. Existing Task, Intervention, Evidence, Acceptance, Domain Event, SQLite, and security suites remain in regression scope. No test in this slice claims a real Provider ran.

Migration `0013` is an upgrade-only schema contract: the older application version does not have a downgrade migration and rejects a database with an unknown applied migration. Rolling back the application binary therefore requires restoring a pre-upgrade database backup; it must not open or rewrite the upgraded database.

## Run Attempt read-only UI

The Task / Run detail view reads the Run transition page and the first bounded Attempt page from the project API. It displays each Attempt's status, immutable terminal result/failure, and resource usage. Attempt event history loads only when requested and uses the API's bounded pages. Further Run transitions, Attempts, and Attempt events load incrementally in the API's stable ascending order; stale asynchronous responses are discarded when the user closes a detail or opens another Run. The UI performs no Run/Attempt writes and does not imply that test fixtures or stored observations represent a real Provider execution.
