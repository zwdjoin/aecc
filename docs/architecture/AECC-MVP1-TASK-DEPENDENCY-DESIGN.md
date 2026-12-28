# AECC MVP-1 TaskDependency design

Status: implementation design for the authorized MVP-1 TaskDependency slice. AECC-PRB-1.0 remains frozen; this document does not change the acceptance baseline.

Related baseline: MVP-1 includes `TaskDependency` in `docs/MVP-DETAILED-PLAN.md`; the Core model defines it as a project-scoped execution dependency, the persistence design requires cycle checks, and the command/event model names `AddTaskDependency` / `TaskDependencyAdded`.

## 1. Scope

Persist directed Task prerequisites, expose them through the existing injectable Planning API, report their current satisfaction, and prevent an unresolved blocking prerequisite from being advanced into execution or a Run being prepared. Reuse the Task aggregate, Domain Event store, Core SQLite transaction boundary, and trusted project authorization already in place.

This slice does not dispatch a Provider, add automatic Task completion, infer a completion result from a PR/CI/MAEF record, create a dependency scheduler, or change the default `createApp()` identity boundary. Task completion remains unavailable until its separate Evidence contract exists.

## 2. Dependency semantics

An edge is stored as `(dependentTaskId, prerequisiteTaskId)`: the dependent Task waits for the prerequisite Task. The only initial dependency type is `blocking`. A dependency carries one explicit satisfaction condition:

- `approved`: satisfied while the prerequisite is approved or has progressed through ready, queued, in-progress, awaiting-decision, or reviewing.
- `ready`: satisfied while the prerequisite is ready or has progressed through queued, in-progress, awaiting-decision, or reviewing.

`proposed`, `blocked`, `failed`, `cancelled`, and `reconciliation_required` do not satisfy either condition. `completed` is not offered as a condition because the current Task API intentionally has no completion evidence contract. Satisfaction is a live projection of Task status, not an acceptance decision and not a durable assertion.

## 3. Persistence and transaction rules

Migration `0011_task_dependencies.sql` adds a current-edge table and idempotent command receipts. Composite foreign keys keep both endpoints in the same Project; a CHECK rejects self-dependencies; a unique project/dependent/prerequisite key prevents duplicates. Existing Task rows gain no new required values and migration `0011` does not rewrite Task versions.

Add/remove uses the dependent Task's `expectedVersion` CAS. In one immediate SQLite transaction the repository validates project ownership and editability, checks the dependency graph for a cycle, mutates the edge, advances the dependent Task aggregate version, writes an idempotent command receipt, and appends `TaskDependencyAdded` or `TaskDependencyRemoved`. A stale version or same idempotency key with a different normalized request is a conflict. Any constraint or Domain Event failure rolls back all writes.

Dependency edits are allowed before execution (`proposed`, `approved`, `ready`, or `blocked`). Adding an unsatisfied edge to an `approved` or `ready` Task is rejected; the Task must first be returned to `blocked`. Removing an edge is allowed before queueing. Tasks already queued or executing cannot have their dependency set rewritten. This keeps an active Run from silently changing its prerequisites.

## 4. Runtime gates

- Transitioning a Task to `approved`, `ready`, `queued`, or `in_progress` checks every blocking dependency inside the same transaction as the Task status CAS. This preserves the Core `ApproveTask` dependency-check contract.
- Run creation and preparation check the current Task dependency set in their own transaction. A Run cannot move toward dispatch while any condition is unsatisfied. A dependency added after a plan is created is therefore observed before the Run is created/prepared.
- Existing running work is not automatically cancelled or rewritten if a prerequisite later becomes blocked. The dependency query reports the live unsatisfied edge; no Provider dispatch or automatic status propagation is introduced.

If a future Task completion evidence contract enables `completed`, the rule for whether that status permanently satisfies existing `approved`/`ready` dependencies must be decided and tested in that separate slice. This design does not make that decision in advance.

## 5. API

Under the existing injectable `/api/v1/projects/:projectId` Planning API:

- `GET /tasks/:taskId/dependencies` returns the dependent Task's current edges, prerequisite status, satisfaction condition, computed satisfaction, and the Task aggregate version.
- `POST /tasks/:taskId/dependencies` accepts `prerequisiteTaskId`, `condition`, `expectedVersion`, and `idempotencyKey`.
- `DELETE /tasks/:taskId/dependencies/:dependencyId` accepts `expectedVersion` and `idempotencyKey`.

All routes require `task:read` or `task:write` and use the existing trusted Principal and project context. A missing or cross-project endpoint is returned as not found. The default server does not manufacture an identity or mount the Planning API without its existing trusted dependencies.

## 6. Verification

Migration tests cover upgrade, foreign keys, CHECK/unique constraints, and rollback. Repository tests cover same-project scope, self/duplicate rejection, cycle prevention, live satisfaction, idempotent replay/mismatch, stale CAS, event atomicity, concurrent graph writes, backup/restore, and unchanged Task version history. Application/API tests cover authorization, project isolation, input errors, status gates, and Run create/prepare gates. The full existing `npm run check` and build remain required.

## 7. Acceptance boundary

Passing these tests establishes the engineering behavior of this slice only. It does not mark any Goal achieved, any Requirement formally accepted, or MVP-G0 passed. The UI/default-runtime path remains separate until a trusted application identity resolver is available and verified.
