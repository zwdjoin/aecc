# AECC Cloud Workspace Git Worktree 全量盘点与安全清理

**盘点日期：** 2026-12-30 | **仓库：** `zwdjoin/aecc` | **状态：** DISCOVERED / ANALYZED / PROTECTED / CLEANED / VERIFIED

## 执行摘要

Git common directory 下盘点 41 个 worktree。清理前 23 dirty、18 clean；6 个 tracked 修改、0 staged、116 个 untracked 路径（21 个 worktree）；1 个 detached，0 locked/prunable/symlink roots。31 个 HEAD 已在 `origin/main` 祖先链上，10 个不在。全部 dirty worktree 保留。只移除 3 个已合并、关联 MAEF Task DONE、干净且无活动进程及 runtime/ignored 资产的 post-merge worktree。

清理后 38 个（23 dirty、15 clean）。根文件系统可用空间约从 271 MiB 增至 290 MiB。未删除分支、stash、MAEF 记录或其他数据。

## 基线与审计方法

- 主 worktree `/workspace/aecc`，common dir `/workspace/aecc/.git`；branch `codex/feature/mvp1-application-services-api`，HEAD `2b126d7455221377c98f289281bae78fb16dbf04`；报告写入前 clean。
- `origin/main` = `b279e26f633d452954d6ccb81b7e90351be447c5`；本地 `main` = `702ff3ad4b31ac29806b53be7af9e0f1523e5c50`，落后约 213 commits。
- 使用 Git 原生 worktree porcelain、逐树 porcelain-v2 status（含 untracked）、HEAD/时间、远端 heads、相对 origin/main 的 ahead/behind 和祖先关系。无 stash。
- 未发现未跟踪产品源代码扩展（如 `.ts`/`.tsx`/`.js`/`.sql`）；变化主要是 MAEF 进度/证据和 runtime。18 个工作树含 `.maef/runtime/state.sqlite3`，均未触碰。
- 活跃进程检查发现 `/workspace/aecc-evidence-center-ui` 的 `npm run start`，因此保留；清理候选无活动进程；`lsof +L1` 无结果。无活动子 Agent。
- MAEF CLI `/home/agent/.local/bin/maef`，版本 0.5.21；本轮未做 MAEF 写操作。

## PR 状态

审计时 79 个 PR：67 merged、11 open、1 closed。开放依赖栈：#67→main、#68→#67；#72→main、#73→#72、#74→#73、#75→#74、#76→#75、#77→#76、#78→#77、#79→#78、#80→#79。#75/#78/#79 没有本地 worktree；没有合并或改动任何 PR。

## Worktree 清单

| path | branch / HEAD | remote ref | ahead/behind main | main ancestor | 清理前状态 | PR | 处理 |
|---|---|---|---:|---|---|---|---|
| `/workspace/aecc` | `codex/feature/mvp1-application-services-api` / `2b126d7455` | present | +5/−214 | no | tracked 0; staged 0; untracked 0 | #21 MERGED→main | PROTECTED：未进 main / task 未闭环 |
| `/workspace/aecc-acceptance-engine` | `codex/feature/mvp1-acceptance-engine` / `9e0fbf75d9` | present | +0/−195 | yes | tracked 0; staged 0; untracked 0 | #25 MERGED→main | PROTECTED：无充分回收证据 |
| `/workspace/aecc-acceptance-persistence` | `codex/feature/mvp1-acceptance-persistence` / `f671ad341f` | absent | +1/−197 | no | tracked 0; staged 0; untracked 0 | — | PROTECTED：本地独有或远端 ref 缺失 |
| `/workspace/aecc-agent-delegation` | `codex/feature/project-membership-management-api` / `8c577d74a4` | present | +25/−0 | no | tracked 0; staged 0; untracked 5 | #77 OPEN→codex/feature/project-membership-authorization | PROTECTED：dirty 内容 |
| `/workspace/aecc-authorization-grant-lifecycle` | `codex/feature/authorization-grant-lifecycle` / `a0ec5301a3` | present | +8/−0 | no | tracked 0; staged 0; untracked 1 | #73 OPEN→codex/feature/local-identity-adapter | PROTECTED：dirty 内容 |
| `/workspace/aecc-ci-test-stability` | `codex/feature/mvp1-ci-test-stability` / `541e54737e` | present | +0/−177 | yes | tracked 0; staged 0; untracked 0 | #29 MERGED→main | PROTECTED：无充分回收证据 |
| `/workspace/aecc-core-database-recovery` | `codex/feature/core-database-recovery` / `6ca986493d` | present | +0/−24 | yes | tracked 0; staged 0; untracked 1 | #69 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-core-project-store-integration` | `codex/feature/core-project-store-integration` / `243c68a759` | present | +9/−28 | no | tracked 0; staged 0; untracked 1 | #68 OPEN→codex/feature/first-usable-core-bootstrap | PROTECTED：dirty 内容 |
| `/workspace/aecc-event-audit` | `codex/feature/mvp1-domain-event-audit` / `83f81c8abe` | present | +0/−202 | yes | tracked 1; staged 0; untracked 0 | #23 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-evidence-center-ui` | `codex/docs/maef-ledger-sync` / `f9839b386c` | present | +0/−92 | yes | tracked 0; staged 0; untracked 1 | #52 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-evidence-registry` | `codex/feature/mvp1-evidence-registry` / `96b2f30ea6` | present | +0/−199 | yes | tracked 1; staged 0; untracked 4 | #24 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-first-usable-core-bootstrap` | `codex/feature/first-usable-core-bootstrap` / `50dc9dc9d7` | present | +6/−28 | no | tracked 0; staged 0; untracked 1 | #67 OPEN→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-goal-progress-summary` | `codex/feature/mvp1-goal-progress-summary` / `95515dd04e` | present | +0/−89 | yes | tracked 1; staged 0; untracked 1 | #53 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-goal-requirement` | `codex/feature/mvp1-goal-requirement-persistence` / `98538eaeb7` | present | +0/−215 | yes | tracked 0; staged 0; untracked 0 | #20 MERGED→main | PROTECTED：无充分回收证据 |
| `/workspace/aecc-goal-task-tree` | `codex/feature/mvp1-goal-task-tree` / `f7e130b48b` | present | +0/−125 | yes | tracked 0; staged 0; untracked 1 | #42 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-goal-task-tree-postmerge` | `codex/docs/mvp1-goal-task-tree-postmerge` / `5ed6b24e34` | present | +0/−123 | yes | tracked 0; staged 0; untracked 0 | PR #43 merged; Task DONE | SAFE_TO_REMOVE：已移除，branch 保留 |
| `/workspace/aecc-human-intervention` | `codex/feature/mvp1-human-intervention` / `e96703f161` | present | +0/−186 | yes | tracked 0; staged 0; untracked 0 | #27 MERGED→main | PROTECTED：无充分回收证据 |
| `/workspace/aecc-intervention-center-ui` | `codex/feature/mvp1-intervention-center-ui` / `394d4b1203` | present | +0/−119 | yes | tracked 0; staged 0; untracked 1 | #44 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-intervention-closeout` | `codex/docs/mvp1-intervention-decision-ui-closeout` / `68255cff37` | present | +0/−32 | yes | tracked 0; staged 0; untracked 0 | PR #66 merged; Task DONE | SAFE_TO_REMOVE：已移除，branch 保留 |
| `/workspace/aecc-local-identity-adapter` | `codex/feature/local-identity-adapter` / `c226917323` | present | +5/−0 | no | tracked 0; staged 0; untracked 4 | #72 OPEN→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-local-principal-contract` | `codex/feature/local-principal-contract` / `d639d730e0` | present | +0/−3 | yes | tracked 0; staged 0; untracked 1 | #71 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-local-runtime-identity` | `codex/feature/local-runtime-identity` / `05b2c86c15` | present | +11/−0 | no | tracked 0; staged 0; untracked 0 | #74 OPEN→codex/feature/authorization-grant-lifecycle | PROTECTED：未进 main / task 未闭环 |
| `/workspace/aecc-main` | `codex/feature/mvp1-goal-dependency` / `3e1a888a08` | present | +0/−209 | yes | tracked 0; staged 0; untracked 0 | #22 MERGED→main | PROTECTED：无充分回收证据 |
| `/workspace/aecc-membership-auth-revalidate` | `codex/feature/project-membership-authorization` / `c1d02660bc` | present | +20/−0 | no | tracked 0; staged 0; untracked 1 | #76 OPEN→codex/feature/agent-delegation-ceiling | PROTECTED：dirty 内容 |
| `/workspace/aecc-production-api-authorization` | `codex/feature/cli-first` / `b407f8023a` | present | +41/−0 | no | tracked 0; staged 0; untracked 2 | #80 OPEN→codex/feature/local-owner-bootstrap | PROTECTED：dirty 内容 |
| `/workspace/aecc-provider-capability-contract` | `codex/feature/provider-capability-contract` / `7ddf555259` | present | +0/−12 | yes | tracked 0; staged 0; untracked 1 | #70 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-run-management` | `(detached)` / `65012c8a8d` | absent | +0/−180 | yes | tracked 0; staged 0; untracked 0 | — | PROTECTED：detached 来源未明 |
| `/workspace/aecc-run-plan-details` | `codex/feature/mvp1-run-plan-details` / `1650cd82e6` | present | +0/−70 | yes | tracked 1; staged 0; untracked 2 | #55 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-runtime-identity` | `codex/feature/mvp1-runtime-identity-architecture` / `956f2a61c1` | present | +0/−151 | yes | tracked 0; staged 0; untracked 0 | #34 MERGED→main | PROTECTED：无充分回收证据 |
| `/workspace/aecc-task-dependency` | `codex/feature/mvp1-task-dependency` / `965c4829ab` | present | +0/−173 | yes | tracked 1; staged 0; untracked 0 | #30 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-task-management` | `codex/feature/mvp1-task-management` / `7c467118f3` | present | +0/−191 | yes | tracked 0; staged 0; untracked 0 | #26 MERGED→main | PROTECTED：无充分回收证据 |
| `/workspace/aecc-task-run-details` | `codex/feature/mvp1-task-run-details` / `1c7cc14603` | present | +0/−130 | yes | tracked 0; staged 0; untracked 1 | #41 MERGED→main; #40 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-task-run-next` | `codex/chore/maef-project-initialization` / `7465561168` | absent | +0/−137 | yes | tracked 0; staged 0; untracked 1 | #39 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-task-run-pagination` | `codex/feature/mvp1-task-run-pagination` / `c16dc63acf` | present | +0/−85 | yes | tracked 0; staged 0; untracked 1 | #54 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-task-status-filter` | `codex/feature/mvp1-task-status-filter` / `0c5e620504` | present | +0/−65 | yes | tracked 0; staged 0; untracked 1 | #56 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-task-version-history` | `codex/feature/mvp1-intervention-decision-ui` / `b1116a8242` | present | +0/−34 | yes | tracked 1; staged 0; untracked 84 | #65 MERGED→main | PROTECTED：dirty 内容 |
| `/workspace/aecc-workspace-closeout` | `codex/feature/mvp3-workspace-status-closeout` / `36a89a0f49` | present | +0/−157 | yes | tracked 0; staged 0; untracked 0 | PR #33 merged; Task DONE | SAFE_TO_REMOVE：已移除，branch 保留 |
| `/workspace/aecc-workspace-fencing` | `codex/feature/mvp3-workspace-lifecycle-fencing` / `d29c82036c` | present | +0/−147 | yes | tracked 0; staged 0; untracked 0 | #36 MERGED→main; #35 MERGED→main | PROTECTED：ignored node_modules/dist |
| `/workspace/aecc-workspace-status-race` | `codex/test/mvp3-workspace-status-race` / `70679d39f6` | present | +0/−143 | yes | tracked 0; staged 0; untracked 0 | #37 MERGED→main | PROTECTED：无充分回收证据 |
| `/workspace/aecc-workspace-status-ui` | `codex/feature/mvp3-workspace-status-ui` / `b6be5475f5` | present | +0/−159 | yes | tracked 0; staged 0; untracked 0 | #32 MERGED→main | PROTECTED：无充分回收证据 |
| `/workspace/aecc-worktree-containment` | `codex/feature/mvp3-worktree-containment` / `28f1b777ff` | present | +0/−165 | yes | tracked 0; staged 0; untracked 0 | #31 MERGED→main | PROTECTED：无充分回收证据 |

