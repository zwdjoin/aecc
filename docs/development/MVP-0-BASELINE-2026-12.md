# MVP-0 基线与技术验证记录

> 状态：Cloud 可观察范围已盘点；MVP-G0 尚未通过。  
> 基线提交：`e842525b3b51dec74085235c2f5ee7d28d1ad1be`  
> 需求基线：AECC-PRB-1.0；本记录不修改冻结需求、愿景、架构或验收标准。

## 1. 执行边界

- Orca Worker 已由用户确认停止；当前接管在 `/workspace/aecc` Cloud checkout 进行。
- MAEF 提供单 Task 工程执行、测试、任务进度与恢复；AECC 负责跨 Task 项目规划和协调。未要求 MAEF 接管项目级调度。
- 本次授权覆盖 MVP-0 基线盘点和技术验证。PR 创建、推送/合并、部署、数据迁移、需求/架构/权限变更不由本记录推导授权。
- 当前环境为 Linux x86_64、Node `v24.22.3`、npm `11.19.1`。macOS/Tauri 实测只能在目标 macOS 环境完成。
- Cloud 可见工具：`codex-cli 0.172.0-alpha.2`；未发现 Claude CLI、Cargo/Rust 或 Tauri CLI。现有 AECC 受控委派版本门禁针对 `0.166.0`，所以本轮没有启动真实 Codex Session/任务，也没有访问任何私人会话。

## 2. Git、远端与产品基线

| 项目 | 观察结果 |
|---|---|
| 仓库 | `zwdjoin/aecc`，origin `https://github.com/zwdjoin/aecc.git` |
| 当前分支/HEAD | `work` / `e842525b3b51dec74085235c2f5ee7d28d1ad1be` |
| 工作树/worktree | 干净；仅 `/workspace/aecc` 一个 worktree |
| 远端 main | `e842525b3b51dec74085235c2f5ee7d28d1ad1be`，与本地 HEAD 相同 |
| PR | GitHub 当前查询未发现 open PR；PR #16 已合并，merge commit `a815bd904464568857cf8646dee57959a2159946` |
| 当前开放 Issue | #14 明确 AECC 管理跨 Task；MAEF 管理单 Task 执行/测试/恢复 |
| 项目规则 | AECC 根目录没有 AGENTS.md；MAEF 原生 Skill 规则已从 `/workspace/maef/skills/maef-native-development/` 读取 |

权威基线文件：`PRODUCT-REQUIREMENTS-BASELINE.md`、`PRODUCT_VISION.md`、`architecture/AECC-OVERALL-ARCHITECTURE.md`、`PRODUCT-DEVELOPMENT-PLAN.md`、`MVP-DETAILED-PLAN.md`。计划定义 MVP-0 至 MVP-8 和 MVP-G0 至 MVP-G8；当前先完成 MVP-0。

## 3. MAEF 恢复事实

通过 MAEF 源码 CLI（`PYTHONPATH=/workspace/maef/src python -m maef.cli`）只读运行：

- `progress recover --project /workspace/aecc --summary`：`NEEDS_REVALIDATION`，账本 revision 5，4 项历史任务，正式验收 `UNKNOWN_NOT_INFERRED`。
- `progress check --project /workspace/aecc`：`INVALID`。报告部分历史实现/测试 commit object unavailable，以及历史测试记录的 `docs/development/STATUS.md` artifact digest mismatch。
- 恢复输出未请求实时远端查询，故 MAEF 输出中的 PR/远端状态为 NOT_REQUESTED；GitHub PR #16 与 open PR 状态另由连接器查询核实。
- 历史任务状态（资源中心 `DONE`，任务视图/受控委派 `VERIFYING`，Agent 监控 `IN_PROGRESS`）不等于当前 MVP-0 进度或产品验收。
- 未修改 `.maef`、历史测试记录或状态摘要；不得为清除历史诊断覆盖不可变证据。

## 4. 当前代码能力及结构

### 现有可复用代码

