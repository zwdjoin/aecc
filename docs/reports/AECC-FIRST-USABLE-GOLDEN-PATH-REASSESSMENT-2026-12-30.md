# AECC First Usable Version — Baseline Reassessment & Golden Path

审查日期：2026-12-30  
仓库：`zwdjoin/aecc`  
审查基线：远端 `origin/main`，`350306f615dc11cb79da9f6bbfb1724e268af60d`  
需求基线：AECC-PRB-1.0（Frozen；本报告不修改它）

## 1. 摘要与结论

项目已拥有覆盖 Project、Goal、Requirement Reference、Task、ExecutionPlan、Run/Attempt、Workspace 生命周期、Authorization、Evidence、Acceptance 和 Human Intervention 的多个持久化模块及 API。主线 CI 在当前基线通过，PR #78–#80 和 #83 已合并。

但目前还没有贯穿默认生产启动路径的可信宿主身份提供器，没有将持久化 Run/Attempt 接到 Codex 进程启动和事件对账，没有由 AECC 创建/隔离 Worktree 的生产执行路径，也没有 Tauri Desktop。管理 API 和页面存在不等于用户能完成真实研发任务。首发的关键路径是把现有领域能力接在一个安全的本地执行入口上，而不是继续添加管理对象。

当前 Cloud 的 `codex --version` 实测为 `codex-cli 0.172.0-alpha.2`。现有 CLI 执行能力的精确历史门禁为 `0.166.0`；0.172 alpha 的 CLI JSON 执行、取消和恢复仍是 UNKNOWN。此次只运行了版本命令，没有登录、没有启动 Provider 任务。真实 Provider 闭环仍未验证。MVP-G0 仍为 OPEN / NOT YET PASSED；正式验收未完成。

## 2. 最新项目与工作区基线

- Cloud Environment 状态为 running/connected；当前正式 checkout 是 `/workspace/aecc`。环境源配置版本与最新发布配置版本不同，故不能据此断言新 Task 恢复配置一致；当前 Task 已观察到环境运行。
- 工作区远端 `origin/main` 已实际 fetch 到 `350306f615dc11cb79da9f6bbfb1724e268af60d`。根工作区起始干净；本报告和本轮单一功能分支在主线核对后才建立。AECC 根目录及其上级未发现 `AGENTS.md`；项目适用规则来自冻结基线、架构文档、MAEF Skill 和用户指令。
- Node `v24.22.3`，npm `11.19.0`，MAEF `0.5.21`。Cloud 本地 Codex CLI 为 `0.172.0-alpha.2`。未查询登录状态或触碰凭证。
- 当前 main 最近提交链包含 PR #78（`566f259f6e5884ab475e9ff0978c37097bcbadde`）、#79（`2b13a4cd30ec7c8b127cf56cd5805659eb33c990`）、#80（`350306f615dc11cb79da9f6bbfb1724e268af60d`）和文档 PR #83（`9e04f06420ac07275efeb148e3cad4c10b7b84e8`）。main CI run `52695734846` 对 `350306f...` 为 success。
- 实时 GitHub 查询时没有开放 PR。PR #67 与 #68 已 CLOSED、未合并；#68 的 PR 说明明确指出其项目注册集成被 #79 取代。#78、#79、#80 和 #83 已 MERGED。PR #13（旧受控委派）已 MERGED，但其当前 MAEF 测试仍有 stale/NOT_RUN 状态，不能直接当作本轮黄金路径验证。
- 当前共 5 个 Worktree：根 `/workspace/aecc`；`aecc-evidence-center-ui`；`aecc-first-usable-core-bootstrap`；`aecc-core-project-store-integration`；`aecc-production-api-authorization`。除根外，后 3 个关联分支的 PR 已合并或关闭，已不再是活跃 PR checkout；它们各自仍有未跟踪 `.maef/runtime/`，production auth 还保留 `node_modules/`。这些资料未检查到足以删除的证据，因此本轮保留。Evidence Center 服务位于对应 worktree，当前 HTTP 3214 返回 200 且 Node/tsx 进程仍在使用。没有清理或覆盖任何一个工作区。

