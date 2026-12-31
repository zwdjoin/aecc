# AECC MVP-1 Acceptance Engine Design

## Scope and frozen requirements

This slice adds project-level evaluation and explicit acceptance decisions for
an immutable Goal Version. It implements the previously authorized MVP-1 Stage
4 within AECC-PRB-1.0. It does not alter the product baseline or claim MVP-G0
or product acceptance.

Traceability: `MVP-FR-007` (Goal acceptance criteria), `MVP-FR-019` (separate
CI, merge, Task, Goal, and user acceptance states), `MVP-FR-024` (Evidence
links), `PRD-010` (distinct quality-loop outcomes), `PRD-013` (evidence-backed
progress), `PRD-014` (versioned acceptance knowledge), and `NFR-005`
(idempotent retries do not duplicate commands or events).

The first supported subject is a Goal Version. Task acceptance waits for the
AECC Task model. Requirement snapshots remain source observations and may be
linked as Evidence, but their lifecycle or verification values never become an
AECC evaluation or acceptance decision. Evaluations and Acceptance Records do
not mutate Goal execution status; `Achieved` and `User Accepted` remain distinct
facts requiring their own command and lifecycle guard.

## Domain model

### Acceptance Criteria Snapshot

The source is the existing immutable `planning_goal_versions.acceptance_json`.
Creating or retrieving a snapshot copies its criteria array, Goal ID, Goal
Version number, and canonical content hash. The unique identity is
`(project_id, goal_id, goal_version_no)`. The snapshot is immutable and
idempotent: a retry returns the same snapshot; any mismatch with the source
Goal Version is an integrity error. Criteria preserve their stable `id` and
text. A later Goal Version creates a separate snapshot and cannot change an
older Evaluation.

### Acceptance Evaluation

An Evaluation is an immutable assessment against exactly one Criteria Snapshot.
Its command envelope includes a globally unique `command_id` and stable
`idempotency_key`; the persisted row also keeps the canonical request hash.
It stores evaluator principal, method, summary, result, and time. It includes
one result row for every snapshotted criterion and no unknown criterion IDs.
Each row stores the criterion ID and text as evaluated, outcome, rationale,
and zero or more links to exact immutable Evidence Version IDs. Evidence links
must belong to the same Project and Evidence aggregate. Pinning a version
prevents later Evidence status changes from silently changing history.

Criterion outcomes are `satisfied`, `not_satisfied`, `unknown`, and
`not_applicable`. `satisfied` requires at least one linked Evidence Version
whose stored verification status is `verified`; that status is an input gate,
not an automatic claim of sufficiency. An explicit evaluator judgment is still
required. Unverified, rejected, disputed, expired, or missing Evidence cannot
be counted as satisfied. `not_applicable` requires a nonempty reason and a
trusted principal authorized to approve that exception. The application
requires both evaluation and decision permission for an explicit exception.
The approval is bound to the Evaluation, criterion and Goal Version. Missing
reasons or approvals cannot satisfy the criterion. All current criteria are
evaluated; the model has no separate optional-criterion flag.

An authorized decision principal can revoke an approval with a reason. The
revocation is append-only. Historical Evaluations retain their original
approval snapshot, while a new acceptance decision checks that approval is
still active. Older Evaluations without an approval record cannot be used to
accept an exception and must be evaluated again.

The derived Evaluation outcome is `satisfied` only when every criterion is
`satisfied` or explicitly approved `not_applicable`; `not_satisfied` when any
criterion is explicitly `not_satisfied`; otherwise it is `inconclusive`.
Coverage and missing Evidence are returned per criterion and derived from the
fixed links. Re-evaluation appends a new Evaluation; earlier results remain
unchanged.

### Acceptance Record

An Acceptance Record is an explicit authorized decision referencing one
Evaluation. Its command envelope likewise includes `command_id`,
`idempotency_key`, and canonical request hash. It records `accepted` or
`rejected`, the trusted deciding principal, reason, time, and decision version. `accepted` requires a
`satisfied` Evaluation for the same Goal Version. Rejection can record an
inconclusive or not-satisfied Evaluation with a reason. A compare-and-swap
decision version serializes concurrent decisions. New decisions append history
and supersede the previous decision for that Goal Version; they do not rewrite
an old record.