- 运行入口：`server/index.ts` → `server/app.ts`；Express API、React/Vite UI 共用本地 Node 服务。
- 项目/仓库与工作区绑定：`server/registry.ts`，JSON 持久化、原子 rename；绑定时 realpath 并限制允许根路径。
- Agent 与 Provider：`server/agent-registry.ts`、`server/codex-adapter.ts`、`server/codex-cli.ts`；支持受限 Codex 元数据读取及显式登记会话的 CLI 事件快照。Claude 目前只有 Agent 平台登记项，不等于真实 Provider 支持。
- 受控委派：`server/delegation.ts`、`server/execution-policy.ts`；固定 CLI/参数，预览后显式确认，权限仍为 read-only，预算不是硬限制；没有验证 containment 时拒绝真实启动。
- 资源：`server/resources.ts` / `resources.json` 记录来源明确的 Session 累计用量观测；缺失值保持未知。
- 外部数据：GitHub adapter 为只读；MAEF adapter 调用有界只读 recovery/tasks 契约。
- 当前持久化仍是本地 JSON：projects、workspaces、agents、delegations、resources；**尚无 SQLite Core、Tauri Desktop、完整 Runtime/Worktree 生命周期**。

### 依赖图（观察到的现状）

```text
React UI (src/main.tsx, DelegationCenter, ResourceCenter)
  └─ HTTP /api/*
      └─ Express app (server/app.ts)
          ├─ Registry / WorkspaceBindings (projects.json, workspaces.json)
          ├─ AgentRegistry (agents.json)
          ├─ DelegationManager + execution-policy (delegations.json/snapshots)
          ├─ ResourceStore (resources.json)
          ├─ GitHub adapter (read-only API/cache)
          ├─ MAEF adapter (fixed CLI, read-only)
          └─ Codex App Server / CLI adapters (explicit allowlist)
```

依赖图是源码静态盘点；未声称完成目标 Domain/Application/Infrastructure 分层。目标分层、SQLite 和领域对象仍按冻结 Core 设计在后续阶段实现。

## 5. 当前基线验证