## 3. 功能能力矩阵

状态定义：IMPLEMENTED 指代码存在；INTEGRATED 指接入当前产品/默认调用路径；TESTED 指存在自动化测试；VERIFIED 仅表示有适用的实际运行/CI 证据；ACCEPTED 只表示正式产品验收。CI 通过不会自动提升为 ACCEPTED。

| 能力 | IMPLEMENTED | INTEGRATED | TESTED | VERIFIED | ACCEPTED |
|---|---|---|---|---|---|
| Core / SQLite / Bootstrap | Core DB、迁移、仓库、备份恢复、项目注册及首次 Owner 事务存在；`server/index.ts` 默认创建 Core。 | SQLite/Core/Planning API 已接入默认服务；Bootstrap 业务服务存在，但默认启动没有注入 Trusted Host Identity / Credential Vault，故首次初始化会拒绝。 | 数据库、迁移、约束、事务、恢复和 bootstrap 测试存在；main CI 成功。 | Cloud 自动化检查通过；未完成真实桌面安装、系统身份和重启恢复闭环。 | 否 |
| Principal / Membership / Grant / Authorization | principal contract、credential adapter、membership、grant、delegation ceiling 和 API policy 存在。 | 生产路由使用统一身份/授权入口，未配置可信 identity 时 fail-closed。 | 路由覆盖、越权、撤销等测试存在；PR #78/#79 CI 成功。 | 安全策略的测试路径有证据；真实宿主身份未接入/验证。 | 否 |
| Project / Goal / Requirement | SQLite Project registry、Goal Tree/versions、Requirement Reference/snapshot、Goal Dependency API 存在。 | Core API 和部分 Goal UI 已接入；受保护请求仍需要未提供的可信 identity。 | repository/API/UI 自动化测试存在。 | Cloud CI 证据适用于代码；没有首次安装后的真实用户流程。 | 否 |
| Task / Dependency | Task lifecycle、版本、依赖、事件、阻塞摘要和查询 API 存在。 | Task API 和只读 Task/Run Board 可用；Task/Goal/Requirement 的完整用户操作不是首发贯通路径。 | 单元/API/页面测试存在。 | Cloud CI 通过；真实研发执行尚未经过 Task dispatcher。 | 否 |
| ExecutionPlan / Run / RunAttempt | 不可变 Plan、Run/Attempt 状态机、事件、失败/取消/未知状态和 API 存在。 | 持久化读写 API 已接入；没有将这些对象与 Provider process start/cancel/reconcile 绑定的生产 orchestration。 | state/repository/API 测试存在。 | 仅持久化行为有测试验证；真实 Provider Run 未验证。 | 否 |
| Provider / Codex | App Server 只读适配器、CLI JSON snapshot collector、精确版本 Capability Snapshot、旧受控委派代码存在。 | Agent/Runtime 页面可显示 allowlisted 元数据；旧委派仍是独立 JSON 记录路径，不是 canonical RunAttempt dispatcher。 | provider contract、解析、超时/失败和 capability 单测存在。 | 当前 CLI 真实执行 NOT_RUN；本轮 `codex --version` 仅验证本机输出版本，不验证任务执行。0.172 alpha CLI JSON 能力 UNKNOWN。 | 否 |
| Local Runtime | LocalRuntime identity/enrollment、Agent Binding 和委派上下文模型存在。 | identity 领域存在，但生产服务默认不注入宿主身份，且进程身份未绑定到 RunAttempt 执行入口。 | identity/binding/delegation 测试存在。 | 旧 PR #13 有历史受控委派真实运行记录；当前必需真实 Turn 记录是 NOT_RUN，旧测试 stale。 | 否 |
| Workspace / Worktree / Lease / Fencing | SQLite Workspace lifecycle、Lease generation、fencing、Git Worktree identity inspection 和只读状态 API 存在。 | 绑定/状态读取有 API；Core Workspace 生命周期没有物理创建/分配 Git Worktree 并供 Provider 运行的生产接线。 | lease/fencing、identity、路径检查有自动化覆盖。 | 未完成真实进程 fencing、物理隔离、异常恢复与成果保护的完整安全验收。 | 否 |
| Evidence Registry / Acceptance | Artifact/Evidence 引用、版本和验证观察、Acceptance criteria evaluation 与显式决策记录存在。 | API/UI 可查询/记录；没有从当前真实 Run 自动采集差异、测试、Review、PR/CI 并绑定最终证据的完整管道。 | Evidence/Acceptance API、约束与 UI 测试存在。 | 只证明这些数据对象/操作的自动化路径；正式首发验收未发生。 | 否 |
| Human Intervention | Intervention/decision lifecycle、UI 和 API 存在。 | 人工决策可持久化；与 Provider 阻塞、执行授权撤销、cancel/reconcile 的全链路关联不完整。 | 领域/API/页面测试存在。 | 没有实际 Run 期间的人机协作 E2E。 | 否 |
| CLI / Desktop / API | 安全只读 CLI 命令与 Express/React 产品入口存在；无 `src-tauri` desktop implementation。 | CLI API credential provider 仍是可选注入，默认没有可信 provider；`auth bootstrap` 命令明确不发送特权请求。Tauri/macOS 生命周期未接入。 | CLI/API/React 测试及 main CI 通过。 | Cloud CLI/服务可观察；macOS 安装、IPC、Keychain、sidecar、升级回滚均未验证。 | 否 |