## 未提交路径明细

以下路径全部保留。

### `/workspace/aecc-agent-delegation`
- untracked: `.maef/progress/evidence/TEST-MVP1-PROJECT-MEMBERSHIP-DESC7FB-full-setup-failed.log`, `.maef/progress/evidence/TEST-MVP1-PROJECT-MEMBERSHIP-DESC7FB-runtime-deps-failed.log`, `.maef/progress/evidence/TEST-MVP1-PROJECT-MEMBERSHIP-DESC7FB-setup-failed.log`, `.maef/runtime/.gitignore`, `node_modules`

### `/workspace/aecc-authorization-grant-lifecycle`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-core-database-recovery`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-core-project-store-integration`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-event-audit`
- tracked modified: `{'xy': '.M', 'path': '.maef/progress/tasks/TASK-MVP1-DOMAIN-EVENT-AUDIT.json'}`

### `/workspace/aecc-evidence-center-ui`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-evidence-registry`
- tracked modified: `{'xy': '.M', 'path': '.maef/progress/tasks/TASK-MVP1-EVIDENCE-REGISTRY.json'}`
- untracked: `.maef/progress/test-index/BUILD-MVP1-EVIDENCE-REGISTRY-96B2F30.json`, `.maef/progress/test-index/CHECK-MVP1-EVIDENCE-REGISTRY-96B2F30.json`, `.maef/progress/test-runs/BUILD-MVP1-EVIDENCE-REGISTRY-96B2F30.json`, `.maef/progress/test-runs/CHECK-MVP1-EVIDENCE-REGISTRY-96B2F30.json`

### `/workspace/aecc-first-usable-core-bootstrap`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-goal-progress-summary`
- tracked modified: `{'xy': '.M', 'path': '.maef/progress/tasks/TASK-MVP1-GOAL-PROGRESS-SUMMARY.json'}`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-goal-task-tree`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-intervention-center-ui`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-local-identity-adapter`
- untracked: `.maef/progress/test-index/CHECK-LOCAL-IDENTITY-FINAL-BBA3A79.json`, `.maef/progress/test-runs/CHECK-LOCAL-IDENTITY-FINAL-BBA3A79.json`, `.maef/runtime/.gitignore`, `quality/tests/management/LOCAL-IDENTITY-CHECK-BBA3A79.log`

### `/workspace/aecc-local-principal-contract`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-membership-auth-revalidate`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-production-api-authorization`
- untracked: `.maef/runtime/.gitignore`, `node_modules`

### `/workspace/aecc-provider-capability-contract`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-run-plan-details`
- tracked modified: `{'xy': '.M', 'path': '.maef/progress/tasks/TASK-MVP1-RUN-PLAN-DETAILS.json'}`
- untracked: `.maef/PR-55-independent-review.md`, `.maef/TASK-MVP1-RUN-PLAN-DETAILS.done.input.json`

### `/workspace/aecc-task-dependency`
- tracked modified: `{'xy': '.M', 'path': '.maef/progress.json'}`

### `/workspace/aecc-task-run-details`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-task-run-next`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-task-run-pagination`
- untracked: `.maef/runtime/.gitignore`

### `/workspace/aecc-task-status-filter`
- untracked: `docs/development/evidence/MVP1-TASK-STATUS-FILTER-MAEF-RECOVER-PR56.json`