| 命令 | 结果 | 证据范围 |
|---|---|---|
| `npm ci --cache /tmp/aecc-npm-cache` | PASS；147 packages installed；锁文件未变化 | Cloud Linux 当前 HEAD |
| `npm run check` | PASS；63 项服务端测试，安全凭据扫描通过 | 当前 HEAD；不包含 E2E |
| `npm run build` | PASS；TypeScript 与 Vite production build | 当前 HEAD |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm run test:e2e` | PASS；19 项 Playwright 测试 | Cloud Linux 当前 HEAD，使用系统 Chromium 1.66.0 |

第一次无隔离 cache 的 `npm ci` 因 `/home/agent/.npm` 不可写且 tarball cache 错误失败；改用 `/tmp/aecc-npm-cache` 后成功。保留此环境失败事实，不改依赖锁文件。

## 6. 运行时数据盘点

- `.data/` 被 `.gitignore` 忽略；当前 checkout 无 `.data` 目录，无法盘点 Cloud 外或 macOS 本机用户数据。
- 结论仅为“Cloud checkout 未提供运行时数据”；数量、schema、hash、敏感字段分布、真实用户配置均为 UNKNOWN。
- 没有复制、输出、备份或迁移用户数据。进入任何真实数据盘点前，应在授权的目标环境仅做只读清单，绝不输出秘密值；备份/迁移按独立门禁处理。
- 代码映射参考 `architecture/AECC-CURRENT-IMPLEMENTATION-MAPPING.md`，其中记录的 JSON 文件/容量限制是源码/文档盘点，不是当前用户实例的数据数量。

## 7. Worktree 安全验证

### 现有证据

- `WorkspaceBindings.bind` canonicalize root 并检查配置允许根目录。
- Delegation binding 检查路径、仓库身份、Git include 配置和精确 Codex CLI 版本；真实启动还要求 containment check 成功。
- 当前测试覆盖越界根目录、非法工作区、symlink 快照、仓库/授权变化、重启不自动重跑等局部边界。

### 未覆盖的 MVP-0/MVP-3 工作

- 当前代码没有完整创建/释放 Git worktree 生命周期；以上局部校验不证明 `.git` 文件/common-dir 识别、分支唯一性、symlink/path traversal、未提交/未推送保护、并发锁/fencing 或异常恢复安全。
- 通过隔离临时目录直接调用 `WorkspaceBindings.bind`：允许根目录接受、根目录外路径拒绝、允许根内指向外部的 symlink escape 拒绝。结果 PASS，验证当前绑定函数的 canonical-root 限制；不证明 Git Worktree 生命周期/fencing。
- 本轮只在自动清理的 `/tmp` 临时 Git 仓库创建 linked worktree：观察到 linked `.git` 为文件，`git rev-parse --git-common-dir` 指向主仓库 `.git`，`--git-dir` 指向 `.git/worktrees/linked`；新增 untracked 文件在只读 status 检查后仍存在。结果 PASS 仅证明 Git 原生命令和夹具行为，不验证 AECC containment 实现。
- 建议在临时测试仓库为后续实现设计负面/正面用例：main repository 与 linked worktree；`.git` directory 与 `.git` file；共同 common-dir 识别；重复分支/路径冲突；root 外路径、父目录 symlink、dangling symlink、`..` traversal 拒绝；未提交及 untracked 文件保留；异常退出后状态为 Unknown/Reconciliation，不自动删除或重试。
- 真实 Worktree 实验需在明确隔离的临时目录执行，不能对 `/workspace/aecc` 或未知用户仓库做写入实验。MVP-G3 仍未通过。

## 8. 桌面与 Provider 验证缺口

| 能力 | 当前结论 | 后续证据需求 |
|---|---|---|
| Tauri 2 + Node sidecar | DEFERRED；用户要求 macOS 先跳过、后续验证；当前 Linux 也不能验证 macOS bundle/生命周期 | 后续在目标 macOS 上验证启停/重启、健康检查、单实例、退出清理、崩溃恢复、应用数据目录、localhost/IPC 不暴露 LAN |
| Codex | 代码已有 0.166.0 相关只读/受控 CLI 路径及历史证据；不能把旧版本/旧机器结论当成当前环境实测 | 当前获准 Mac 版本和执行路径的 Probe、Start、事件、取消确认、断线、恢复；区分真实与模拟，不保存 prompt/reply |
| Cloud Codex CLI | 可执行 `codex --version`，报告 `0.172.0-alpha.2`；版本不符合现有 `0.166.0` 门禁，未启动任务 | 在目标 Mac 上使用项目/用户明确选定且受支持的版本重新做能力探测 |
| Claude Code | 当前环境无 `claude` 可执行文件；能力 UNKNOWN | 在目标环境通过官方受支持接口/CLI 探测；启动、事件、权限、取消、恢复全测通过才纳入首发 |
| Tauri toolchain | 未发现 `cargo`、`rustc` 或 `tauri` 命令 | 在目标 macOS 环境按项目批准的版本准备并验证 |
| Playwright | PASS；19 项 Playwright 测试 | `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm run test:e2e`，Cloud Linux 系统 Chromium 1.66.0 |

不因“全部批准”推断用户已授权读取本机未指定的私人 Session/凭据；本记录不执行真实 Provider 研发任务。

## 9. MVP-G0 判定

| 条件 | 状态 | 说明 |
|---|---|---|
| 关键数据/权限未知项明确 | PARTIAL | Cloud 数据缺失、macOS 数据与 Provider 授权边界已列出；需在目标 Mac 补齐 |
| 桌面路线有实测结论 | DEFERRED | 按用户要求跳过 macOS/Tauri，后续在目标系统验证；不阻塞当前 Cloud 盘点 |
| Codex 至少有安全执行路径 | PARTIAL | 当前有固定版本/显式确认/containment fail-closed 代码与历史证据；需当前受支持环境重测 |
| Worktree containment 有测试设计 | PARTIAL | Git `.git` 文件/common-dir 临时夹具已实测；路径逃逸、symlink、成果保护及 AECC 集成验证仍待执行 |
| MVP 需求和不做范围冻结 | PASS | AECC-PRB-1.0 和 MVP Plan 1.0 已冻结；本次未改范围 |

**Gate MVP-G0：OPEN / NOT YET PASSED。** macOS/Tauri 项按用户要求延期，不阻塞当前 Cloud 可执行工作；其验收仍未满足。当前运行时数据不可见，且当前 Cloud Provider 能力与 Worktree 完整安全仍未验证，因此不能宣告 Gate 通过。

## 10. 下一步

1. 继续完成 Cloud 上的 MVP-0 只读现状梳理和隔离安全用例；不触碰真实用户仓库。
2. 将 Tauri/sidecar、macOS 数据与 Provider 能力验证保留为后续任务；用户明确要求本轮先跳过 macOS。
3. 在 macOS 任务未完成前，MVP-G0 保持 OPEN，不提前开始 MVP-1。
4. 依据全部真实证据更新本记录和现有恢复入口；只有满足冻结的 Gate 条件才报告 MVP-0 完成。

## 11. 授权/边界记录

用户在本会话确认：“全部批准”，对应此前列明的 MVP-0 Cloud 基线盘点与验证计划。当前允许只读盘点、MVP-0 必要验证和本报告记录；未包含 PR 合并、发布、数据迁移、真实私人凭据/session 使用或冻结需求/架构变更。任何未观测主机状态继续标 UNKNOWN。

## 12. 2026-12-27 Cloud-first 持续研发续记

### 范围与恢复

- 用户明确要求 Cloud-first 持续研发；保持 AECC-PRB-1.0、愿景、总体架构和验收标准冻结。Cloud MVP-1 Core/SQLite 基础可在 MVP-G0 保持 OPEN 时作为独立产品基础工作推进；不将其记为 MVP-G0 PASS。
- 用户指定 macOS Native SQLite 兼容由 Mac 专项会话负责；本 Cloud 会话不重复运行 macOS 实测。最新 main 的 PR #19 / `2aa1d2ba55f6cdaab60443f12e36409a5be30963` 已提供 Mac 专项报告：macOS 26.6.2 arm64 上 Web/Node 基础和隔离 JSON 重启读回有限 PASS，但 Tauri Desktop 总体验收 BLOCKED。该报告的基线没有 SQLite 实现，故 `better-sqlite3` 13.2.0/native addon 兼容仍未验证。Tauri 构建和打包、Node Sidecar 生命周期、macOS IPC 和权限、Keychain、签名/公证、升级和回滚仍未完成。
- 当前 Git 分支 `codex/feature/mvp1-cloud-foundation`，符合 MAEF Agent namespace/type/topic 命名；实现提交 `ecd858521c373c9cda761fa76144d7c38d876fa5` 与续记提交 `de725118daa81217b42d29abf14fdf6bc0dab19b` 已推送。PR #18 open；按 MAEF 命名约定关闭了误用未加 namespace 分支的旧 PR #17（未合并）。无用户数据迁移；旧 JSON 未改动。
- 原 MAEF `.maef/progress.json` revision 5、任务/测试记录未修改。`progress recover --remote --summary` 仍报告 `NEEDS_REVALIDATION`；`progress check` 为 `INVALID`，原因是多个历史 task/test commit objects unavailable 且历史 STATUS artifact digest mismatch。原始 ledger/evidence 保留。
- MAEF `project-record` 尝试增加本轮授权条目时，因上述旧证据问题拒绝写入；未绕过或删除旧记录。此批任务的 MAEF task/test 写入仍被同一全局历史校验阻塞，故下面的本地项目记录保留可恢复事实，但不冒称已进入 MAEF ledger。

### Provider 与 Workspace 复核

- Cloud CLI 观察版本为 `codex-cli 0.172.0-alpha.2`。现有 Codex CLI/App Server 适配器按 `0.166.0` 精确版本门禁；既有 `codex-cli.test.ts` 覆盖 0.172 alpha 的 fail-closed 结果。没有真实运行 0.172 Provider 工作，也没有将模拟事件当真实验证。0.166 历史成功与只读事件证据只适用于其记载环境/版本。
- 启动、事件、失败、取消、断线和恢复的当前 Provider 真实闭环仍未完成；尤其没有 0.172 alpha 的真实 Provider E2E。
- Worktree containment/lifecycle/fencing 的现有局部证据边界不变；本轮未对用户仓库做临时 Worktree 写实验，完整 `.git` 文件/common-dir、路径逃逸、未提交保护、锁/fencing、异常恢复仍未验证。

### Cloud Core/SQLite 交付与验证

- 已实现并提交最小 Cloud Core 基础：`better-sqlite3` 13.2.0、不可变校验迁移、Project/Repository/Source-of-Truth Policy 初始 schema、Project/Repository repository、SQLite WAL/FK、事务、乐观版本、在线备份及基本完整性检查。没有旧 JSON importer，也没有对 `.data` 或用户数据执行迁移。
- 生产适配器测试覆盖：迁移与约束、同步门闩下 6 个子进程真实并发首次打开、v1→v2 顺序升级与已有行保留、事务回滚、迁移 checksum drift 拒绝、备份恢复与完整性、备份 destination symlink 不触碰目标文件、备份文件 0600 权限及超时子进程清理。最终本地 `npm run check` 为 70/70 PASS，安全扫描 PASS；`npm run build` PASS。原始输出保存在 `evidence/MVP1-SQLITE-CORE-REVIEW-FIX3-CHECK.log`（SHA-256 `d4a1f92daf4eb450bde858955318b8ca37cd59e5a24528ef95bd9f0bc6d301a4`）及 `evidence/MVP1-SQLITE-CORE-REVIEW-FIX3-BUILD.log`（SHA-256 `4f92042209873f277abc61e08596d8bd3566abee68098c8831248ae6de192675`）。
- 临时 Cloud runtime probe `node scripts/mvp1-sqlite-cloud-probe.mjs` PASS；只证明 Node `node:sqlite` 临时夹具能力，不代表生产迁移、安全/崩溃恢复或跨进程生产写压力验收。生产实现另由上述 adapter tests 验证。
- 修复后本地代码测试 `npm run check`：70 tests PASS，security check PASS。`npm run build` PASS；`git diff --check` PASS。没有重复 Playwright（本轮未改 UI）；修复后 head 的 CI 需重新执行。
- 独立 review 发现迁移应用流程在拿写锁前读取 applied migrations，且此前“并发”测试实际由 `spawnSync` 顺序运行。修复已将迁移读取与应用纳入同一 `BEGIN IMMEDIATE` 事务；6 个子进程经同步门闩同时启动。修复过程首次触发 WAL `SQLITE_BUSY` 和升级测试参数错误，问题均已修复。第二轮 review 又发现超时用例清理不充分、测试数摘要过期和 backup destination path replacement 窗口；已增加超时释放/杀进程清理，更新摘要，并在权限为 0700 的随机私有目录中生成 0600 backup 后原子 rename；补 symlink destination 负面测试。最终 70/70 全量测试及 build 通过。PR CI run 192 是修复前 head 的历史结果，不适用于修复后代码，必须以当前 PR head 的后续 CI 作为最终 CI 证据。尚未验证进程崩溃注入、持续并发写压力和目标 macOS native build。

### MVP-0 状态与下一步

- MVP-G0 仍为 `OPEN / NOT YET PASSED`。PR #19 的 macOS Web/Node 有限 PASS 不等于 Desktop/SQLite/Provider Gate；Tauri/Sidecar/IPC/Keychain/安装回滚仍未实现或验证，Codex 当前真实 Provider 闭环及 Worktree 完整安全仍未验证。
- MVP-1 当前已实现范围仅为 Cloud Core/SQLite 基础切片；未合并、未验收。PR #18 open。GitHub Actions CI run 192 曾在 head `55e2f63f6387ae9c7ca263fe4ecc774aa4f7d14e` 上 PASS（npm ci、check、Playwright E2E）；其后独立评审发现迁移竞争与伪并发测试问题，旧 run 不作为修复后的最终 CI 证据。此处的本地全量 check/build 日志与修复代码一并保存，PR 的后续 CI 仍须在修复后 head 上通过。
- 下一项独立工作：按冻结计划实现更完整 Core 领域 schema/事务契约，继续验证 Provider 与 Worktree 可在当前 Cloud 环境安全执行的边界；迁移只做 schema/工具设计与无用户数据临时夹具，未获得独立迁移授权前不触碰用户数据。历史 MAEF ledger 修复需保留原始证据，不能覆盖/猜补缺失 commit。

## 2026-12-27 Goal / Requirement Persistence 持续研发续记

### PR18 当前证据

- PR #18 仍 open/unmerged，head `b61539777cc011aa6bf9f8c99646c6ce2cdb14db`，base `2aa1d2ba55f6cdaab60443f12e36409a5be30963`。GitHub Actions run #201 在该 head 上 `npm ci`、`npm run check`、Playwright install 和 E2E 全部 PASS；无自动合并。MAEF 分支规则要求 `codex/feature/<topic>`，PR18 当前符合该规范。
- PR18 独立 review 已修复 migration initialization race、真实多子进程并发验证、backup destination symlink 窗口和证据摘要；另有只读 review 确认 PR19 macOS 有限证据已正确并入且不宣称 MVP-G0 PASS。

### MVP-1 Goal / Requirement 切片

- 从 PR18 head 在独立 worktree `/workspace/aecc-goal-requirement` 创建分支 `codex/feature/mvp1-goal-requirement-persistence`。工作仍依赖 PR18，未改写/合并其分支。
- 设计文档为 `docs/architecture/AECC-MVP1-GOAL-REQUIREMENT-PERSISTENCE-PLAN.md`。冻结需求只读引用 AECC-PRB-1.0；默认外部权威 Requirement 不复制正文，保留 source namespace、source version、观察时间及验收快照。
- 实现 migration 0002：Vision/Goal 及不可变版本、当前版本 deferred composite FK、Vision 单一 approved-main 部分唯一索引、Goal 同项目父节点/vision 外键、Requirement reference/snapshot 及 source-version 唯一索引、Goal-Requirement 复合项目归属、CHECK 和不可变触发器。
- 实现 Planning Repository：Vision 与 Goal 当前/历史版本、expected-version 乐观冲突、原子主 Vision 切换、事务内树环检查、Requirement 观察快照幂等/漂移拒绝、跨项目关联防护。暂未实现 AECC-owned Requirement、Goal Dependency、Evidence 驱动 Goal Achieved、事件审计/outbox、API/IPC 或 UI。
- 独立设计/实现 review 的 P1/P2 已修复；最终只读复核无剩余 P1/P2。新增 migration/repository 测试涵盖 v1→v2 历史数据、约束、延迟 FK、不可变/历史版本、主 Vision 切换、验收快照与唯一性、Goal 环检测、两个进程同步竞争、规划数据备份恢复。
- 最终本地 Cloud Linux `npm run build` PASS，`npm run check` 79/79 PASS，security check PASS。证据日志：`evidence/MVP1-GOAL-REQUIREMENT-CHECK-BUILD.log` SHA-256 `5906773219dd1ff3d38d115b6dfcc4c1c25a110afea131516175d1eb6e22dafd`；`evidence/MVP1-GOAL-REQUIREMENT-CHECK.log` SHA-256 `9df18dbfb10cbbed8eaf922a64a8a9d0c0a0f979262ab7633e404fca4abb0281`。
- 该切片已实现、提交并推送；PR #20 open/unmerged，stacked on PR #18；GitHub CI #203 在实现 commit `e610ee156f84d34005483bc7de52002e632eb728` 与 CI #205 在最新 head `3c8d39b4b998e15bae54b659f833d789535dcac6` 上均 PASS（npm ci、check、Playwright E2E）。独立 review 无剩余 P1/P2。未合并/未产品验收，MVP-G0 仍 OPEN。

### MAEF 历史 NEEDS_REVALIDATION 调查

- `.maef/progress.json` revision 5 及历史 task/test entries 未改写。MAEF check 的 11 个 blocking missing-object 条目来自 3 个实现提交 `a104a7af490082eb9334e9e5845047ef0051ac63`（TASK-MODEL-RESOURCE-CENTER）、`93d235e7c717673632d62fe865e4081182f488e8`（TASK-CONTROLLED-DELEGATION）、`891afb05bd7716b371f0e27bc5417f885f9bc46e`（TASK-AGENT-RUN-MONITORING）及对应测试记录；另 4 个历史 SHAs 缺对象告警：`57a7f5272cce2a36cc87ad7f1554d30780bb26b3`、`ae1c8ddd5d5a6cdfd2c7e1223da5c933ac6fe179`、`d91581e3192fe2ca2c6a2bea6ba175ed91682589`、`0020c0b85dab9a4ef2228bcc866c5f64daf528ba`。
- 已将 PR #12/#13/#11/#8/#4 的远端 head refs fetch 到独立本地 `refs/maef/recovered/pr-*` 命名空间；7 个缺失 commit 均经 `git cat-file -e` 验证可读取，未移动项目分支或改写历史 ledger。`STATUS.md` 旧记录指向 commit `0020c0b85dab9a4ef2228bcc866c5f64daf528ba`；只读重算该提交中的文件 SHA-256 为 `0f8c6e075c2e343730c7da90cdf0a8c912fb4529db1aedcf028135b53482cc38`，与三条记录完全一致。当前同路径文件 hash 为 `b85681bd84a802fca90e3a52b5996a29007e98306f79cbdeb904cec6f64a4d34`，因此 check 的三条警告是旧 artifact 在当前路径已变化，而非原提交的 artifact hash 错误。对照证据存于 `evidence/MAEF-V0-3-STATUS-HISTORICAL-DIGEST-REVALIDATION.json`。`progress check` 为 `VALID_WITH_HISTORICAL_WARNINGS`；`progress recover --remote --summary` 仍为 `NEEDS_REVALIDATION`，有缺少 checkpoint、任务过期/未完成状态。没有重写旧条目或把历史 PASS 冒充当前重验证。
- 在历史告警保留的情况下，MAEF schema-v3 原生 `project-record`、`task-record`、`test-record` 已为本批建立 `CHG-MVP1-GOAL-REQUIREMENT`、`TASK-MVP1-GOAL-REQUIREMENT`（task revision 3，stage VERIFYING）及 CHECK/BUILD/CI 三条 immutable PASS test records。Ledger revision 为 6，execution 仍 INCOMPLETE、formal acceptance 为 NOT_ASSESSED。CI #203 摘录在 `evidence/MVP1-GOAL-REQUIREMENT-CI-203.json`，SHA-256 `b2f90e1cd4ff67f416a5336a4d834942c36f685991afdc9b94940d2217e31275`。

### 未完成并行验证和后续任务

- Provider 只读复核观察 Cloud `codex-cli 0.172.0-alpha.2`，`codex app-server --help` 标记接口为 experimental；AECC App Server、CLI projector 与 Delegation 均 fail-closed 要求 0.166.0。版本检查和 help 不是真实兼容性证据；没有启动任务或访问私人 Session。真实 Provider 启动/事件/失败/取消/断线恢复仍未验证。
- Worktree 只读复核确认已验证的仅是允许根路径与 symlink escape 拒绝；现有 delegation 使用独占 Agent 锁，但不是 Workspace lease/fencing。当前没有 `git worktree add/remove` lifecycle、`.git` 文件/common-dir 识别、generation fencing、dirty/untracked/unpushed 成果保护或异常恢复安全测试。MVP-G3 仍不得通过。
- Tauri 打包、Node Sidecar、macOS IPC/权限、Keychain、签名/公证/升级/回滚、macOS Native SQLite 兼容性仍交由后续 macOS 专项验证。
- 下一步：等待 PR #18 / #20 review 与合并门禁，修复后继续回归；不得自动合并。MVP-1 后续不依赖 PR 合并的工作可独立规划。Provider 需在明确授权、受支持的 0.166.0 环境跑真实生命周期；Worktree 需先设计隔离临时仓库测试并补完整 fencing/lifecycle 实现；MAEF 需按新证据修复/重验证历史 checkpoint 与未完成 Task，但保留旧条目。macOS Native/Tauri 事项由专项会话负责，MVP-G0 保持 OPEN。

## 2026-12-27 PR #18 / #20 整改与集成续记

本节为后续实际结果，替代上方当时的 open/stacked 状态快照；前述历史记录保留原样。

### PR #18 — Core / SQLite 备份安全

- 修复提交 `f169b883bea9e52ec539bebbe0669667bd7dc592` 与可移植路径叶名修正 `79340dc952e05705a26935ec0810ef60f1f83e34` 均在 PR #18 分支；最终 Head `79340dc952e05705a26935ec0810ef60f1f83e34`，Base `2aa1d2ba55f6cdaab60443f12e36409a5be30963`。
- `CoreDatabase.backup()` 规范化目标父目录并拒绝源数据库路径、WAL/SHM、源文件硬链接、任何已存在目标/符号链接及已存在 sidecar。目标使用同目录私有临时文件完成 SQLite 在线备份后以原子 `linkSync` 发布，避免覆盖现存或竞态创建的有效文件；保留 0700 临时目录、0600 备份文件与失败清理。
- 使用生产 `CoreDatabase` + `better-sqlite3` 验证源路径/规范化路径/目录 symlink/硬链接/sidecar 拒绝、活跃目标库保护、已有备份不被覆盖、恢复、危险操作拒绝后继续写入及 WAL checkpoint/关闭/重开数据完整。最终本地 `npm run check` 72/72 PASS（security check PASS），`npm run build` PASS。
- 独立 reviewer execution `/root/review_pr18_final` 对准确 Head `79340dc...` 复评 PASS，无 P1/P2。GitHub CI #211（Head 79340dc）及 main push CI #212（merge 后 main）均成功；verify job 包含 `npm run check` 和 Playwright E2E。
- PR #18 使用 Merge Commit 成功合并；主线 merge commit `343c617788fb542ba1cacbcc2a0372b5df75c8b0`。GitHub review 记录技术复评为 COMMENTED；这不是另一 GitHub 账户的正式审批。PR #18 已合并并已回读关闭/merged 状态。

### PR #20 — Goal 哈希与 Requirement observedAt

- PR #20 现以 `main` 为 base，base SHA `343c617788fb542ba1cacbcc2a0372b5df75c8b0`。在原 Goal 持久化分支先合并 PR #18 主线 Merge Commit，保留原实现提交 `e610ee156f84d34005483bc7de52002e632eb728` 的可达祖先关系。
- `createGoal()` / `reviseGoal()` 现在显式投影七个 GoalVersionInput 字段；标题 trim 后的同一规范化数据用于校验、SHA-256 和持久化。额外运行时字段不参与哈希。测试从读回的每条不可变历史版本内容重算哈希，并验证首尾空格、额外字段忽略、历史不变及乐观并发。
- `observedAt` 要求带时区的有效 ISO 8601 时间，拒绝非法日期/时间和无时区日期；合法偏移时间规范化为 UTC 毫秒 ISO 字符串。验证 snapshot 幂等保持原始观察时间及默认 UTC 时间。
- 修复最终代码 Head `606f3003c1f2285cd5d48d6ab09fb1b0c51f8d2a`；本地 `npm run check` 83/83 PASS（security check PASS），`npm run build` PASS。GitHub CI #216 在准确 Head 606f300 上成功，包含 npm ci、check 和 Playwright E2E。
- 独立 reviewer execution `/root/review_pr20_final` 针对 Base `343c617...` / Head `606f300...` 最终复评 PASS，无 P1/P2；早先发现的“需从已保存历史重算哈希”测试缺口已补齐并复评。
- MAEF `TASK-MVP1-GOAL-REQUIREMENT` revision 7 指向实现 commit 606f300，verification inputs 为当前迁移/领域代码/测试/计划和构建配置，并关联新一组不可变 CHECK/BUILD/CI PASS 记录：`CHECK-MVP1-GOAL-REQ-606F300-R2`、`BUILD-MVP1-GOAL-REQ-606F300-R2`、`CI-MVP1-GOAL-REQ-606F300-R2`。第一组 task-record/test-record 保留原记录；发现输出日志不应作为实现输入后，以新 revision/R2 测试记录替代，不改写旧证据。原 e610ee1 测试记录也未覆盖或改写。
- 本轮 MAEF `progress check` 为 `VALID_WITH_HISTORICAL_WARNINGS`，仍保留三条旧 `STATUS.md` digest mismatch。`progress recover --remote --pr 20 --summary` 总体为 `NEEDS_REVALIDATION`，原因包含缺失旧 checkpoint 和其他未完成 Task；Goal Task 自身 verification `CURRENT`、required tests 均 `REQUIRED_CURRENT`、local evidence `LOCAL_EVIDENCE_CLEAR`。正式验收仍为 `UNKNOWN_NOT_INFERRED`。最终恢复原件保存于 `evidence/MVP1-GOAL-REQUIREMENT-PROGRESS-RECOVER-FINAL-20261227.json`。

### 当前门禁与下一步

- 截至本次记录，PR #20 Head `606f300...` 已实现、已测试、独立复评通过且 CI 成功；待主 Agent 回读最新 PR/CI 后按明确授权合并，并验证主线 merge commit 与 CI。实际合并状态以 GitHub PR #20 及最终主线 CI 为准。
- PR 合并不等于正式产品验收。AECC-PRB-1.0 未修改；MVP-G0 继续 `OPEN / NOT YET PASSED`。macOS/Tauri/Sidecar/IPC/Keychain/签名公证/升级回滚、Native SQLite 仍延期；真实 Codex Provider 生命周期和 Worktree containment/fencing 仍是未完成事项。
- PR #18 的具体 adapter/CI 证据在 GitHub PR #18 及其 CI；本分支 MAEF 只新增 PR #20 Goal Task 的新测试记录，没有把 PR #18 Core 测试错挂到 Goal Task。MAEF 历史账本与旧记录未覆盖、删除或改写。