### 证据定位

- 默认启动与可选 host identity：`server/index.ts`、`server/core-bootstrap.ts`、`server/local-bootstrap.ts`。
- 授权路由：`server/app.ts` 的 `APP_AUTHORIZATION_ROUTES`；Planning routes 位于 `server/planning-api.ts`。
- Plan / Run / Attempt：`server/execution-runs.ts`、migration `0010_run_management.sql` / `0013_run_attempts.sql`。
- Codex：`server/codex-adapter.ts`、`server/codex-cli.ts`、`server/provider-capabilities.ts`、`server/delegation.ts`。
- Workspace：`server/workspace-lifecycle.ts`、`server/git-worktree-identity.ts`、`server/execution-policy.ts`。
- Evidence / Acceptance / Interventions：`server/evidence-registry.ts`、`server/acceptance-engine.ts`、`server/human-interventions.ts`。
- Desktop：`package.json`、`server/index.ts`、`src/`；仓库当前无 Tauri 宿主项目。
- 需求来源：`docs/PRODUCT-REQUIREMENTS-BASELINE.md` MVP-FR-001/002/009/012–024 和 NFR-001/002/003/004/005/007/008/011/012；`docs/MVP-DETAILED-PLAN.md` MVP-0–MVP-8；`docs/AECC-FIRST-USABLE-VERSION-PLAN.md` 与 Backlog 是 2026-12-29 候选计划，需按当前 main 更新理解，不覆盖冻结基线。

## 4. Golden Path 详细设计

选用一个临时、隔离、专用的测试 Git 仓库（不使用 AECC 仓库或用户真实项目）；在 AECC 中创建需求“为小型 CLI 工具增加一个带参数校验的选项”，要求实现、单元测试和 README 更新。用户只批准该 Project、Task 和 Worktree 范围内的读取/写入/测试；PR 创建和外部写入权限按正式策略单独授权。

