# MVP-3 Workspace Lifecycle and Lease Fencing — Design

> Status: Incremental implementation design, not MVP-G3 acceptance.
> Requirements: AECC-PRB-1.0 (frozen), MVP-FR-014, NFR-003.

## 1. Slice boundary

Add Core SQLite ownership of Workspace lifecycle facts, project/repository association, Task/Run references, and database lease generations. Keep the path itself outside the Domain as an opaque `rootRef`; path containment continues to use the existing read-only Git Worktree identity inspector.

The slice does not create/delete Git Worktrees, run providers, authenticate principals, expose production mutation APIs, or claim that a SQLite lease can stop a process from writing files. Direct filesystem fencing, process discovery, safe cleanup, and formal MVP-G3 acceptance remain separate gates.

## 2. Aggregate and state

`Workspace` is project-scoped and independently versioned. Fields are `id`, `projectId`, `repositoryId`, the project-repository `purpose`, opaque `rootRef`, `kind=git_worktree`, `lifecycleStatus`, `generation`, `version`, timestamps, and optional non-secret `healthCode`.

Supported lifecycle states follow the frozen state model:

`requested → provisioning → ready → in_use → quiescing → releasing → released`

Failure and safety branches include `provisioning_failed`, `degraded`, `recovery_required`, and `quarantined`. `released` is terminal. A reused checkout is a new Workspace identity/generation; this slice does not silently reopen a released record.

The first implementation can persist all defined states, but commands may only advance a state when the transition map and safety guards allow it. Any final `released` transition requires a trusted safety inspection result; without that adapter, the service must keep the Workspace in `releasing`/`recovery_required` rather than infer safety from lease expiry.

## 3. Lease and fencing rules

- Lease mode is `read` or `write`; one or more read leases may coexist, but a write lease conflicts with every active lease.
- A write lease increments Workspace `generation` transactionally and returns `(workspaceId, leaseId, ownerKind, ownerId, generation, leaseVersion, expiresAt)` as its fencing context.
- Every lifecycle/lease command carries expected aggregate/lease versions. Updates use conditional writes in a `BEGIN IMMEDIATE` transaction; stale versions fail without state or event changes.
- Renewal is allowed only for an active, unexpired lease with matching owner, lease version, and Workspace generation. Expiry never renews automatically.
- An expired active lease blocks new leases. It moves to `recovery_required`; the service cannot free it or release the Worktree solely because TTL elapsed.
- A released/recovery-required lease is not a valid write context. A later write lease receives a strictly greater generation; stale generations fail the Core guard.
- A successful Core guard only fences Core commands. The local Runtime/file-operation boundary must check the same generation immediately before a write. That external enforcement is not implemented by this slice.

## 4. Persistence outline

Migration `0012_workspace_lifecycle.sql` adds:

- `runtime_workspaces` with project/repository FKs, status CHECK, monotone generation, aggregate version, and project-scoped root-ref uniqueness.
- `runtime_workspace_leases` with owner reference, mode/state CHECKs, generation/version, expiry/heartbeat/release time, and a partial unique index preventing two active write leases.
- `runtime_workspace_task_links` and `runtime_workspace_run_links` with composite project-scoped FKs; a Run link captures the Workspace generation and optional lease reference used for that Run. Link creation advances the Workspace version and appends its history event in the same transaction.
- Append-only Workspace event records with aggregate version and schema-versioned JSON payloads.

Every mutable row uses a positive version and UTC ISO timestamps. Foreign keys are RESTRICT. Domain/application checks also verify the Repository is linked to the Project and that Task/Run references have the same project. Path strings, credentials, and raw provider payloads are not persisted in these records.

## 5. Commands and safety behavior

The Core/application surface is limited to `createWorkspace`, `transitionWorkspace`, `acquireLease`, `renewLease`, `releaseLease`, `requireCurrentLease`, and `markExpiredLeaseForRecovery`. Each mutation is transactional with an append-only event. These methods are not mounted on the default HTTP app until the trusted PrincipalResolver and AuthorizationPolicy are implemented.

The storage layer cannot establish OS process identity, whether an Agent has exited, Git dirty/untracked state, or whether files were safely preserved. A release inspector must provide authenticated, source-bound evidence before `released`; until then recovery remains conservative. Unknown evidence remains unknown.

## 6. Implementation and verification status

Implemented in this slice: Core SQLite migration 0012, project-scoped Workspace records, guarded lifecycle transitions, append-only Workspace history, immutable Task/Run links, lease acquisition/renewal/release, write-generation fencing, and conservative expiry recovery. The default production HTTP app remains unchanged and does not expose Workspace mutation routes.

Automated coverage includes populated v11-to-v12 migration and rollback, project/repository scope, event immutability, Task-link history atomicity, separate-process writer contention, stale-generation rejection, expiry recovery, quarantine preservation, and backup/restore of recovery state.

Not implemented or accepted here: physical Worktree create/delete, OS process fencing, filesystem write interception, trusted release inspection, authenticated API integration, full Worktree containment/lifecycle acceptance, and MVP-G3. A Core transaction guard only fences Core writes; it cannot stop a process that writes directly to files.

## 7. Remaining verification plan

1. Add invalid Task/Run cross-project and duplicate-link cases if their runtime setup changes.
2. Exercise production filesystem fencing and containment only with a trusted Runtime adapter; the current Core-only test is not evidence for that guarantee.
3. Revalidate lifecycle, lease and release behavior when authenticated API integration or Worktree provisioning is introduced.

These checks validate SQLite/application fencing only. They do not pass NFR-003's full Worktree race, process fencing, path containment, cleanup, or MVP-G3 acceptance criteria.

## Codex 本地执行接线

本地 Codex 执行在持有 Git 工作树独占锁后，绑定工作树的物理身份，获取关联 Run 的独占持久租约，并记录 Attempt 关联。执行期间续期，确认进程组停止后释放。租约过期或身份变化时拒绝接管。物理锁跨 Core 数据目录生效，数据库 fencing token 仅约束 Core 操作，不能撤销已运行进程的文件权限。

取消请求由授权 CLI 写入 Attempt，执行器观察后终止进程组。进程身份未知、仍存活或无法确认停止时保留锁及租约。显式对账要求操作人确认所有后代停止，并核对记录的宿主进程及 Codex 进程组；对账只释放匹配的租约并递增 generation。启动期间锁记录不完整时需要人工调查。

独立进程监督器持有 Codex 进程组。父进程断开或未在租约到期前续期时，监督器终止进程组。该机制适用于仍处于该进程组的执行进程，操作系统无法由此撤销同一用户其他进程的文件权限。无法确认进程组停止时继续保留锁，需人工对账。