### `/workspace/aecc-task-version-history`
- tracked modified: `{'xy': '.M', 'path': '.maef/progress.json'}`
- untracked: `.maef/RUN-ATTEMPT-BUILD-R3.test.json`, `.maef/RUN-ATTEMPT-BUILD.test.json`, `.maef/RUN-ATTEMPT-CHECK-R3.test.json`, `.maef/RUN-ATTEMPT-CHECK.test.json`, `.maef/RUN-ATTEMPT-CLOSEOUT-CHECKPOINT.input.json`, `.maef/RUN-ATTEMPT-E2E-R3.test.json`, `.maef/RUN-ATTEMPT-E2E.test.json`, `.maef/RUN-ATTEMPT-UI-BUILD.test.json`, `.maef/RUN-ATTEMPT-UI-CHECK.test.json`, `.maef/RUN-ATTEMPT-UI-CI.test.json`, `.maef/RUN-ATTEMPT-UI-E2E-MAEF.test.json`, `.maef/RUN-ATTEMPT-UI-E2E.test.json`, `.maef/TASK-ACTIVITY-PAGINATION-BUILD.test.json`, `.maef/TASK-ACTIVITY-PAGINATION-CHECK.test.json`, `.maef/TASK-ACTIVITY-PAGINATION-CLOSEOUT.test.json`, `.maef/TASK-ACTIVITY-PAGINATION-E2E.test.json`, `.maef/TASK-ACTIVITY-TIMELINE-BUILD.test.json`, `.maef/TASK-ACTIVITY-TIMELINE-CHECK.test.json`, `.maef/TASK-ACTIVITY-TIMELINE-CLOSEOUT.test.json`, `.maef/TASK-ACTIVITY-TIMELINE-E2E.test.json`, `.maef/TASK-BLOCKER-SUMMARY-BUILD.test.json`, `.maef/TASK-BLOCKER-SUMMARY-CHECK.test.json`, `.maef/TASK-BLOCKER-SUMMARY-CLOSEOUT.test.json`, `.maef/TASK-BLOCKER-SUMMARY-E2E.test.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-BUILD-B1116A8.test.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-BUILD.test.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-CHECK-B1116A8.test.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-CHECK.test.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-CI.test.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-DONE.input.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-E2E-B1116A8.test.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-E2E-MAEF.test.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-E2E.test.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-IMPLEMENTED.input.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-MAIN-CI.test.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-PROJECT-CHECKPOINT.input.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-PROJECT-SWITCH.test.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI-VERIFYING.input.json`, `.maef/TASK-MVP1-INTERVENTION-DECISION-UI.input.json`, `.maef/TASK-MVP1-RUN-ATTEMPT-LIFECYCLE-R3.input.json`, `.maef/TASK-MVP1-RUN-ATTEMPT-LIFECYCLE.input.json`, `.maef/TASK-MVP1-RUN-ATTEMPT-UI-CHECKPOINT.input.json`, `.maef/TASK-MVP1-RUN-ATTEMPT-UI.input.json`, `.maef/TASK-MVP1-TASK-ACTIVITY-PAGINATION.input.json`, `.maef/TASK-MVP1-TASK-ACTIVITY-TIMELINE.input.json`, `.maef/TASK-MVP1-TASK-BLOCKER-SUMMARY.input.json`, `.maef/TASK-MVP1-TASK-STATUS-FILTER.done.input.json`, `.maef/TASK-MVP1-TASK-VERSION-HISTORY.input.json`, `.maef/TASK-VERSION-HISTORY-BUILD.test.json`, `.maef/TASK-VERSION-HISTORY-CHECK.test.json`, `.maef/TASK-VERSION-HISTORY-CHECKPOINT.input.json`, `.maef/TASK-VERSION-HISTORY-CLOSEOUT.test.json`, `.maef/TASK-VERSION-HISTORY-E2E.test.json`, `.maef/progress/task-index/TASK-MVP1-INTERVENTION-DECISION-UI.json`, `.maef/progress/tasks/TASK-MVP1-INTERVENTION-DECISION-UI.json`, `.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-BUILD-B1116A8.json`, `.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-CHECK-B1116A8.json`, `.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-CI-PR65-B1116A8.json`, `.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-E2E-B1116A8.json`, `.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-E2E-MAEF-B1116A8.json`, `.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-PROJECT-SWITCH-B1116A8.json`, `.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-BUILD-B1116A8.json`, `.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-CHECK-B1116A8.json`, `.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-CI-PR65-B1116A8.json`, `.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-E2E-B1116A8.json`, `.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-E2E-MAEF-B1116A8.json`, `.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-PROJECT-SWITCH-B1116A8.json`, `.maef/run-attempt-pr-body.md`, `.maef/run-attempt-ui-pr64-body.md`, `.maef/runtime/.gitignore`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-BUILD-A7130C1.log`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-BUILD-B1116A8.log`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-BUILD-R2.log`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-CHECK-A7130C1.log`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-CHECK-B1116A8.log`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-CHECK-R2.log`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-CI-PR65-B1116A8.md`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-E2E-A7130C1.log`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-E2E-B1116A8.log`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-E2E-R2.log`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-PROJECT-SWITCH-B1116A8.log`, `docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-REVIEW-PR65-B1116A8.md`, `docs/development/evidence/MVP1-RUN-ATTEMPT-UI-CHECK-760A603.log`, `quality/tests/management/MVP1-INTERVENTION-DECISION-UI-E2E-B1116A8.log`

## 重点证据与清理明细

- `aecc-event-audit`：`TASK-MVP1-DOMAIN-EVENT-AUDIT` revision 4→5，VERIFYING→DONE，保留。
- `aecc-evidence-registry`：Task IN_PROGRESS→VERIFYING，增加 check/build inputs；4 个 MAEF test-index/test-run JSON 保留。
- `aecc-goal-progress-summary`：Task VERIFYING→DONE；`aecc-run-plan-details` 同样更新 DONE 且有 review/done input，均保留。
- `aecc-task-dependency`：checkpoint 有更新；Task 30 已合并但 ledger 仍 IN_PROGRESS，提示 stale evidence / main CI 阻塞，保留。
- `aecc-task-version-history`：progress revision 97→100；`TASK-CONTROLLED-DELEGATION` required verification stale，fixture `127.0.0.1:3016` 不可达；84 个未跟踪证据/输入/日志全保留。
- `aecc-acceptance-persistence`：本地 branch ahead main 1 commit（`f671ad3...`），无同名 remote ref/PR，唯一提交保留。`aecc-maef-project-initialization` 无 remote ref 但 HEAD 已在 main，dirty runtime 保留。

| 移除路径 | branch | HEAD | 安全依据 | 结果 |
|---|---|---|---|---|
| `/workspace/aecc-goal-task-tree-postmerge` | `codex/docs/mvp1-goal-task-tree-postmerge` | `5ed6b24e3484` | clean、HEAD 在 origin/main、无 runtime DB/node_modules/ignored assets、无活跃进程、PR #43 merged; Task DONE | 普通 `git worktree remove`；branch ref 保留 |
| `/workspace/aecc-intervention-closeout` | `codex/docs/mvp1-intervention-decision-ui-closeout` | `68255cff3772` | clean、HEAD 在 origin/main、无 runtime DB/node_modules/ignored assets、无活跃进程、PR #66 merged; Task DONE | 普通 `git worktree remove`；branch ref 保留 |
| `/workspace/aecc-workspace-closeout` | `codex/feature/mvp3-workspace-status-closeout` | `36a89a0f499c` | clean、HEAD 在 origin/main、无 runtime DB/node_modules/ignored assets、无活跃进程、PR #33 merged; Task DONE | 普通 `git worktree remove`；branch ref 保留 |

`aecc-workspace-closeout` 曾按原 branch 与精确 HEAD 重建核实关联 Task 为 DONE，之后再次移除，未丢失成果。复核：38 worktrees、三条 branch refs 均保留、主 worktree clean、origin/main 未变。

## 其余保留 / 限制

- 38 个剩余 worktree（23 dirty、15 clean）全部保留；clean 本身不是删除依据。
- `aecc-workspace-fencing` 有约 166 MiB ignored `node_modules/` / `dist/`，即使 PR #35/#36 merged、Task DONE 仍保留。
- detached `aecc-run-management` HEAD `65012c8...` 已在 main，但来源/Task 关系不明。主 app-services worktree ahead main 5、Task VERIFYING；多个 clean worktree 对应 VERIFYING/IN_PROGRESS Task。
- 文件系统仍约 97% 使用、可用约 290 MiB；本次净增约 19 MiB（df 取整），磁盘压力仍在。

## 生命周期建议

1. 为 worktree 保存 ACTIVE、COMPLETED、PRESERVED、CLEANUP_PENDING、REMOVED，并关联 Task/Run/Agent。
2. PR merged 不等于可删：要求 Task DONE、无 dirty/untracked/有价值 ignored 数据、无活跃进程、无独有提交、无保留标记。
3. 不按时间自动删除；保护 runtime DB、未完成任务、独有提交与来源未知工作树。
4. 删除前保存 branch/HEAD/Task/PR/证据关系；使用普通 `git worktree remove`。本次未用 prune/clean/reset，也未删 branch。

## 结论

完成盘点、保护、有限清理和复核。只移除 3 个证据明确且 Task 闭环的 post-merge worktree；无产品代码修改、MAEF 账本修复、PR 合并、分支删除或其他资产清理。

## 第二轮：未提交成果逐树检查（2026-12-30）

### 结果汇总

- 当前正式 Cloud workspace 有 **38** 个 worktree：**24 dirty**、14 clean；6 个 tracked 修改、0 staged、117 个 untracked 路径。117 项包含本报告本身；其它 116 项是上一轮保留内容。
- 当前无未推送的实现提交：除下述本地重复提交外，所有有远端同名分支的 worktree HEAD 都与 GitHub branch head 完全一致；无远端的 `codex/chore/maef-project-initialization` HEAD 已包含在 `origin/main`。
- `codex/feature/mvp1-acceptance-persistence` 有 1 个无远端提交 `f671ad341f5092dc5a1217fe3c93ea61580c590b`。其 patch-id 与 PR #25 历史父提交 `c086466e82fc44e9cd80d386bb510986e7a3d7c7` 完全相同；差异只是父历史不同。它没有新代码成果，不创建重复 PR；worktree 保留待 Task 归属/清退确认。
- 本轮新建 commit **0**、push **0**、新 PR **0**、更新 PR **0**、额外删除 worktree **0**。原因：未发现未提交产品源代码；差异是 MAEF 记录/证据、运行时 ignore 文件、失败日志和依赖目录。不可把状态记录或日志合并进无关功能 PR。
- 当前 38 个按用户指定状态分类：`COMMITTED_AND_PUSHED` 10；`PRESERVED_FOR_CONTINUATION` 26；`NEEDS_INVESTIGATION` 2；`PR_CREATED` 0；`EXISTING_PR_UPDATED` 0。历史已移除的 3 个仍记为 `SAFE_TO_REMOVE`。

### 38 个 worktree 逐项记录

| 原路径 | branch / 原始 HEAD | 未推送提交 | 远端 branch HEAD | PR | dirty 路径 / 变更 | 价值判断与处理 |
|---|---|---:|---|---|---|---|
| `/workspace/aecc` | `codex/feature/mvp1-application-services-api` / `2b126d7455221377c98f289281bae78fb16dbf04` | 0 | 2b126d7455221377c98f289281bae78fb16dbf04 | [#21 MERGED→main](https://github.com/zwdjoin/aecc/pull/21) | `untracked:docs/development/reports/WORKTREE-INVENTORY-AND-CLEANUP-2026-12-30.md` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-acceptance-engine` | `codex/feature/mvp1-acceptance-engine` / `9e0fbf75d90d0650b0892620c90fdd726d5c5374` | 0 | 9e0fbf75d90d0650b0892620c90fdd726d5c5374 | [#25 MERGED→main](https://github.com/zwdjoin/aecc/pull/25) | — | **COMMITTED_AND_PUSHED**：clean；branch head 与远端一致；对应 PR merged；无新增提交需要处理 |
| `/workspace/aecc-acceptance-persistence` | `codex/feature/mvp1-acceptance-persistence` / `f671ad341f5092dc5a1217fe3c93ea61580c590b` | 1 | — | 无 | — | **NEEDS_INVESTIGATION**：仅 1 个本地提交；patch 与已合并 PR #25 commit 等价，无新成果；保留 |
| `/workspace/aecc-agent-delegation` | `codex/feature/project-membership-management-api` / `8c577d74a4da2a4f515995e5d331f06f9df45019` | 0 | 8c577d74a4da2a4f515995e5d331f06f9df45019 | [#77 OPEN→codex/feature/project-membership-authorization](https://github.com/zwdjoin/aecc/pull/77) | `untracked:.maef/progress/evidence/TEST-MVP1-PROJECT-MEMBERSHIP-DESC7FB-full-setup-failed.log`, `untracked:.maef/progress/evidence/TEST-MVP1-PROJECT-MEMBERSHIP-DESC7FB-runtime-deps-failed.log`, `untracked:.maef/progress/evidence/TEST-MVP1-PROJECT-MEMBERSHIP-DESC7FB-setup-failed.log`, `untracked:.maef/runtime/.gitignore`, `untracked:node_modules` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-authorization-grant-lifecycle` | `codex/feature/authorization-grant-lifecycle` / `a0ec5301a32711dd0c7a689e1eb1a419cb42c254` | 0 | a0ec5301a32711dd0c7a689e1eb1a419cb42c254 | [#73 OPEN→codex/feature/local-identity-adapter](https://github.com/zwdjoin/aecc/pull/73) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-ci-test-stability` | `codex/feature/mvp1-ci-test-stability` / `541e54737e8efa6c85930f7838b5a8303b24e3fc` | 0 | 541e54737e8efa6c85930f7838b5a8303b24e3fc | [#29 MERGED→main](https://github.com/zwdjoin/aecc/pull/29) | — | **COMMITTED_AND_PUSHED**：clean；branch head 与远端一致；对应 PR merged；无新增提交需要处理 |
| `/workspace/aecc-core-database-recovery` | `codex/feature/core-database-recovery` / `6ca986493d2f2af86c3a14b1bca93eede8e967b3` | 0 | 6ca986493d2f2af86c3a14b1bca93eede8e967b3 | [#69 MERGED→main](https://github.com/zwdjoin/aecc/pull/69) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-core-project-store-integration` | `codex/feature/core-project-store-integration` / `243c68a75937ca95042733179a0d1fb908b18136` | 0 | 243c68a75937ca95042733179a0d1fb908b18136 | [#68 OPEN→codex/feature/first-usable-core-bootstrap](https://github.com/zwdjoin/aecc/pull/68) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-event-audit` | `codex/feature/mvp1-domain-event-audit` / `83f81c8abee6f22d6dd3fe45268e90d4eceb4c23` | 0 | 83f81c8abee6f22d6dd3fe45268e90d4eceb4c23 | [#23 MERGED→main](https://github.com/zwdjoin/aecc/pull/23) | `tracked:.maef/progress/tasks/TASK-MVP1-DOMAIN-EVENT-AUDIT.json` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-evidence-center-ui` | `codex/docs/maef-ledger-sync` / `f9839b386ca1439c555154eb8d44f7d5b94141eb` | 0 | f9839b386ca1439c555154eb8d44f7d5b94141eb | [#52 MERGED→main](https://github.com/zwdjoin/aecc/pull/52) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-evidence-registry` | `codex/feature/mvp1-evidence-registry` / `96b2f30ea66ca7c4125287aa58520ae51a732e3e` | 0 | 96b2f30ea66ca7c4125287aa58520ae51a732e3e | [#24 MERGED→main](https://github.com/zwdjoin/aecc/pull/24) | `tracked:.maef/progress/tasks/TASK-MVP1-EVIDENCE-REGISTRY.json`, `untracked:.maef/progress/test-index/BUILD-MVP1-EVIDENCE-REGISTRY-96B2F30.json`, `untracked:.maef/progress/test-index/CHECK-MVP1-EVIDENCE-REGISTRY-96B2F30.json`, `untracked:.maef/progress/test-runs/BUILD-MVP1-EVIDENCE-REGISTRY-96B2F30.json`, `untracked:.maef/progress/test-runs/CHECK-MVP1-EVIDENCE-REGISTRY-96B2F30.json` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-first-usable-core-bootstrap` | `codex/feature/first-usable-core-bootstrap` / `50dc9dc9d7c84262ccbcd8d91f519338f99e84f2` | 0 | 50dc9dc9d7c84262ccbcd8d91f519338f99e84f2 | [#67 OPEN→main](https://github.com/zwdjoin/aecc/pull/67) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-goal-progress-summary` | `codex/feature/mvp1-goal-progress-summary` / `95515dd04e36500b616b5c406d785184592bb524` | 0 | 95515dd04e36500b616b5c406d785184592bb524 | [#53 MERGED→main](https://github.com/zwdjoin/aecc/pull/53) | `tracked:.maef/progress/tasks/TASK-MVP1-GOAL-PROGRESS-SUMMARY.json`, `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-goal-requirement` | `codex/feature/mvp1-goal-requirement-persistence` / `98538eaeb782685479be796b6efcbc75b441398c` | 0 | 98538eaeb782685479be796b6efcbc75b441398c | [#20 MERGED→main](https://github.com/zwdjoin/aecc/pull/20) | — | **COMMITTED_AND_PUSHED**：clean；branch head 与远端一致；对应 PR merged；无新增提交需要处理 |
| `/workspace/aecc-goal-task-tree` | `codex/feature/mvp1-goal-task-tree` / `f7e130b48bc12a55df2cb190cbdc603b9178471b` | 0 | f7e130b48bc12a55df2cb190cbdc603b9178471b | [#42 MERGED→main](https://github.com/zwdjoin/aecc/pull/42) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-human-intervention` | `codex/feature/mvp1-human-intervention` / `e96703f16126c5bbec92ce60689cf3b6acde8c36` | 0 | e96703f16126c5bbec92ce60689cf3b6acde8c36 | [#27 MERGED→main](https://github.com/zwdjoin/aecc/pull/27) | — | **COMMITTED_AND_PUSHED**：clean；branch head 与远端一致；对应 PR merged；无新增提交需要处理 |
| `/workspace/aecc-intervention-center-ui` | `codex/feature/mvp1-intervention-center-ui` / `394d4b120388cbbbe9bc2864872f8f3b7478d8f0` | 0 | 394d4b120388cbbbe9bc2864872f8f3b7478d8f0 | [#44 MERGED→main](https://github.com/zwdjoin/aecc/pull/44) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-local-identity-adapter` | `codex/feature/local-identity-adapter` / `c226917323a46d37d7b47538901c49bb26f21276` | 0 | c226917323a46d37d7b47538901c49bb26f21276 | [#72 OPEN→main](https://github.com/zwdjoin/aecc/pull/72) | `untracked:.maef/progress/test-index/CHECK-LOCAL-IDENTITY-FINAL-BBA3A79.json`, `untracked:.maef/progress/test-runs/CHECK-LOCAL-IDENTITY-FINAL-BBA3A79.json`, `untracked:.maef/runtime/.gitignore`, `untracked:quality/tests/management/LOCAL-IDENTITY-CHECK-BBA3A79.log` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-local-principal-contract` | `codex/feature/local-principal-contract` / `d639d730e01f336b40254307a5534ffae35e5cff` | 0 | d639d730e01f336b40254307a5534ffae35e5cff | [#71 MERGED→main](https://github.com/zwdjoin/aecc/pull/71) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-local-runtime-identity` | `codex/feature/local-runtime-identity` / `05b2c86c15409dba7a3d91e1e8348bea7064003d` | 0 | 05b2c86c15409dba7a3d91e1e8348bea7064003d | [#74 OPEN→codex/feature/authorization-grant-lifecycle](https://github.com/zwdjoin/aecc/pull/74) | — | **PRESERVED_FOR_CONTINUATION**：PR #74 open；保留供评审/集成 |
| `/workspace/aecc-main` | `codex/feature/mvp1-goal-dependency` / `3e1a888a0877fba243b7e27ba0c83ef0550656fe` | 0 | 3e1a888a0877fba243b7e27ba0c83ef0550656fe | [#22 MERGED→main](https://github.com/zwdjoin/aecc/pull/22) | — | **COMMITTED_AND_PUSHED**：clean；branch head 与远端一致；对应 PR merged；无新增提交需要处理 |
| `/workspace/aecc-membership-auth-revalidate` | `codex/feature/project-membership-authorization` / `c1d02660bc409024cb58b3923fb1ff7e6442c854` | 0 | c1d02660bc409024cb58b3923fb1ff7e6442c854 | [#76 OPEN→codex/feature/agent-delegation-ceiling](https://github.com/zwdjoin/aecc/pull/76) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-production-api-authorization` | `codex/feature/cli-first` / `b407f8023a6d083b479a112501ca49112966cc27` | 0 | b407f8023a6d083b479a112501ca49112966cc27 | [#80 OPEN→codex/feature/local-owner-bootstrap](https://github.com/zwdjoin/aecc/pull/80) | `untracked:.maef/runtime/.gitignore`, `untracked:node_modules` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-provider-capability-contract` | `codex/feature/provider-capability-contract` / `7ddf555259989de634af2137288115520bf69d2f` | 0 | 7ddf555259989de634af2137288115520bf69d2f | [#70 MERGED→main](https://github.com/zwdjoin/aecc/pull/70) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-run-management` | `(detached)` / `65012c8a8d08483fbec47ed55308bd56aeaee951` | 0 | — | [#28 MERGED→main](https://github.com/zwdjoin/aecc/pull/28) | — | **NEEDS_INVESTIGATION**：clean detached；HEAD 在 main，但来源/Task 绑定未知；保留 |
| `/workspace/aecc-run-plan-details` | `codex/feature/mvp1-run-plan-details` / `1650cd82e63eab91108ed9fec89a15bc9aed7327` | 0 | 1650cd82e63eab91108ed9fec89a15bc9aed7327 | [#55 MERGED→main](https://github.com/zwdjoin/aecc/pull/55) | `tracked:.maef/progress/tasks/TASK-MVP1-RUN-PLAN-DETAILS.json`, `untracked:.maef/PR-55-independent-review.md`, `untracked:.maef/TASK-MVP1-RUN-PLAN-DETAILS.done.input.json` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-runtime-identity` | `codex/feature/mvp1-runtime-identity-architecture` / `956f2a61c1a4d2522a732a480cf3383e2250d605` | 0 | 956f2a61c1a4d2522a732a480cf3383e2250d605 | [#34 MERGED→main](https://github.com/zwdjoin/aecc/pull/34) | — | **COMMITTED_AND_PUSHED**：clean；branch head 与远端一致；对应 PR merged；无新增提交需要处理 |
| `/workspace/aecc-task-dependency` | `codex/feature/mvp1-task-dependency` / `965c4829abd50dfdfc39cdd15a17396010ecbe33` | 0 | 965c4829abd50dfdfc39cdd15a17396010ecbe33 | [#30 MERGED→main](https://github.com/zwdjoin/aecc/pull/30) | `tracked:.maef/progress.json` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-task-management` | `codex/feature/mvp1-task-management` / `7c467118f3f90b15be2e77aba7a4e419d3912c22` | 0 | 7c467118f3f90b15be2e77aba7a4e419d3912c22 | [#26 MERGED→main](https://github.com/zwdjoin/aecc/pull/26) | — | **COMMITTED_AND_PUSHED**：clean；branch head 与远端一致；对应 PR merged；无新增提交需要处理 |
| `/workspace/aecc-task-run-details` | `codex/feature/mvp1-task-run-details` / `1c7cc14603f98859df4b7536f7ff26a25d0b2921` | 0 | 1c7cc14603f98859df4b7536f7ff26a25d0b2921 | [#41 MERGED→main](https://github.com/zwdjoin/aecc/pull/41), [#40 MERGED→main](https://github.com/zwdjoin/aecc/pull/40) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-task-run-next` | `codex/chore/maef-project-initialization` / `74655611684b639136734ea1fe1bc9a01005874c` | 0 | — | [#39 MERGED→main](https://github.com/zwdjoin/aecc/pull/39) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-task-run-pagination` | `codex/feature/mvp1-task-run-pagination` / `c16dc63acf0853df5889da105b33c7e5b120a0c1` | 0 | c16dc63acf0853df5889da105b33c7e5b120a0c1 | [#54 MERGED→main](https://github.com/zwdjoin/aecc/pull/54) | `untracked:.maef/runtime/.gitignore` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-task-status-filter` | `codex/feature/mvp1-task-status-filter` / `0c5e6205041a78cacd880fdb2e226480bbb5d197` | 0 | 0c5e6205041a78cacd880fdb2e226480bbb5d197 | [#56 MERGED→main](https://github.com/zwdjoin/aecc/pull/56) | `untracked:docs/development/evidence/MVP1-TASK-STATUS-FILTER-MAEF-RECOVER-PR56.json` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-task-version-history` | `codex/feature/mvp1-intervention-decision-ui` / `b1116a8242c4c4ea904414233a098f038c419c01` | 0 | b1116a8242c4c4ea904414233a098f038c419c01 | [#65 MERGED→main](https://github.com/zwdjoin/aecc/pull/65) | `tracked:.maef/progress.json`, `untracked:.maef/RUN-ATTEMPT-BUILD-R3.test.json`, `untracked:.maef/RUN-ATTEMPT-BUILD.test.json`, `untracked:.maef/RUN-ATTEMPT-CHECK-R3.test.json`, `untracked:.maef/RUN-ATTEMPT-CHECK.test.json`, `untracked:.maef/RUN-ATTEMPT-CLOSEOUT-CHECKPOINT.input.json`, `untracked:.maef/RUN-ATTEMPT-E2E-R3.test.json`, `untracked:.maef/RUN-ATTEMPT-E2E.test.json`, `untracked:.maef/RUN-ATTEMPT-UI-BUILD.test.json`, `untracked:.maef/RUN-ATTEMPT-UI-CHECK.test.json`, `untracked:.maef/RUN-ATTEMPT-UI-CI.test.json`, `untracked:.maef/RUN-ATTEMPT-UI-E2E-MAEF.test.json`, `untracked:.maef/RUN-ATTEMPT-UI-E2E.test.json`, `untracked:.maef/TASK-ACTIVITY-PAGINATION-BUILD.test.json`, `untracked:.maef/TASK-ACTIVITY-PAGINATION-CHECK.test.json`, `untracked:.maef/TASK-ACTIVITY-PAGINATION-CLOSEOUT.test.json`, `untracked:.maef/TASK-ACTIVITY-PAGINATION-E2E.test.json`, `untracked:.maef/TASK-ACTIVITY-TIMELINE-BUILD.test.json`, `untracked:.maef/TASK-ACTIVITY-TIMELINE-CHECK.test.json`, `untracked:.maef/TASK-ACTIVITY-TIMELINE-CLOSEOUT.test.json`, `untracked:.maef/TASK-ACTIVITY-TIMELINE-E2E.test.json`, `untracked:.maef/TASK-BLOCKER-SUMMARY-BUILD.test.json`, `untracked:.maef/TASK-BLOCKER-SUMMARY-CHECK.test.json`, `untracked:.maef/TASK-BLOCKER-SUMMARY-CLOSEOUT.test.json`, `untracked:.maef/TASK-BLOCKER-SUMMARY-E2E.test.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-BUILD-B1116A8.test.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-BUILD.test.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-CHECK-B1116A8.test.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-CHECK.test.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-CI.test.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-DONE.input.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-E2E-B1116A8.test.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-E2E-MAEF.test.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-E2E.test.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-IMPLEMENTED.input.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-MAIN-CI.test.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-PROJECT-CHECKPOINT.input.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-PROJECT-SWITCH.test.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI-VERIFYING.input.json`, `untracked:.maef/TASK-MVP1-INTERVENTION-DECISION-UI.input.json`, `untracked:.maef/TASK-MVP1-RUN-ATTEMPT-LIFECYCLE-R3.input.json`, `untracked:.maef/TASK-MVP1-RUN-ATTEMPT-LIFECYCLE.input.json`, `untracked:.maef/TASK-MVP1-RUN-ATTEMPT-UI-CHECKPOINT.input.json`, `untracked:.maef/TASK-MVP1-RUN-ATTEMPT-UI.input.json`, `untracked:.maef/TASK-MVP1-TASK-ACTIVITY-PAGINATION.input.json`, `untracked:.maef/TASK-MVP1-TASK-ACTIVITY-TIMELINE.input.json`, `untracked:.maef/TASK-MVP1-TASK-BLOCKER-SUMMARY.input.json`, `untracked:.maef/TASK-MVP1-TASK-STATUS-FILTER.done.input.json`, `untracked:.maef/TASK-MVP1-TASK-VERSION-HISTORY.input.json`, `untracked:.maef/TASK-VERSION-HISTORY-BUILD.test.json`, `untracked:.maef/TASK-VERSION-HISTORY-CHECK.test.json`, `untracked:.maef/TASK-VERSION-HISTORY-CHECKPOINT.input.json`, `untracked:.maef/TASK-VERSION-HISTORY-CLOSEOUT.test.json`, `untracked:.maef/TASK-VERSION-HISTORY-E2E.test.json`, `untracked:.maef/progress/task-index/TASK-MVP1-INTERVENTION-DECISION-UI.json`, `untracked:.maef/progress/tasks/TASK-MVP1-INTERVENTION-DECISION-UI.json`, `untracked:.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-BUILD-B1116A8.json`, `untracked:.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-CHECK-B1116A8.json`, `untracked:.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-CI-PR65-B1116A8.json`, `untracked:.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-E2E-B1116A8.json`, `untracked:.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-E2E-MAEF-B1116A8.json`, `untracked:.maef/progress/test-index/TEST-MVP1-INTERVENTION-DECISION-UI-PROJECT-SWITCH-B1116A8.json`, `untracked:.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-BUILD-B1116A8.json`, `untracked:.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-CHECK-B1116A8.json`, `untracked:.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-CI-PR65-B1116A8.json`, `untracked:.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-E2E-B1116A8.json`, `untracked:.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-E2E-MAEF-B1116A8.json`, `untracked:.maef/progress/test-runs/TEST-MVP1-INTERVENTION-DECISION-UI-PROJECT-SWITCH-B1116A8.json`, `untracked:.maef/run-attempt-pr-body.md`, `untracked:.maef/run-attempt-ui-pr64-body.md`, `untracked:.maef/runtime/.gitignore`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-BUILD-A7130C1.log`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-BUILD-B1116A8.log`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-BUILD-R2.log`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-CHECK-A7130C1.log`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-CHECK-B1116A8.log`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-CHECK-R2.log`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-CI-PR65-B1116A8.md`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-E2E-A7130C1.log`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-E2E-B1116A8.log`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-E2E-R2.log`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-PROJECT-SWITCH-B1116A8.log`, `untracked:docs/development/evidence/MVP1-INTERVENTION-DECISION-UI-REVIEW-PR65-B1116A8.md`, `untracked:docs/development/evidence/MVP1-RUN-ATTEMPT-UI-CHECK-760A603.log`, `untracked:quality/tests/management/MVP1-INTERVENTION-DECISION-UI-E2E-B1116A8.log` | **PRESERVED_FOR_CONTINUATION**：仅 MAEF 账本/证据、本地运行配置或依赖目录；内容已检查，保留以免丢失记录或运行状态 |
| `/workspace/aecc-workspace-fencing` | `codex/feature/mvp3-workspace-lifecycle-fencing` / `d29c82036c6d86f90e70208d01dce5e99d9824da` | 0 | d29c82036c6d86f90e70208d01dce5e99d9824da | [#36 MERGED→main](https://github.com/zwdjoin/aecc/pull/36), [#35 MERGED→main](https://github.com/zwdjoin/aecc/pull/35) | — | **PRESERVED_FOR_CONTINUATION**：PR #35/#36 merged，但有 ignored node_modules/dist；用户要求保护资产，保留 |
| `/workspace/aecc-workspace-status-race` | `codex/test/mvp3-workspace-status-race` / `70679d39f6b87215841dbe36c70b0757311fd3b9` | 0 | 70679d39f6b87215841dbe36c70b0757311fd3b9 | [#37 MERGED→main](https://github.com/zwdjoin/aecc/pull/37) | — | **COMMITTED_AND_PUSHED**：clean；branch head 与远端一致；对应 PR merged；无新增提交需要处理 |
| `/workspace/aecc-workspace-status-ui` | `codex/feature/mvp3-workspace-status-ui` / `b6be5475f51f967142cde4cafeef56455dd2de16` | 0 | b6be5475f51f967142cde4cafeef56455dd2de16 | [#32 MERGED→main](https://github.com/zwdjoin/aecc/pull/32) | — | **COMMITTED_AND_PUSHED**：clean；branch head 与远端一致；对应 PR merged；无新增提交需要处理 |
| `/workspace/aecc-worktree-containment` | `codex/feature/mvp3-worktree-containment` / `28f1b777ff45f4e3a645a7876c082b22b6d93517` | 0 | 28f1b777ff45f4e3a645a7876c082b22b6d93517 | [#31 MERGED→main](https://github.com/zwdjoin/aecc/pull/31) | — | **COMMITTED_AND_PUSHED**：clean；branch head 与远端一致；对应 PR merged；无新增提交需要处理 |

### 内容检查结论

- 六个 tracked diff 均只改 `.maef/progress/tasks/*.json` 或 `.maef/progress.json`：Event Audit、Evidence Registry、Goal Progress Summary、Run Plan Details、Task Dependency、Task Version History。逐项保留 revision、实现 SHA、required test、checkpoint 和历史告警；不重写或覆盖。Task Dependency 与 Task Version History 的 checkpoint 仍含 stale/待复核事项，不将其当成已闭环记录。
- 未跟踪的 MAEF JSON/日志已确认属于测试索引、测试执行记录、恢复输入、PR review、旧测试输出或失败安装/测试日志；失败日志保留为真实历史结果。Evidence Registry 的 PASS records 指向实现 SHA `96b2f30...` 和既存证据文件；Local Identity check 记录指向 `bba3a79...`。没有把旧结果改成新 HEAD 结果。
- `.maef/runtime/.gitignore` 是每个本地 runtime 目录的忽略规则；不纳入产品提交，也不删除。`node_modules` 仅作依赖目录，保留。
- `task-version-history` 中 84 项为多 Task 的 MAEF test/input/evidence、历史 logs 和 PR 文案；内容横跨多个已合并功能，不适合混入一个功能 commit 或 PR，全部保留。`task-status-filter` 有约 865 KB recovery JSON，保留为原始证据。
- 产品源代码 diff：**0**；没有可安全归入新产品 PR 的代码改动。没有执行测试，因为本轮未改代码；此前证据仍绑定原实现 SHA。

### PR / commit / cleanup 决定

- PR #67–#80 的当前依赖关系仍按 GitHub 实际状态保留；无 PR 被合并、关闭或改 base。PR #74 是当前 worktree 中唯一相关开放 PR；#75/#78/#79 没有本地 worktree。
- 对应已 merged PR 的 clean worktree 记 `COMMITTED_AND_PUSHED`，不是新集成或产品验收声明。
- 三个上轮移除 worktree 的结果仍为 `SAFE_TO_REMOVE`，branch refs 保留；本轮没有进一步删除。
- “无有效成果”判断只用于避免重复提交生成物，不据此删除对应 MAEF 文件或 worktree；无法确认运行时/恢复职责的工作树均保持。

### 最终复核

检查后仍为 38 个 worktree；`origin/main` 保持 `b279e26f633d452954d6ccb81b7e90351be447c5`，主 worktree原有 tracked 内容无变化；MAEF 原始账本、`.maef/runtime/`、PR 和远端提交均未修改。报告是主 worktree 当前唯一新增未跟踪文件。

## 第三轮：资产持久化与安全回收（2026-12-30）

### 最终汇总

- 清理前 38 个 Worktree；清理后 **26 个**，本轮通过普通 `git worktree remove` 安全移除 **12 个**。
- 剩余 26 个中，**24 个 dirty、2 个 clean**。24 个 dirty 均继续保留；两个 clean 工作区分别有本地唯一提交/未完成 Task，或仍关联开放 PR #74，也继续保留。
- 本轮没有产品源代码 diff，未新建产品提交、push 或 PR；没有删除本地/远端分支，没有改动 main、MAEF 账本或 runtime 数据库。
- 38 个工作区在清理前均执行过 `maef progress check --project .`：退出码 0，`VALID_WITH_HISTORICAL_WARNINGS`，无当前结构性 issues，保留 3 条旧 v0.3 digest mismatch 历史告警。
- `/workspace` 可用空间由上一轮约 290 MiB 增至当前 `df -h` 显示约 **2.3 GiB**。文件系统显示值经取整，不能据此把空间增量精确归因到每个目录；实际释放主要来自移除工作树内可重建的 `node_modules/` 和 `dist/`。
- 当前 root `origin/main` 为 `b279e26f633d452954d6ccb81b7e90351be447c5`；主工作树 HEAD 仍为 `2b126d7455221377c98f289281bae78fb16dbf04`。开放 PR #72–#80 的 stacked 依赖未改动，未合并任何 PR。

### 本轮移除的 12 个 Worktree

每一项在删除前均核对过：工作树 clean、对应 Task 已在 main 完成、相关 PR 已合并、HEAD 属于 main 历史、无运行进程 CWD、无 `.maef/runtime/state.sqlite3` 或其他数据库、无活动 PR 依赖。仅存在可重建的依赖/构建目录。删除使用普通 `git worktree remove`；分支引用全部保留。

| 原路径 | branch / 原始 HEAD | 关联 PR | 处理结果 |
|---|---|---|---|
| `/workspace/aecc-acceptance-engine` | `codex/feature/mvp1-acceptance-engine` / `9e0fbf75d90d0650b0892620c90fdd726d5c5374` | #25 MERGED | `SAFE_TO_REMOVE`；保留 branch |
| `/workspace/aecc-ci-test-stability` | `codex/feature/mvp1-ci-test-stability` / `541e54737e8efa6c85930f7838b5a8303b24e3fc` | #29 MERGED | `SAFE_TO_REMOVE`；保留 branch |
| `/workspace/aecc-goal-requirement` | `codex/feature/mvp1-goal-requirement-persistence` / `98538eaeb782685479be796b6efcbc75b441398c` | #20 MERGED | `SAFE_TO_REMOVE`；保留 branch |
| `/workspace/aecc-human-intervention` | `codex/feature/mvp1-human-intervention` / `e96703f16126c5bbec92ce60689cf3b6acde8c36` | #27 MERGED | `SAFE_TO_REMOVE`；保留 branch |
| `/workspace/aecc-main` | `codex/feature/mvp1-goal-dependency` / `3e1a888a0877fba243b7e27ba0c83ef0550656fe` | #22 MERGED | `SAFE_TO_REMOVE`；保留 branch |
| `/workspace/aecc-run-management` | detached / `65012c8a8d08483fbec47ed55308bd56aeaee951` | #28 MERGED；HEAD 为 merge commit | `SAFE_TO_REMOVE`；保留相关 branch refs |
| `/workspace/aecc-runtime-identity` | `codex/feature/mvp1-runtime-identity-architecture` / `956f2a61c1a4d2522a732a480cf3383e2250d605` | #34 MERGED | `SAFE_TO_REMOVE`；保留 branch |
| `/workspace/aecc-task-management` | `codex/feature/mvp1-task-management` / `7c467118f3f90b15be2e77aba7a4e419d3912c22` | #26 MERGED | `SAFE_TO_REMOVE`；保留 branch |
| `/workspace/aecc-workspace-fencing` | `codex/feature/mvp3-workspace-lifecycle-fencing` / `d29c82036c6d86f90e70208d01dce5e99d9824da` | #35、#36 MERGED | `SAFE_TO_REMOVE`；保留 branch |
| `/workspace/aecc-workspace-status-race` | `codex/test/mvp3-workspace-status-race` / `70679d39f6b87215841dbe36c70b0757311fd3b9` | #37 MERGED | `SAFE_TO_REMOVE`；保留 branch |
| `/workspace/aecc-workspace-status-ui` | `codex/feature/mvp3-workspace-status-ui` / `b6be5475f51f967142cde4cafeef56455dd2de16` | #32 MERGED | `SAFE_TO_REMOVE`；保留 branch |
| `/workspace/aecc-worktree-containment` | `codex/feature/mvp3-worktree-containment` / `28f1b777ff45f4e3a645a7876c082b22b6d93517` | #31 MERGED | `SAFE_TO_REMOVE`；保留 branch |

### 当前保留的全部 26 个 Worktree

下列 26 个均为 `PRESERVED_FOR_CONTINUATION`。路径、分支、HEAD 和 dirty 内容详见前文第二轮 38 行逐项清单；其中 12 个已移除项由上表覆盖。没有遗留 `NEEDS_INVESTIGATION` 状态，但仍有必须保留并后续解决的账本/证据差异。

`/workspace/aecc`, `aecc-acceptance-persistence`, `aecc-agent-delegation`, `aecc-authorization-grant-lifecycle`, `aecc-core-database-recovery`, `aecc-core-project-store-integration`, `aecc-event-audit`, `aecc-evidence-center-ui`, `aecc-evidence-registry`, `aecc-first-usable-core-bootstrap`, `aecc-goal-progress-summary`, `aecc-goal-task-tree`, `aecc-intervention-center-ui`, `aecc-local-identity-adapter`, `aecc-local-principal-contract`, `aecc-local-runtime-identity`, `aecc-membership-auth-revalidate`, `aecc-production-api-authorization`, `aecc-provider-capability-contract`, `aecc-run-plan-details`, `aecc-task-dependency`, `aecc-task-run-details`, `aecc-task-run-next`, `aecc-task-run-pagination`, `aecc-task-status-filter`, `aecc-task-version-history`。

### 两项原 NEEDS_INVESTIGATION 的处理

1. **`aecc-acceptance-persistence`**：本地唯一提交 `f671ad341f5092dc5a1217fe3c93ea61580c590b` 的 patch-id 与已合并历史提交 `c086466e82fc44e9cd80d386bb510986e7a3d7c7` 相同，确认没有独有产品实现；该 branch 仍没有 remote ref，且本地旧 MAEF Task 仍 IN_PROGRESS、无测试。保留其 branch/worktree，不创建重复 PR，不重写旧 Task 记录。处理分类为 `PRESERVED_FOR_CONTINUATION`，后续应在保留历史的前提下核对本地 Task 与 main 已完成 Acceptance Engine Task 的关系。
2. **detached `aecc-run-management`**：HEAD `65012c8a...` 是已合并 PR #28 的 merge commit，位于 main 历史；官方 Task 已 DONE，工作区 clean，无数据库或活动进程，只有可重建依赖/构建目录。满足安全门禁后移除，分类 `SAFE_TO_REMOVE`。

### 持久化资产与 MAEF 差异

- 117 个 untracked 路径（含 root 本报告）和 6 个 tracked MAEF 修改在本轮均已逐项查看；没有源代码修改。按类别保留：MAEF Task/checkpoint/test index 与 run records、恢复快照、失败 setup 日志、历史 E2E/CI/review 日志、runtime ignore 文件、依赖目录。
- `task-version-history` 有 84 项跨多个 Task 的未跟踪记录/日志；没有批量提交，避免混合多个 Task 或覆盖历史。属于 PR #65 的若干 B1116A8 日志和 Review 文件未在 main 中找到对应文件；保留在原 Worktree，后续应按实际记录引用和内容校验后单独归档。
- `task-status-filter` 的 864,766-byte MAEF recovery JSON 结果为 `NEEDS_REVALIDATION`，属于原始恢复证据；保留，不宣称恢复通过。
- Local Identity Adapter 的 check run `CHECK-LOCAL-IDENTITY-FINAL-BBA3A79` 是 PASS，绑定实现 `bba3a79...`；其索引/run/log 仍在本地、PR #72 仍 OPEN。未将该旧实现结果当作最终 Head 验收。
- Evidence Registry 的本地 Task/test 记录与 main 中相同 ID 的记录存在内容差异；不覆盖 main 版本、不将冲突记录并入产品 PR。
- Task Version History、Task Dependency 等 MAEF checkpoint 与 GitHub/main 的后续状态存在过期差异。根 `maef progress recover --project . --summary --remote` 为 `NEEDS_REVALIDATION`，其中 PR #21 已合并和旧测试 stale 等事实如实保留；本轮没有为了消除告警而改写账本。
- root `maef progress check --project .` 退出 0，`VALID_WITH_HISTORICAL_WARNINGS`，issues 0；它不等于所有 Task 已恢复或已验收。

### MVP-3 计划增补

在 `docs/MVP-DETAILED-PLAN.md` 的 MVP-3 增加了尚未显式覆盖的要求：AECC 生命周期与 Git 实际状态分离；Project/Repository/Task/Run/Agent/PR/恢复职责关联；只读导入及未知来源保留/审计；把活动 Task、恢复职责和未合并 PR 依赖加入回收门禁并执行最终复查；共享 Git common directory 去重的磁盘监控及新任务容量门禁。资源不足只阻止非必要启动，不删除代码。冻结的 `docs/PRODUCT-REQUIREMENTS-BASELINE.md` 未修改。

### 本轮边界与后续

- 本轮安全回收完成；26 个剩余工作树没有被批量清理。运行中的 `/workspace/aecc-evidence-center-ui` 服务继续保留。
- 清点与回收阶段没有产品代码提交；本报告和 MVP-3 计划增补已作为独立文档提交（提交链起始于 `4c1f13b`，最终 head 以 PR 当前状态为准），推送分支 `codex/docs/worktree-lifecycle-third-round`，并创建 PR [#81](https://github.com/zwdjoin/aecc/pull/81)（OPEN，未合并）。清点结束后新建的 `/workspace/aecc-worktree-lifecycle-third-round` 是该文档 PR 的干净工作树，不计入上文 26 个既有工作区；因此当前 Git worktree 总数为 27。PR 不代表正式产品验收。MVP-G0 / macOS 状态不变。
- 下一步建议：将本报告和 MVP-3 计划更新通过独立文档 PR 持久化；随后分别处理本地 Acceptance Task 重复历史、#65 遗留测试 artifact 是否可按 MAEF 引用归档、以及 MAEF restore 的过期 checkpoint。任何历史记录均须保留原件。

## 第四轮：紧急空间回收（2026-12-30）

### 清理前后

- 清理前：`/workspace` 总容量约 7.9 GiB，可用约 2.2 GiB；Git Worktree 27 个。
- 清理后：总容量约 7.9 GiB，可用约 4.7 GiB；Git Worktree 仍为 27 个。
- 实测可用空间增加 **2,580,963,328 bytes（约 2.404 GiB）**。本轮没有移除 Worktree 或 Git 分支。
- 清理了 15 个已合并历史 PR 对应工作树中的可重建 `node_modules/`。每项在删除前均核对 PR 已 MERGED、HEAD 已包含于 `origin/main`、目标目录已登记为 Worktree、无进程 CWD 落在该工作树；删除后该 Worktree 的 Git status 与删除前一致。

| Worktree | 已合并 PR | 清理对象 | 处理 |
|---|---:|---|---|
| `/workspace/aecc-core-database-recovery` | #69 | `node_modules/`（约 160 MiB） | 删除依赖；`.maef/runtime/` 保留 |
| `/workspace/aecc-event-audit` | #23 | `node_modules/`（约 160 MiB） | 删除依赖；MAEF 修改保留 |
| `/workspace/aecc-evidence-registry` | #24 | `node_modules/`（约 160 MiB） | 删除依赖；本地证据保留 |
| `/workspace/aecc-goal-progress-summary` | #53 | `node_modules/`（约 167 MiB） | 删除依赖；`.maef/runtime/` 保留 |
| `/workspace/aecc-goal-task-tree` | #42 | `node_modules/`（约 167 MiB） | 删除依赖；`.maef/runtime/` 保留 |
| `/workspace/aecc-intervention-center-ui` | #44 | `node_modules/`（约 167 MiB） | 删除依赖；`.maef/runtime/` 保留 |
| `/workspace/aecc-local-principal-contract` | #71 | `node_modules/`（约 160 MiB） | 删除依赖；`.maef/runtime/` 保留 |
| `/workspace/aecc-provider-capability-contract` | #70 | `node_modules/`（约 167 MiB） | 删除依赖；`.maef/runtime/` 保留 |
| `/workspace/aecc-run-plan-details` | #55 | `node_modules/`（约 167 MiB） | 删除依赖；MAEF/测试记录保留 |
| `/workspace/aecc-task-dependency` | #30 | `node_modules/`（约 160 MiB） | 删除依赖；checkpoint 保留 |
| `/workspace/aecc-task-run-details` | #41 | `node_modules/`（约 167 MiB） | 删除依赖；`.maef/runtime/` 保留 |
| `/workspace/aecc-task-run-next` | #39 | `node_modules/`（约 167 MiB） | 删除依赖；`.maef/runtime/` 保留 |
| `/workspace/aecc-task-run-pagination` | #54 | `node_modules/`（约 167 MiB） | 删除依赖；`.maef/runtime/` 保留 |
| `/workspace/aecc-task-status-filter` | #56 | `node_modules/`（约 167 MiB） | 删除依赖；864,766-byte recovery evidence 保留 |
| `/workspace/aecc-task-version-history` | #65 | `node_modules/`（约 167 MiB） | 删除依赖；84 项 MAEF/日志资产保留 |

### 保留与验证

- 保留 root 工作树依赖、Acceptance Persistence 的依赖（本地 Task/提交尚未闭环）、所有开放 PR 工作树依赖，以及运行中的 Evidence Center 工作树依赖。
- Evidence Center 服务进程仍运行在 `/workspace/aecc-evidence-center-ui`；没有清理其数据或依赖。
- `.maef/runtime/`、SQLite 文件、MAEF 账本、历史证据、未提交内容和未跟踪文件均未删除。
- 主工作树 HEAD、tracked 内容和 PR 状态未改；清理目标的 Git status 前后相同。根 MAEF Check 仍为 `VALID_WITH_HISTORICAL_WARNINGS`、issues 0。
- npm 缓存约 35.5 MB，未清理：`npm cache clean --force` 因 `/home/agent/.npm` 所在位置只读而以 `EROFS` 失败，缓存大小前后相同。未尝试绕过只读限制。
- 仍保留的依赖属于当前 root、未闭环的本地 Task、开放 PR 或活跃 Evidence Center；没有发现可安全清理的其他大型依赖目录。

## 第五轮：已合并 PR 工作树回收（2026-12-30）

### 结果

- 按 Git 分支名定位本地 Worktree。起始 27 个，安全移除 **3 个**，最终 **24 个**；未删除本地或远程分支。
- 当前 `origin/main` 为 `a12e6e551de6d7b40c192ba231493980092c76d3`，包含 PR #72–#77 和 #81。PR #75 的分支没有本地 Worktree，按要求跳过。
- 被移除的是：
  - `/workspace/aecc-local-runtime-identity`（PR #74）：clean，HEAD 在 main，无运行进程、runtime 数据或独有证据。
  - `/workspace/aecc-membership-auth-revalidate`（PR #76）：HEAD 在 main，无运行进程；runtime DB 只含空表、无 Task/Event/Lease 数据。普通 `git worktree remove` 因未跟踪 runtime 文件拒绝后，仅删除该空 DB、WAL/SHM 边车和 `.gitignore`，再用普通 `git worktree remove` 移除。
  - `/workspace/aecc-worktree-lifecycle-third-round`（PR #81）：clean，合并提交及报告文档均在 main，无独有资料或进程。
- 分支 `codex/feature/local-runtime-identity`、`codex/feature/project-membership-authorization`、`codex/docs/worktree-lifecycle-third-round` 均保留。
- `df -h` 清理前后都显示可用约 4.7 GiB；已用显示由 2.9 GiB 降到 2.8 GiB。前后没有采集字节级 free-space 值，故不伪报精确释放量。

### 保留的已合并 PR Worktree

- `/workspace/aecc-local-identity-adapter`（#72）：保留唯一 CHECK PASS 记录/日志，绑定旧实现 `bba3a793...`；main 上 Task 仍为 VERIFYING，未将它当作最终 Head 验证或擅自补写 MAEF。runtime Lease 已过期，无运行进程。
- `/workspace/aecc-authorization-grant-lifecycle`（#73）：main 上 Task 仍为 VERIFYING；runtime DB 留有 RUNNING 快照和过期 Lease。MAEF 恢复检查没有及时返回，不能确认无恢复职责，故保留。
- `/workspace/aecc-agent-delegation`（#77）：main 上 Task 已 DONE，但本地 runtime DB 留有旧 RUNNING 状态和过期 Lease，另有唯一 setup/dependency failure logs；为保留原始失败资料和待核对恢复状态，暂留。

三者均无运行进程 CWD，PR 已合并且提交已在 main；保留原因是本地 MAEF/诊断资料未完成归档或恢复关系核验，不是代码未推送。

### 未合并 PR 与最终检查

- 未合并 PR #67、#68、#80 的本地 Worktree 保留；其本地分支分别与 GitHub refs 完全一致。PR #78、#79 没有本地 Worktree，没有重新创建。#75 同样无本地 Worktree。
- Evidence Center 服务继续运行，`http://127.0.0.1:3214/` 返回 HTTP 200；未触碰其工作树或依赖。
- 根 `maef progress check --project /workspace/aecc` 退出 0，`VALID_WITH_HISTORICAL_WARNINGS`，issues 0，历史 warnings 3；未改写 MAEF 账本。
- 主工作树 tracked 内容未变；报告仍是原有未跟踪报告文件的追加更新。本轮没有产品代码变更，也没有创建额外 PR。


## 第六轮：24 个 Worktree 全量审计与最终回收（2026-12-30）

- 清理前 24 个，已逐一分类；清理后 5 个，满足最多 5 个的目标。完整逐项表格、PR/MAEF 状态和归档清单见 [最终清理报告](WORKTREE-FINAL-CLEANUP-2026-12-30.md)。
- 19 个历史 Worktree 已通过 Git Worktree 管理命令回收；保留 root、Evidence Center 活跃服务、PR #67、#68、#80 工作区。所有分支引用保留。
- 81 个独有或冲突的证据/日志文件（1,123,598 bytes）及 13 份只读 Runtime DB JSON 导出已归档；MAEF 原始账本未被覆盖。PR #78/#79 无本地 Worktree。
- MAEF check: `VALID_WITH_HISTORICAL_WARNINGS`, issues 0；recover: `NEEDS_REVALIDATION`，不据合并状态强行闭环 Task。
- 初始磁盘可用 4,963,635,200 bytes。清理后精确空间数据、提交和 PR 结果在最终报告验证附录补记。