| 步骤 | 需要发生的产品行为 | 现有可复用能力 | 仍缺的闭环 |
|---|---|---|
| 1. Project | 创建项目并绑定测试仓库，持久化 owner/membership。 | Project registry、Core Project Repository、PR #79 Bootstrap transaction。 | 默认 Trusted Host Identity 未注入；当前 API 在生产路径 fail-closed。 |
| 2. Requirement | 保存权威来源、版本、观察时间和验收快照；关联 Goal。 | Requirement Reference、snapshot、Goal links API。 | 首发 UI 和真实用户 identity path。 |
| 3. Task | 从 Requirement 创建 Task，冻结 Definition of Done、允许路径、依赖。 | Task/version/dependency API 和只读列表。 | 可编辑/创建用户流与完整需求追踪体验。 |
| 4. Plan | 基于当前 Task Version 生成不可变 ExecutionPlan，展示目标、diff 预期、provider/runtime/workspace、权限及预算。 | Plan snapshot/hash、Run model、prepare endpoint。 | 可靠 preflight 与计划 review UI。 |
| 5. Authorization | 用户明确确认计划和具体 grant；授权带项目、动作、资源、期限、撤销、审计。 | membership/grant/authorization policy 与 Intervention。 | Tauri host 到 Core 的真实 principal 解析；Run start 前后再授权。 |
| 6. Workspace | 用 Git 原生命令在专用仓库下创建 linked worktree，校验 common-dir/HEAD/repository/branch/root；获得 lease/fencing。 | Workspace lifecycle、Git identity checks、containment policy。 | 物理 Worktree manager、process binding、未提交保护与实际 fencing。 |
| 7. Codex start | 按精确版本和能力 gate 启动受支持 CLI，stdin 传入任务，不把 prompt/secret 放入 argv/log。 | 旧受控 `codex exec --ephemeral --json` 路径和 capability model。 | 支持版本判定、执行统一到 RunAttempt、生产凭证交接；当前 0.172 alpha 未通过 CLI gate。 |
| 8. Session / event | 原生 Session ID 与 Run/Attempt 绑定；白名单解析事件/终态/用量，丢弃 raw prompt/response。 | `projectCliEvent`、snapshot projection、只读 App Server metadata。 | 真实执行事件接入 RunAttempt，去重与时间/来源/顺序持久化。 |
| 9. Persist / control | 创建 Attempt 后按外部执行事实推进；失败、cancel race、timeout、crash 进入明确终态或 reconciliation。 | RunAttempt transition model 与 cancel/reconcile 状态。 | Provider process supervisor、实际 cancel、进程退出后对账/恢复。 |
| 10. Collect change | 保存 worktree diff、文件清单、base SHA、commit 和安全诊断。 | Worktree identity 与 Evidence Registry 引用。 | Run 完成后物理状态收集；不覆盖用户已有未提交内容。 |
| 11. Test / Review | 在同一隔离仓库运行测试；独立 reviewer 基于实际 diff/head 复核，修复后回归。 | MAEF 单 Task 测试证据、Run/Attempt、Intervention。 | Runner/Reviewer assignment 与真实结果证据接线。 |
| 12. PR / CI | 由用户授权后创建 PR，读取精确 PR Head、检查与 CI 状态；禁止按旧 head 判成功。 | GitHub read-only snapshot adapter。 | GitHub write/create PR adapter 与当前 head/check association。 |
| 13. Evidence / Acceptance | 注册 Run、Session、diff/commit、测试、Review、PR/CI 及 hash/source/time；按 pinned Goal Version criteria 评估并由用户作出显式 acceptance decision。 | Evidence Registry 和 Acceptance Engine。 | 从真实执行自动生成/关联证据；用户身份/Grant 与决策接线。 |
| 14. Restart recovery | 重启 AECC 后从 DB 恢复 Run/Attempt/Workspace/Lease 状态；未知 Provider 结果先 reconcile，不重派。 | 持久状态机、reconciliation-required 状态。 | Runtime 实际重启/进程探测/Worktree fencing 集成及故障注入。 |

硬安全边界：不将 loopback/Origin 当用户身份；默认无身份拒绝受保护操作；不在项目以外执行；path/symlink/common-dir 校验失败则拒绝；权限撤销影响后续操作；不盲目重试 Unknown；不自动删除有成果 Worktree；不用模拟 Provider 结果当真实证据。首发只单用户、单 Agent、Local Runtime、Codex；Tauri native communication 优先，不强制建立额外 IPC 服务，不强制将 Keychain 作为开发前置，也不纳入 Claude/Remote/multi-agent orchestration。

## 5. P0–P4 最短依赖路径与 Task 验收