Evaluation and decision commands are idempotent within `(project, command
type, idempotency_key)`. An exact retry returns the originally persisted
result and does not append another row or event, even if later Evaluations or
decisions have advanced the current view. Reusing a key with a different
canonical request hash returns a conflict. The key lookup, request-hash check,
result write, and Domain Event append share one transaction. A retry after an
uncommitted or rolled-back attempt may execute normally because no successful
command record exists. The canonical hash covers project, command type,
resolved principal, expected version, and normalized business payload; it
excludes transport `command_id`, request/correlation timestamps, and the
idempotency key itself. A retry with the same key and semantic request returns
the original command ID and result.

Creating an Evaluation does not create an Acceptance Record. CI success, PR
merge, MAEF Task completion, Evidence verification, and a Requirement source
observation never create an Acceptance Record by themselves.

## Persistence and transaction boundaries

Migration `0007_acceptance_engine.sql` adds:

- Immutable project-scoped Criteria Snapshots with Goal Version composite FKs
  and one snapshot per Goal Version.
- Immutable Evaluation aggregates and per-criterion result rows with unique
  criterion IDs, allowed outcomes, bounded reason/method text, and canonical
  UTC timestamps.
- Immutable Evaluation-to-Evidence-Version links with project-scoped composite
  FKs.
- A per-Goal-Version decision head with a positive CAS version and current
  record pointer, plus append-only Acceptance Records with unique decision
  versions and Evaluation references.
- Command identity and idempotency keys/hashes on successful Evaluation and
  decision rows, unique per Project and command type, with a stored command ID.
- Update/delete rejection triggers for snapshots, Evaluations, results,
  Evidence links, and Acceptance Records; the decision head remains the only
  mutable coordination pointer.

Snapshot creation validates against the persisted Goal Version. Evaluation
creation validates exact criterion coverage, Evidence project/version/status,
and N/A authorization, then writes the Evaluation, result rows, links, and
Domain Event in one Core SQLite transaction. It checks the idempotency key and
canonical request hash first; exact retries return the original Evaluation.
Acceptance decisions validate the Evaluation and CAS the decision head in the
same transaction as the immutable record and Domain Event; exact retries return
the original Acceptance Record. Reusing a key with a different request is
rejected. Command IDs become the Domain Event causation IDs. Any validation,
stale version, or event append failure leaves no partial state or success
event. No external source is fetched inside a transaction.

There is no generic destructive down migration. Migration failure must roll
back atomically. Any future rollback of populated product data uses a separately
verified backup and migration review, not a data-dropping command.

## Application services and API

The injectable planning API uses trusted request context and separate
`acceptance:read`, `acceptance:evaluate`, and `acceptance:decide` permissions.
Evaluator and decider IDs are derived from the resolved server principal, not
request bodies. No production identity adapter is invented in this slice.

Initial operations:

- Ensure/read a Criteria Snapshot for a Goal Version.
- Submit and read paginated Evaluation history, including criterion coverage
  and fixed Evidence Version links.
- Record a decision with expected decision version; read the current decision
  and append-only history.

Goal execution status is not changed by these routes. The API does not expose a
shortcut that converts a successful Evaluation or merged PR into `Achieved` or
`accepted`.

## Validation plan

- Upgrade a populated Core v6 database to v7 without changing Goals, Evidence,
  Domain Events, or prior migrations; reject checksum drift and roll back a
  deliberately failed migration.
- Enforce composite project FKs, unique Goal Version snapshots, immutable
  history, valid criterion/outcome checks, and decision-head constraints.
- Keep a snapshot stable after a newer Goal Version is created; reject foreign
  Goal Versions, missing/duplicate/extra criterion IDs, and malformed criteria.
- Pin exact Evidence versions; reject cross-project links and stale/missing
  versions; distinguish verified, unverified, disputed, expired, and absent
  Evidence without inferring sufficiency.
- Require explicit authorized reasons for `not_applicable` and an explicit
  trusted decider for Acceptance Records.
- Prove Evaluation/decision/Event atomicity, migration rollback, backup and
  restore, and multi-process CAS where only one concurrent decision wins.
- Prove exact Evaluation and decision retries return the first result without
  duplicate rows/events; reject reuse of a key with a different request and
  preserve retry behavior after a simulated uncertain response.
- Preserve Evaluation and decision history across re-evaluation and later
  Evidence versions; prove no path changes Goal execution status or derives
  acceptance from Requirement observations, CI, PR merge, or MAEF status.
- Test API project isolation, permissions, principal projection, pagination,
  conflict responses, and the unconfigured production identity path.

## Deferred

- Task Acceptance, UI, production authentication/identity integration, and
  automatic Goal `Achieved` transitions.
- Automated Evidence sufficiency rules, external Requirement authority
  synchronization, and any change to AECC-PRB-1.0.
