# AECC 首个可用版本研发计划

- 日期：2026-12-30
- 基于：`main@350306f615dc11cb79da9f6bbfb1724e268af60d`
- 目标：交付一个用户可以真实使用、可以持续完成受控研发任务的第一个版本。
- 定位：Local-first、单用户、CLI-first 真实 Codex 闭环优先；不是仅供演示的管理界面，也不是完整的多租户云平台。

## 决策依据

本计划遵循 [项目决策登记](decisions/README.md) 和 [ADR-0002：首个可用版本采用单用户、本地优先模式](decisions/ADR-0002-first-usable-version-single-user-local-first.md)。AECC-PRB-1.0 保持 Frozen，未修改其正文；本计划是首发范围和实施顺序，不是实施授权。若发现与冻结基线的实质冲突，必须走 Change Proposal。

## 里程碑与冻结基线

- **首个可验证版本（CLI-first）**：先复用现有 Core，通过 CLI 验证本地单用户的项目、Goal、Task、真实 Codex、Worktree、Run、证据和验收闭环。P0–P3 与该闭环实际需要的 P4/P5 最小能力是当前工作；不建设 UI/Tauri/桌面宿主，已有 UI 仅保留兼容。统一项目上下文管理（[AECC #85](https://github.com/zwdjoin/aecc/issues/85)）后续按需推进，不是当前前置。
- **完整桌面首发（后续 P6）**：复用已验证 Core，完成冻结基线要求的 macOS Desktop、Progress Workbench、安装升级/恢复及其余适用 MVP 功能门禁。CLI 验证通过不代表桌面发布或冻结 MVP 验收通过。PRD-015、MVP-FR-001、MVP-G2 等继续有效，不因实施顺序澄清而豁免。

## 1. 产品目标

用户能够在 AECC 中：

1. 建立或导入项目，绑定 Git 仓库。
2. 创建 Vision、Goal 和 Goal Tree。
3. 将目标拆解为 AECC Task，关联需求、约束和依赖。
4. 查看任务是否具备执行条件，明确工作范围和完成定义。
5. 生成并审查 ExecutionPlan，选择受支持的 Runtime、Provider 和 Workspace。
6. 明确授权后，在隔离 Git Worktree 中启动真实 Codex。
7. 观察真实执行状态、事件、日志摘要和可用 Token 用量。
8. 暂停/取消任务，处理异常、断线和未知结果；在安全条件下恢复。
9. 收集测试、Review、Git Diff、Commit、PR、CI 等工程证据；启用 MAEF 时可额外关联其工程证据。
10. 基于验收标准进行 Acceptance，更新 Goal 的实施和验证进度。
11. 重启 AECC 后恢复项目、Task、Run、授权和证据状态，不重复派发已运行的任务。

首发只要求至少一个真实 Codex Provider 端到端通过。Claude、Remote Runtime、多用户协作和全自动多 Agent 调度不作为首发阻塞。

## 2. 首发范围

### P0 — 单用户本地默认运行路径与必要安全边界

当前 CLI-first 里程碑按单用户、本地优先交付；目标是 CLI 自动初始化 Core 后安全管理本地项目，不建设账号产品或新 UI。

- 将 SQLite、Migration、Repository、Application Services 和必要 API 接入默认启动路径。
- 首次启动自动初始化正式数据目录、数据库、基础配置和必要默认数据；不要求注册、登录、创建 Owner 账号或完成 Owner Bootstrap 向导。
- 复用当前操作系统登录会话及可信 CLI 进程边界；后续桌面宿主也须验证信任边界。本地 API 不得信任客户端自行声明的用户、Principal 或权限。
- 为 CLI、Node Core 和 Local Runtime 选择满足实际威胁模型的最小可信本地调用机制；桌面阶段另行验证宿主通信，不预设必须建设独立 IPC 框架。
- 保留已有 Principal、Membership、Grant 和 Authorization 领域实现作为可复用内部能力；只接通首发真实操作所需的最小项目/操作授权，不要求建设注册、登录、邀请、多用户成员管理或完整 Owner 生命周期产品流程。
- 复用 Codex/GitHub 已有凭证机制。只有 AECC 自身确需长期保存敏感凭证时，才选择系统秘密存储；Keychain 不是独立的首发前置批次。
- 按 MVP-FR-022 验证实际受保护操作的主体、动作、资源、用途、期限、限制、撤销、审计和父子权限约束，复用现有 Grant 实现，不缩减冻结基线要求。
- 高风险、破坏性或不可逆操作保留明确的用户确认；这不要求注册或登录。
- 完成正式数据目录、初始化、升级、备份、恢复和诊断；保留旧 API 与旧 JSON 兼容，避免破坏既有资源统计和委派功能。

验收：干净环境 CLI 首次启动自动初始化并可进行受授权操作；无注册/登录/Owner 向导；伪造身份和未授权项目操作被拒绝；MVP-FR-022 权限生命周期与审计测试、本地数据重启、备份恢复和旧功能回归通过。

### P1 — Local Runtime、Provider Contract 和 Codex

- 定义 Provider 能力契约和 Capability Snapshot。
- 实现 Local Runtime Registry、健康、版本、能力、启动/停止和心跳。
- 接通 Codex：Probe、Start/Attach、事件流、Cancel、Result、Reconcile。
- Session 与 AECC Run / RunAttempt 显式关联。
- 事件去重、顺序、来源时间、Provider 版本和关联 ID 持久化。
- 真实 Token 用量按来源和范围记录；缺失时显示 Unknown。
- 不兼容版本拒绝启动或降级为明确 Unsupported。
- 旧受控委派与新 Run 之间只建立清晰迁移/兼容策略，不保留两套互相竞争的执行入口。

验收：真实 Codex E2E 覆盖启动、执行、事件、成功、失败、取消、断线、重连、进程重启和结果对账。

### P2 — Workspace / Git Worktree 物理安全

- 自动创建和复用 Git Worktree。
- 校验仓库身份、主仓库/common dir、分支唯一性和 .git 文件。
- 路径规范化、符号链接、父目录权限和路径逃逸保护。
- Workspace Lease / fencing 与真实 Worker / Process 身份关联。
- 旧执行者失效后禁止继续写入；不能只依赖数据库 Lease。
- 回收前检查进程、未提交、未推送和 untracked 文件。
- 默认保留未提交成果；破坏性回收必须经过用户授权。
- 实现异常中断后的 Workspace Reconciliation。

验收：并发冲突、过期 Lease、进程残留、路径逃逸、符号链接、未提交成果保护和崩溃恢复均有自动化测试与真实环境证据。

### P3 — CLI-first 真实研发闭环

- 通过 CLI 接通现有受控 Task / Plan / Run 操作，先不扩建 TaskRunBoard 或其他 UI；桌面阶段复用已验证的 Core。
- 依赖检查、执行前检查和计划冻结。
- 执行过程展示、取消、等待用户决策和恢复。
- 真实测试、独立 Review、修复、回归、PR、CI 结果关联。
- AECC 独立完成 Task 生命周期、执行管理、证据登记和 Acceptance；MAEF 是可选的单 Task 工程增强及证据来源，不得成为 AECC 核心流程的前置依赖。
- AECC 的 ADR 与项目决策通过仓库自身 `AGENTS.md`、`docs/decisions/README.md` 和 ADR 文件加载；不通过 MAEF 加载，也不把权威决策副本存入 MAEF。
- Evidence 与 Acceptance 关联到 Task、Run、Goal Version 和验收条件。
- 进度拆分为目标成熟度、实施进度、验证进度和正式验收状态。
- 明确显示 Blocked、Failed、Unknown、Awaiting Decision，不将未知状态当成功。

验收：用户无需手动拼接多套工具，即可完成一个真实项目 Task 从计划到验收的闭环。

### P4 — 规划与用户决策最小能力

- 增加 Change Proposal / Decision 的最小领域闭环。
- 新需求进入后能关联来源、影响 Goal / Requirement / Task 和现有计划。
- AI 生成候选拆解和依赖建议，但不自动改变已批准基线。
- 用户批准后创建或更新 Task Version / Goal Version。
- 关键决策、授权、拒绝和理由可追溯。
- 可安全并行的 Task 可分别推进；有依赖的 Task 必须遵守现有依赖门禁。

验收：需求变化可以提出、分析、审批、实施和回溯，不静默改写已批准计划。

### P5 — 后续 AI Workforce 扩展（不作为首发门禁）

- 首发默认采用单 Agent 完成一个 Task；复杂任务只有在实际收益明确时才增加协作者。
- 首发需要独立 Review 时，可使用独立执行上下文或单独评审流程，不要求先建设通用 Bot/Team 产品。
- Role / Bot Profile / Team Template / Team Instance 属于后续可选能力，先复用宿主原生 Agent 能力。
- 并发 Agent 默认不超过 4，遵循用户资源约束。
- 预算、运行时长、取消和重试沿用现有授权与运行边界；不为 Team 模板提前建设第二套调度器。

首发验收不要求 Team Template、常驻 Agent 团队或复杂多 Agent 自动编排。

### P6 — 后续完整桌面首发与可运维性

- 完成 macOS 桌面宿主和 Node Sidecar 生命周期。
- 首次启动自动初始化并直接进入主界面，不增加注册、登录或 Owner 创建向导。
- 明确应用数据目录、单实例、启动/关闭、崩溃回收、健康检查和诊断导出。
- 保证本地通信和 API 具备与单用户桌面应用相匹配的可信边界；复用宿主原生能力，不要求独立 IPC 框架。
- 复用 Codex/GitHub 现有凭证存储；仅当 AECC 自己持久化敏感凭证时，才引入 Keychain/系统秘密存储。凭证不得进入前端、日志或 Git。
- 完成安装、升级、迁移、回滚和用户数据保护。
- Web 开发路径可保留，但桌面运行不依赖当前 shell、CWD 或开发工具目录。
- 提供简明的首次使用、示例项目和故障恢复说明。

验收：干净 macOS 环境可安装、首次启动直达主界面、执行真实 Codex Task、关闭重启并恢复数据；安全和秘密存储机制以实际使用的凭证与威胁模型验证。

## 3. 当前 CLI-first 与完整首发非目标

- 当前 CLI-first 不开发新 UI、Tauri Workbench 或桌面宿主，不以 macOS 安装包作为 CLI 验收前置；完整桌面首发仍需完成 P6。

- 不新增重复 Work Item 聚合。
- 不重建 Task / Run / Evidence / Acceptance。
- 不要求 Claude 与 Codex 同时达到首发支持。
- 不要求 Remote Runtime、云端多租户、移动端或公网 Web。
- 不要求全自动多 Agent 团队常驻运行。
- 不建设注册、独立登录、多用户邀请/成员管理或 Owner 创建向导。
- 不将 Keychain 或独立 IPC 框架设为首发无条件前置；按实际凭证与威胁模型选择最小机制。
- 不把自动合并 PR 作为默认行为；合并权限由用户单独授权。
- 不在缺少真实执行证据时推断完成状态。
- 不以新增数据库表或页面数量作为版本完成标准。

## 4. CLI-first 端到端验收场景

在一个隔离测试仓库中，通过 CLI 且在未安装、未配置 MAEF 的环境中完成以下真实流程：

1. 用户创建项目并绑定 Git 仓库。
2. 创建一个 Vision、一个 Goal 和一个有验收标准的 Task。
3. AECC 生成 ExecutionPlan，展示工作范围、依赖、Provider、Runtime、Workspace、授权和预算。
4. 用户审查并授权。
5. AECC 创建独立 Git Worktree 并启动真实 Codex。
6. AECC 持续记录 Run / Attempt / Provider 事件和真实资源用量。
7. Codex 修改代码并运行测试。
8. AECC 收集 Diff、Commit、测试、Review 和 PR / CI 证据。
9. 用户检查结果并执行 Acceptance。
10. 模拟中断或重启 AECC，确认能够恢复原 Run 状态，不重复启动、不丢失成果。
11. 验证无授权、授权撤销、依赖未满足、Workspace 冲突和未知结果时均安全拒绝或进入人工介入。

所有测试仓库、任务和执行范围必须隔离；不得在用户真实产品仓库进行未经授权的破坏性实验。

## 5. 版本完成定义

### CLI-first 首个可验证版本门禁

必须满足以下条件才能确认 CLI-first 里程碑通过（不代表完整产品发布）：

- CLI 默认启动路径真正使用生产 Core，首次启动自动初始化并可进行受授权操作。
- 单用户默认启动与本地调用信任边界通过安全测试；MVP-FR-022 的适用操作授权、期限、限制、撤销、审计和父子权限约束通过验证，不要求完整多用户账号生命周期。
- 至少一个真实 Codex Provider 完成端到端执行。
- Workspace 物理隔离和未提交成果保护通过。
- Run 事件、取消、异常、恢复和对账通过。
- Evidence / Acceptance 与真实结果关联。
- Goal 进度可追溯到 Task、验收条件和证据。
- 无 MAEF 安装或配置时，AECC 核心构建、测试及真实 CLI Golden Path 均通过；可选 MAEF 集成独立验证，故障不阻断核心路径，不能因集成未启用而判核心失败。
- 现有功能回归通过，关键数据迁移可回滚。
- 用户能够按入门说明独立完成一次真实研发任务。

### 完整桌面首发发布门禁（后续）

CLI-first 门禁通过后，仍需完成 P6、macOS 安装/升级/重启/数据恢复、桌面 UI 与可信本地通信验收，并满足冻结基线全部适用 MVP 功能和验收 Gate（含 MVP-G2）；桌面核心路径同样不得依赖 MAEF。只有独立提供真实证据才可判定完整产品首发通过。

## 6. 实施原则

- 按依赖增量实施，先 P0，再 P1/P2，再 P3；P4/P5 仅按 CLI 闭环实际需要先做最小范围，其余后续推进；P6 在 CLI 验证后实施并单独验收。
- 每个阶段先检查现有实现和测试，尽量复用。
- 一个阶段只建立必要的任务，不预先生成整个路线的海量 Task。
- 每个 Task 明确范围、Definition of Done、Acceptance Criteria、依赖和验证证据。
- 默认不超过 4 个 Agent；优先单 Agent，只有模块边界清晰时才并行。
- 避免紧密轮询、重复读取和重复测试。
- AECC 独立管理项目、跨 Task 规划、Task/Run 生命周期、决策、授权、证据与验收；MAEF 可选增强单 Task 的工程执行，不拥有 AECC 的项目状态或决策。
- MAEF 未安装或不可用不得阻断 AECC 核心构建、测试、规划、执行和首发 Golden Path；可选集成故障必须与核心功能故障隔离。
- 未经授权不修改冻结需求基线，不做破坏性迁移，不自动合并 PR。

## 7. 本阶段建议入口

先执行单用户本地默认运行路径的实施前核查：
1. 对照 main 当前代码、迁移和测试，确认哪些 P0 能力已经存在。
2. 列出真正缺失的最小改动。
3. 形成 P0 任务依赖图、验收标准和风险清单。
4. 只在用户明确授权后开始产品代码实施。

参考：
- [当前状态评估](reports/AECC-CURRENT-STATE-ASSESSMENT-2026-12-29.md)
- [首发 Backlog](AECC-FIRST-USABLE-VERSION-BACKLOG.md)
- [项目决策登记](decisions/README.md)
- [ADR-0003：AECC 独立决策加载与 MAEF 可选集成](decisions/ADR-0003-aecc-independent-decision-loading-and-optional-maef.md)


## 当前实施检查点（2026-12-30，CLI 本地 Core 切片）

- 依据用户“首个可用版本目标驱动连续研发”授权，从已合并 PR #86 的 main `3e7ebfb3` 继续；本轮可实施、提交、推送、独立评审并在最终 Head CI 和仓库门禁通过后合并 AECC 研发 PR。MAEF 为可选，不修改其仓库。
- 当前切片接通 socket-free 的 CLI → Core SQLite、本地 POSIX 进程主体、首个真实 Project 原子初始化、Project 管理和已有查询服务；复用 Membership/Grant，不签发 CLI bearer credential、不开放 HTTP Bootstrap，不增加数据库迁移。
- 首次 Core 打开可为空；第一次真实 `project create` 才建立安装与项目授权记录。不伪造默认仓库，不静默认领旧项目，不自动重建撤销授权。目录/数据库安全、并发第一次创建、重启及授权撤销由真实 subprocess 集成测试覆盖。最终测试/CI/Review 以本切片 PR 记录为准。
- 当前本地主体只用于用户直接启动的 CLI，不是 Agent 委派身份。本切片不启动 Provider；后续必须阻止同 uid 的 Agent 访问 AECC 私有数据或绕过委派上限调用本地 CLI，不能把 OS-user 组合直接当作执行安全完成。
- 下一项：将 Vision/Goal/Requirement/Task/ExecutionPlan 的已有 Application Services 接入 CLI 写入命令，然后复用 PR #84 的 Provider preflight，接通受授权的 Run 调度。
- 当前物理 Provider 探针在正控制之前受环境限制：Codex sandbox 报 app-server socket directory 必须为当前用户所有且 0700；没有修改宿主、登录或模型配置。该结果不是 containment 验证通过，也不阻断独立 Core 工作；完整 Golden Path 仍未验收。
- 恢复时核对当前分支/PR 的实际 Head、上述 ADR、CI 和测试；真实 Provider、Workspace physical fencing、中断恢复及正式 Acceptance 仍需独立真实证据。完整桌面首发及 MVP-G0 状态不因本切片变化。


### CLI 规划服务增量（基于 PR #87 main@92245f11）

已接通现有 Vision/Goal/Requirement/Task Application Services 的创建和查询、Task 修订和状态转换、ExecutionPlan 创建/查询；所有本地规划操作在单个 SQLite 事务内固定授权快照，写入保留 OS 主体审计。JSON 文件输入有界且不接受身份或项目覆盖。没有新增领域模型、迁移、UI 或 MAEF 依赖。Plan 是固定版本的提案快照，不能推导为执行授权或 Provider 执行通过。

验证以对应 PR 的最终 Head 测试/Review/CI 为准；新增真实 subprocess 测试在 PATH 中不可发现 MAEF，覆盖跨进程持久化、跨项目拒绝、撤销、CAS、计划幂等与不可变快照和文件输入安全。下一步为执行授权、Workspace 和真实 Provider 接线；现有物理执行环境限制仍需独立处理。首个 CLI Golden Path 与正式产品验收保持未通过。


### 已有 Codex Preflight 集成检查点

PR #84 原分支通过 merge main 集成 PR #86–#88 的 CLI/Core 与确定性身份测试修复，保留原实现提交和全部历史证据。版本预检作为独立本地诊断保留，不打开 Core、不要求 MAEF、不使用认证。探针结果只能证明版本检测；真实 Provider 执行、物理隔离和 Golden Path 继续未验证，当前 sandbox app-server socket 目录环境限制继续记录为阻塞。


### CLI Evidence / Acceptance 接线检查点

复用已实现的 EvidenceRegistryService 和 AcceptanceEngineService，接通证据创建/版本/明确人工验证，以及固定 GoalVersion 的 criteria snapshot、逐项评估、显式决定与历史查询。所有证据引用固定 evidenceId + versionNo；验证和决定要求 --confirm，not_applicable 需要明确确认及决定权限。人工声明与真实 Provider 验证分开，不产生虚构 Run/测试证据，不自动改变 Goal/Task 状态。无新领域、迁移或 MAEF 依赖。

真实 subprocess 验证采用明确标记的 manual fixture，不构成真实研发 Golden Path；最终测试/Review/CI 见该增量 PR。下一步仍为可信执行授权、物理 Workspace 与 Provider 接线，环境 sandbox 限制和首版未验收状态继续保留。


### CLI Run 记录增量（基于 PR #89）

接通既有不可变 Plan → created Run、显式确认的派发前取消及 Run/Attempt/事件只读查询，复用项目权限、事务快照、CAS、幂等和审计。无 Provider 启动、Attempt 伪造、prepare、observe、resume 或成功状态写入口。实际 subprocess 验证属于记录生命周期，unknown 边界使用明确的数据库测试夹具，不冒充真实外部执行。主机保持不变，真实 Provider/物理隔离及完整 Golden Path 继续未验证；下一项仍需可信物理派发条件。最终检查和独立评审/CI 见本增量 PR。


### CLI Task Dependency 接线（独立于待集成 Workspace 切片）

复用既有 TaskService 的依赖查询、添加和显式确认删除；保留同项目、防环、CAS、幂等及前置条件状态门禁。真实无 MAEF subprocess 验证包含未满足时拒绝推进、前置批准后推进、循环/跨项目/过期写入拒绝、删除重试与权限撤销。没有新增模型、迁移或 Provider 执行，不自动推进 Goal/Acceptance。

本增量从已合并 Run 切片 main 开始，不依赖待集成的 Workspace 检查 PR；外部 CI 排队期间保持最多两个待集成 PR，不绕过门禁。真实 Provider、宿主 socket 限制及未验收状态不变。


### CLI Workspace 只读接线（基于 PR #90）

复用 inspectGitWorktree 与 WorkspaceLifecycleRepository，接通可信配置根内的实际 Git 身份检查，以及现有 Workspace 记录/租约查询；列表仅为现有表有界读取，无新模型或迁移。workspace:read 在文件访问前检查，expectedCommonDirectory 不构成外部 common directory 授权，异步检查后以单一数据库快照重查权限及仓库身份。Git optional locks 禁用，真实临时测试仓库的 dirty/untracked 与 index 保持不变。

本切片无 Workspace 写权限新增、绑定、创建、Lease 获取或清理；stored Lease/dirty 观察不等于物理 fencing/进程退出/可回收。真实 Provider 及宿主 socket 限制保持 NOT_RUN/未解决，按用户决定不修改主机，继续独立 Core 能力。测试、最终 Review 和 CI 以对应 PR 为准。