```text
P0 baseline + production Host Identity / first owner
 ├─ P1 Codex exact-version preflight → process adapter / Session-event bridge
 ├─ P2 physical Worktree manager → process-bound Lease/Fencing
 └─ P3 canonical Run dispatcher (depends P0 + P1 + P2)
      → tests/review/PR/CI evidence → Acceptance
           └─ P4 Tauri first-launch + sidecar + recovery, then macOS release gate
```

| Phase / Task | Dependency | Definition of Done / Acceptance Criteria |
|---|---|---|
| **P0-A — rebase baseline & startup smoke** | none; ongoing review | latest main/CI/PR/worktrees/MAEF reconciled; default `server/index.ts` Core graph confirmed; default bootstrap/auth fail-closed state documented; no duplicate project model or migration. |
| **P0-B — trusted local user and first-owner product path** | P0-A | A local host-backed HumanUser can initialize once, receive a protected opaque credential via the chosen host communication, and regain identity after restart; no client-supplied ID/role can claim Owner; no configured host adapter means fail-closed; database persists identity/owner. Acceptance requires integration test through real default service path and a platform-backed validation, not just injected memory test provider. |
| **P1-A — Codex CLI version/capability preflight** *(first batch)* | P0-A only | `aecc provider codex probe` reports installed/version/unknown status using bounded `execFile` (`shell:false`, timeout/output cap), runs no auth or task, emits no raw stderr or secrets; exact version is fed into existing capability snapshot; 0.166.0 only reports historically evidenced partial capabilities; 0.172 alpha CLI JSON remains UNKNOWN; missing/unrecognized/timeout is explicit. Tests cover parse, missing binary, failure and timeout; actual Cloud CLI version command is recorded separately from unit tests. |
| **P1-B — canonical Codex RunAttempt adapter** | P0-B, P1-A, P2-A minimum | One authorized Run starts a fresh Attempt in a verified isolated workspace; exact binary/version gate; true child PID/Session ID linkage; redacted event/result persistence with idempotency; real success/failure/cancel outcomes. Mock/contract tests cannot satisfy real Provider acceptance. |
| **P2-A — physical Worktree provisioning and recovery** | P0-A; Run linkage may follow P1-A | On dedicated disposable repos, create/reuse/check Worktree with repository/common-dir/branch/path/symlink checks; protect pre-existing changes; report Git state. Positive and adversarial fixtures pass; actual operations use Git native commands. |
| **P2-B — process lease/fencing and cleanup eligibility** | P2-A, P1-B | Lease generation tied to trusted Runtime/process; stale holder cannot write via AECC runner; process death/lease expiry enters quarantine/reconcile; cleanup preserves dirty/untracked/unpushed/PR/recovery assets; no time-only delete. |
| **P3-A — Task→Plan→Authorize→Workspace→Run orchestration** | P0-B, P1-B, P2-B | Human-reviewed immutable plan; authorization decision rechecked at launch and sensitive actions; Run/Attempt and provider events are one canonical history; idempotent cancel/reconcile/restart. |
| **P3-B — quality, delivery, evidence and acceptance** | P3-A | Isolated test run, independent Review, correction/regression, user-authorized PR, current-head CI read, immutable provenance evidence, pinned Goal-Version evaluation and explicit user decision. A successful Run does not imply acceptance. |
| **P4-A — Desktop first launch / packaging / recovery** | P0-B and P3 golden path; overlaps preparation | Tauri host/sidecar starts the same Core path; local native communication carries trusted user context; clean install, restart, upgrades and rollback preserve data. Complete macOS tests for IPC/permissions, Keychain choice, signing/notarization and lifecycle. |

Dependencies are product-functional gates, not a demand to finish unrelated historical MAEF revalidation before independent work. Do not build account/organization systems, remote execution, Claude, permanent agent teams or scheduler ahead of the Golden Path.

## 6. MAEF ↔ GitHub reconciliation

- MAEF CLI is 0.5.21. `maef progress check --project .` returned exit 0 / `VALID_WITH_HISTORICAL_WARNINGS`, issues 0. `maef progress recover --project . --summary` returned exit 1 / `NEEDS_REVALIDATION`, `ready_to_resume=false`, but its next-action text still claims PR #76/#77/#78 are open/unmerged. Live GitHub shows #76/#77 merged and #78 merged; this is stale recovery prose, not current PR state.
- `maef progress tasks` default all-task query returned `MALFORMED` (QUERY_FAILED/_Malformed); individual `--task-id` queries for the 49 task records return OK. Lower evidence-limit and 4 MiB output cap did not resolve the aggregate query. No ledger data was changed to workaround this read-only query/output issue.
- Six tasks remain VERIFYING, and their required evidence is not current:
  - `TASK-CONTROLLED-DELEGATION` — CHECK and UI E2E PASS but STALE; required REAL-TURN is NOT_RUN/UNKNOWN.
  - `TASK-MVP1-AGENT-DELEGATION-CEILING` — BUILD/CHECK/TEST PASS but STALE.
  - `TASK-MVP1-AUTHORIZATION-GRANT-LIFECYCLE` — BUILD/CHECK/TEST PASS but STALE.
  - `TASK-MVP1-LOCAL-IDENTITY-ADAPTER` — BUILD/CHECK/TEST PASS but STALE.
  - `TASK-MVP1-LOCAL-RUNTIME-IDENTITY` — BUILD/CHECK/TEST PASS but STALE.
  - `TASK-MVP1-PRODUCTION-API-AUTHORIZATION-COVERAGE` — MAEF check/build/check PASS but STALE; required Task record has no PR reference although PR #78 merged.
- Mainline includes #79 and #80, but the current MAEF task list has no dedicated Bootstrap/CLI-first Task records. Their PR merge/CI facts are verified from GitHub; no MAEF Task or product acceptance is inferred from that.
- Raw test records and historical results were not edited; no task was set DONE. Correct recovery requires native MAEF revalidation on applicable descendant inputs and legitimate task linking. PR merge SHA and CI are separate facts.

## 7. First batch started: Codex preflight

Scope is deliberately small and does not claim a real Provider run. It implements a no-login local CLI version/capability check using the current CLI and existing `codexCapabilitySnapshot`; it does not change the provider compatibility allowlist or mark 0.172 alpha supported. It is tied to existing frozen requirements MVP-FR-015 and MVP-FR-016 plus NFR-007 and NFR-011. No new formal product requirement is introduced.

First MAEF engineering Task: `TASK-MVP1-CODEX-VERSION-CAPABILITY-PREFLIGHT`. Acceptance is the P1-A row above. Changes are restricted to version probe, CLI output, tests, this report and MAEF evidence. No user login, Provider task, project data or user repository is accessed. Implementation provides bounded `execFile('codex', ['--version'])`, exact version parsing, redacted failure categories, and JSON/human CLI output. Validation: focused CLI/version tests passed 18/18; `npm run build` passed; `npm run security:check` passed; the real version-only probe reported `0.172.0-alpha.2`, all CLI JSON capabilities UNKNOWN, `executionAttempted:false`, and `authenticationUsed:false`. Full `npm run check` returned failure: 245/246 tests passed, with one unrelated existing local-identity revocation test failing because its hard-coded expiry `2026-12-30T07:00:00Z` was already in the past when run at `07:25Z`. The failure reproduced in isolation; this batch does not modify that out-of-scope test. A clean full check is therefore not established. Record results against the final implementation SHA, run a final mainline CI through a PR, and leave that PR unmerged unless applicable authorization says otherwise. Real Codex start/cancel/recovery remains NOT_RUN until a valid login and supported real environment are available.

## 8. State limits and decisions

- Formal AECC-PRB-1.0 is unchanged; no PRB Change Proposal is needed for this subtask.
- MVP-G0 stays OPEN / NOT YET PASSED.
- No PR merge, production publish, migration of user data, real Codex login, or destructive test is included.
- macOS/Tauri identity and package acceptance remain deferred to an actual macOS environment. Current Cloud cannot establish those results.
- If unsupported version or missing host identity blocks an end-to-end test, continue other independent work and preserve explicit UNKNOWN/NOT_RUN state.
