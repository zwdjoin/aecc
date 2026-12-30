# AECC Desktop MVP — 详细实施计划

> 版本：MVP Plan 1.0  
> 状态：Frozen MVP Baseline  
> 冻结日期：2026-12-26  
> 需求追踪：[PRODUCT-REQUIREMENTS-BASELINE.md](PRODUCT-REQUIREMENTS-BASELINE.md)（AECC-PRB-1.0）  
> 首发形态：macOS Desktop-first  
> 全产品计划：[PRODUCT-DEVELOPMENT-PLAN.md](PRODUCT-DEVELOPMENT-PLAN.md)  
> 产品愿景：[PRODUCT_VISION.md](PRODUCT_VISION.md)  
> 总体架构：[AECC-OVERALL-ARCHITECTURE.md](architecture/AECC-OVERALL-ARCHITECTURE.md)  
> Core 设计：[AECC-CORE-DESIGN-INDEX.md](architecture/AECC-CORE-DESIGN-INDEX.md)  
> 现状：[PRODUCT_GAP_ANALYSIS.md](PRODUCT_GAP_ANALYSIS.md)

> 仓库现有 [MVP.md](MVP.md) 描述历史 Web V0.1，保留为历史验收记录。本文件定义新的桌面端 AECC MVP，不覆盖旧版本事实。

## 1. MVP 产品定义

MVP 必须让用户在 macOS 桌面端完成一个真实项目的最小研发闭环：

1. 注册并打开项目，读取仓库和权威研发资料。
2. 建立 Vision，逐步细化多个 Stage/Goal。
3. 将已明确需求和目标转化为可追溯 Task。
4. 为 Task 创建隔离 Workspace / Git Worktree。
5. 在 Local Runtime 调用真实 Provider 执行研发。
6. 采集执行状态、测试、Review 和 Git 证据。
7. 失败后修复并重新测试；每次尝试创建新 Run，保留旧证据。
8. 形成 PR/CI 交付记录；合并默认由用户确认或遵循明确授权策略。
9. 查看阶段进度、风险、阻塞、待决策事项和项目文档。
10. 桌面应用重启或 Agent Session 结束后恢复状态并继续工作。

核心验收：至少一个真实项目，从愿景/阶段目标出发，经规划、隔离执行、测试、独立 Review、修复、PR/CI，形成用户可审查的交付结果；关键状态和证据可恢复、可追溯。

### 1.1 MVP 不追求

- 一次支持任意数量项目、Provider 和 Runtime。
- 一次性生成完整 WBS；目标允许渐进细化。
- 自研模型推理、Agent CLI 或替代 Codex/Claude 原生能力。
- 分布式微服务、通用消息平台、复杂多租户和云端调度。
- 首期 Remote Runtime、Mobile、Web 多用户控制面和 ChatGPT MCP。
- 默认自动合并、自动部署或自动扩大权限。
- 完整语义知识图谱或强制引入向量数据库。
- 把 MAEF Task、GitHub Issue、AECC Task 合并成重复事实库。

## 2. 范围与优先级

### P0 — MVP 必须交付

| 能力 | 最小范围 | 验收 |
|---|---|---|
| macOS Desktop | 可安装、启动、退出、升级的桌面应用；复用 React UI 和 Node 服务 | 干净 macOS 环境安装、启动、重启、升级/回滚 |
| AECC Core | Domain/Application/Infrastructure/API 边界；单进程 Core | 领域测试通过，UI 不直接写存储 |
| SQLite | 核心项目/目标/任务/运行/授权/事件持久化 | Migration、并发、备份/恢复和崩溃测试 |
| Project | 项目身份、仓库关联、资料权威源策略 | 仓库身份可核验 |
| Vision/Goal | 多层 Goal、Stage Goal、多目标并行、依赖 | 树形归属与 DAG 分开，状态可恢复 |
| Requirement | 外部权威需求引用/版本快照；AECC-owned 需显式开启 | 不形成第二事实源 |
| Task/Run | AECC Task、ExecutionPlan、Run 和证据关系 | Task 长期存在，每次尝试独立 Run |
| Local Runtime | 本机 Runtime 注册、能力、健康、执行和恢复 | 重启/异常后可对账 |
| Workspace | 安全 Git Worktree 创建、绑定、锁定、回收 | 路径逃逸、.git file/common dir、未提交改动保护 |
| Provider | 至少一个 Provider 真实执行；优先复用 Codex | 真实执行/失败/取消/恢复 E2E |
| Quality Loop | 构建、测试、独立 Review、修复、PR/CI | 证据绑定 Run/提交/PR |
| User Control | Decision、Intervention、Approval/Grant 最小流程；暂停/恢复 | 越权被拒绝并留下审计 |
| Progress UI | 项目总览、Goal Tree、依赖/阻塞、Task/Run、待介入 | 进度由证据汇总 |
| Knowledge Assets | 需求/架构/ADR/测试/问题/验收文档关联和检索入口 | Goal/Task/Run 可下钻到原始资料 |
| Recovery | SQLite 备份恢复、Outbox 对账、未知结果处理 | 进程/Provider 中断故障注入通过 |

### P1 — MVP 增强或紧邻后续增量

- Claude Code 真实执行和状态适配；MVP-0 并行探测，满足全部能力和安全门禁则并入首发。
- Bot / Role / Team Template 最小可复用定义和固定 Team Instance。
- 文档版本评审/批准、知识关联和全文搜索增强。
- 时间线、关键路径和更完整的鱼骨根因分析。
- 多仓库 Task、多个并行 Workspace 和多 Provider 并发。
- 自动 PR 创建；自动合并为独立权限门禁。
- Tauri 自动更新和更完整签名/公证流程（取决于发布方式）。
- 资源预算硬限制；未验证前仅显示软预算和真实消耗。

### P2 — 不进入 MVP

Remote Runtime、云端控制平面、Web 多用户、手机端、ChatGPT Desktop/MCP、Always-on 远程调度、跨设备同步、自动部署、生产环境操作、复杂多租户权限和通用 Agent 插件市场。

## 3. 用户主流程

    打开 AECC Desktop
      → 选择/注册项目
      → 读取仓库和权威资料
      → 建立或恢复 Vision
      → 探索/细化多个 Stage Goals
      → 批准目标/需求基线
      → 生成候选 Task 与依赖
      → 用户审查计划和授权
      → 冻结 ExecutionPlan
      → 创建隔离 Workspace
      → 派发 Local Runtime / Provider
      → 实施与构建测试
      → 独立 Review
      → 失败则记录问题并创建修复 Run
      → 回归测试和 Review
      → PR / CI 证据
      → 用户确认合并或执行已授权策略
      → 更新 Goal 进度和知识资产
      → 规划下一轮目标

## 4. 详细实施阶段与验收

### MVP-0：基线、技术验证和需求冻结

目标：确认真正需要修改的部分，避免按架构图重写。

任务：
- 以 PR #16 合并后的 Core 设计为基线。
- 重跑现有 npm ci、npm run check、npm run build 和 Playwright E2E，记录结果。
- 核对历史 PR/Issue/MAEF Task，保留未验收警告。
- 对 .data 数据做只读结构/规模/敏感字段盘点，不导出秘密。
- 绘制 Express 路由、Service、JSON Repository、Provider Adapter、UI 依赖图。
- 做 Tauri 2 + Node sidecar spike：启停、端口/IPC 安全、应用数据目录、macOS bundle。
- 验证 Git Worktree 的 .git 文件/common dir 识别与 containment。
- 验证当前受支持 Codex 版本的执行、取消、断线和恢复；不把旧版本结论套用到新版本。
- Claude 官方 CLI/接口探测，确认可支持的控制能力。
- 冻结 P0 Requirement、风险、迁移策略和 MVP Gate。

交付：现状与测试基线、桌面 spike、Provider 能力矩阵、JSON 映射/迁移方案、MVP 需求基线和依赖图。

Gate MVP-G0：
- 关键数据/权限未知项明确；
- 桌面路线有实测结论；
- Codex 至少有安全执行路径；
- Worktree containment 有测试设计；
- MVP 需求和不做范围冻结。

### MVP-1：AECC Core、SQLite 与兼容迁移

目标：建立本地事务核心并保留现有功能。

任务：
1. 建立 Domain/Application/Infrastructure/API 分层和依赖规则。
2. 建立 SQLite Schema version、Migration Runner、Repository 和事务管理。
3. 实现最小实体：Project、Repository、SourceOfTruthPolicy、Vision、Goal、GoalVersion、GoalDependency、RequirementReference、Task、TaskDependency、TaskEngineeringLink、ExecutionPlan、Run、Decision、Intervention、Grant、GrantUsage、DomainEvent、Outbox、Artifact、Evidence。
4. 实现状态机和命令校验；外部副作用不放在数据库事务内。
5. 实现幂等键、乐观并发、Outbox/Inbox 和 Reconciliation。
6. JSON 迁移：只读扫描 → 备份 → dry-run → 临时 DB 导入 → 对账 → 影子双读 → 明确切换 → 回滚窗口。
7. 保留旧 JSON 原件；未完成对账和恢复演练前不得删除或覆盖。
8. 适配项目注册、Agent Registry、资源统计和委派记录，区分权威事实与缓存。

验收：
- 必需表有外键/唯一约束/索引和迁移版本。
- 事务中断无部分状态；重复命令不重复副作用。
- 并发更新有明确冲突响应。
- 备份恢复后 Project/Goal/Task/Run/Evidence 关系完整。
- JSON 导入数量、身份、来源、版本和关联对账一致；未知字段保留/隔离。
- 旧 UI/API 兼容有测试，切换失败可回滚。

Gate MVP-G1：干净初始化、升级、迁移 dry-run、恢复、并发和回滚通过。

### MVP-2：macOS Desktop 宿主与 Local Core

目标：交付可安装、可维护的桌面产品。

任务：
- 将现有 React/Vite UI 嵌入桌面宿主，尽量不重写。
- 宿主管理 Node sidecar 启停、健康、单实例、退出回收和崩溃策略。
- 本地 IPC 或 loopback 使用一次性凭据/安全握手，不监听 LAN。
- 数据放入 Application Support；秘密进入 Keychain 或受控系统存储。
- 日志脱敏、大小轮转和诊断导出。
- macOS 文件授权、通知、菜单、窗口状态和退出体验。
- 打包、签名、公证、安装、升级和回滚。
- 过渡期保留 Web 开发/运行路径。

验收：
- 干净 macOS 用户环境可安装、启动、关闭、重启。
- sidecar 不向 LAN 暴露，未授权请求被拒绝。
- 关闭/崩溃时数据库事务安全，重启能恢复。
- 升级失败可回退且用户数据不丢。
- 不依赖当前 shell、CWD 或开发工具目录启动。

Gate MVP-G2：可重复安装、重启恢复和安全测试通过。

### MVP-3：Local Runtime 与 Workspace/Worktree

目标：安全创建、管理和回收 Agent 工程工作区。

任务：
- Local Runtime Registry、Health、Capabilities、Start/Stop、Heartbeat。
- Workspace 生命周期：Requested、Provisioning、Ready、InUse、Releasing、Released、Failed、Unknown/Reconciliation。
- 使用 Git Worktree；识别主仓库/common dir、worktree .git 文件、分支唯一性和仓库身份。
- 每个工作区独立路径、分支、Lease、Task/Run 关联。
- 路径规范化、符号链接、父目录权限、磁盘配额和路径逃逸防护。
- 回收前检测未提交/未推送改动、untracked 文件和运行进程；默认保留或请求用户决策。
- 并发时锁定工作区；Lease 使用 fencing token 防止旧 Worker 继续写。
- Environment Profile、工具链和启动命令白名单。
- 将 AECC Workspace 生命周期状态与 Git Worktree 实际状态分开记录；任一状态未知时进入保留/隔离状态，不推断可回收。
- 关联 Project、Repository、Task、Run、Agent、PR 和恢复职责；支持只读盘点及导入已有 Worktree。未知来源保留原始路径并产生审计事件，不自动删除。
- 回收资格还需确认无活动 Task、恢复职责或未合并 PR 依赖，Repository Identity 有效；在持有有效 Lease/fencing 的保护下执行回收前最终复查，任一条件变化即取消回收。
- 监控根盘和 Workspace 的空间；对共享 Git common directory 去重统计，并在启动非必要新 Run/Task 前执行容量门禁。资源不足只阻止新启动并告警，不自动删除代码或用户文件。

验收：
- 创建、复用、锁冲突、释放、异常中断和恢复通过。
- .git file/common dir 正确识别；symlink/path traversal 被拒绝。
- 未提交改动不被删除。
- Lease 过期后旧执行者不能继续写。
- Agent 不能任意指定宿主路径或任意 shell 参数。
- 未知 Worktree、未知 Git/进程/Lease 状态、活动 Task、恢复职责及未合并 PR 依赖均不能进入自动回收；回收前状态变化会使操作失败关闭。
- 共享 Git common directory 不重复计入资源用量；容量不足会阻止非必要新启动，但不会触发代码删除。

Gate MVP-G3：Workspace 安全、隔离和成果保护通过。

### MVP-4：Provider Adapter 与 AI Workforce 最小版

目标：在 Local Runtime 内真实运行 Provider 并记录准确状态。

Codex P0：
- 以 MVP-0 实测版本建立 Capability Snapshot。
- Adapter 提供 Probe、Start/Attach、Event Stream、Cancel、Result、Reconcile。
- Session 与 Run 显式关联；事件去重、序号、来源时间和版本记录。
- 原生事件缺失时保持 Unknown，不推测状态或 Token。
- Grant 下发权限，Agent 不得扩权。
- 取消请求与 Provider 确认终止分开记录。

Claude：
- 通过官方支持 CLI/接口建立独立 Adapter。
- 验证启动、事件、权限、取消和会话恢复。
- 能力不齐时明确 Unsupported/Unknown；真实 E2E 通过后才标记 Supported。

Workforce 最小版：
- 一个固定 Role/Agent Profile；
- 一个可复用 Bot；
- 一个固定 Team Template（Planner/Implementer/Reviewer 职责），按任务可缩减 Agent 数量；
- Team Instance/Worker 与 Provider Agent 显式关联；
- Reviewer 使用独立执行上下文。

验收：
- Codex 真实执行隔离任务，记录启动、完成/失败、取消和恢复。
- Claude 若纳入 MVP，执行同等场景并单独报告能力差异。
- Provider 不可用/版本不兼容时拒绝启动。
- Session 结束后 Run、Task 和证据仍在 SQLite。

Gate MVP-G4：至少 Codex 真实闭环通过；Claude 若未通过则列为紧邻首发后的首个交付，不阻塞首个可运行切片。

### MVP-5：愿景、阶段目标、需求和计划工作台

目标：将愿景渐进细化为多个可并行阶段目标，并呈现可信进度。

任务：
- Project Vision：目标、背景、成功指标、边界和版本。
- Goal Tree：Strategic/Stage/Capability/Milestone/Operational，层级单父节点。
- Goal maturity 与 execution status 分离。
- Dependency DAG：depends-on、blocks、related；循环检测和阻塞传播。
- Requirement Reference：外部 ID、权威源、版本/提交、观察时间和验收标准快照。
- 新需求 Intake、分类、Goal 关联、影响分析和 Change Proposal。
- Decision：方案、理由、影响、决策主体和时间。
- Task 规划：Goal/Requirement → Backlog Reference → AECC Task，不复制外部 Backlog 权威正文。
- Stage 进入/退出条件；阶段目标可并行探索/执行。
- 计划版本和历史快照；更新不覆盖旧基线。

进度 UI：
- 主视图：可展开 Goal Tree。
- 辅助视图：依赖 DAG、时间线。
- 鱼骨图：仅用于延期/失败根因分析。
- 成熟度、实施进度、验证/验收进度分别展示。
- 进度由子目标、Task、验收条件和 Evidence 计算；无证据显示 Unknown/Partial。
- 展示阻塞、风险、资源、待决策和最近变化。

验收：
- 一个 Project 可创建多个独立成熟/执行的 Stage Goal。
- 新需求能提出影响范围和计划变更，用户决策前不静默改写基线。
- Goal Tree 与 DAG 分离，循环检测有效。
- 进度可下钻 Task/Run/Evidence；无证据不显示虚假完成率。
- 重启后目标版本和决策历史不丢。

Gate MVP-G5：多目标、动态需求和证据进度 E2E 通过。

### MVP-6：研发闭环、Review、修复和交付

目标：形成从计划到可审查交付的单 Task 闭环，并能重复运行。

任务：
1. Planner 生成 Task Proposal、依赖和验收标准；批准后进入执行队列。
2. ExecutionPlan 冻结 Provider、Runtime、Workspace、Agent Profile、Grant、Context、预算和验收条件。
3. Scheduler 只派发依赖满足且授权有效的 Task。
4. Implementer 在隔离 Worktree 开发；输出绑定 Run 和 Git SHA。
5. Build/Test 执行白名单命令；保存退出码、报告和环境信息。
6. Reviewer 在独立上下文检查 diff、需求覆盖、测试和安全。
7. Finding 形成修复建议/Task；修复创建新 Run，保留原失败证据。
8. 回归和 Reviewer 复查；重复失败达到阈值后暂停并介入。
9. 创建 PR 并读取 CI；记录 PR Head SHA、CI Run、测试和 Review 证据。
10. 合并默认用户确认；只有显式 Grant、CI/Review/分支保护均满足时才可自动合并。
11. 合并后回读主线 SHA，核验内容集成；正式验收独立记录。
12. 更新 Goal 进度、文档和 Knowledge，形成下一轮计划建议。

验收：
- 真实小功能 Task 完成设计、实现、测试、独立 Review、修复路径、PR 和 CI。
- Run 失败不覆盖历史；重试不重复外部副作用。
- CI 失败或 Review finding 阻止交付。
- PR 合并不自动标记 Goal Achieved。
- 默认关闭自动合并，未授权合并测试必须拒绝。

Gate MVP-G6：研发闭环和交付证据通过。

### MVP-7：知识资产与用户介入中心

目标：用户理解研发过程，AI 可检索历史资料，不产生第二事实源。

任务：
- Artifact/Evidence：原始文件/链接/提交/报告/日志摘要和 hash。
- Project Document：类型、版本、状态、来源、权威源和替代关系。
- 模板：Requirement、Architecture、ADR、Workflow、Test Report、Review、RCA、Acceptance Report。
- Knowledge Article：结构化问题/经验索引，必须链接原始证据。
- 按项目、目标、模块、标签、版本、时间和文本检索；先采用本地全文检索。
- Intervention Center：待决策、待授权、需关注、通知，展示背景、证据、选项和影响。
- 受影响目标可暂停，无关安全目标可继续。
- Agent 文档标 Draft/Reviewed/Approved/Obsolete，生成不等于批准。

验收：
- Task 可关联设计、实现、测试、Review 和验收资料。
- 疑难问题可按症状/组件/环境检索并回到原始证据。
- 新版本替代旧版本但保留历史。
- Decision/Approval 处理有审计。
- 文档正文、来源、版本和 Evidence 可核验。

Gate MVP-G7：知识追溯和人工介入闭环通过。

### MVP-8：发布与稳定性验收

目标：将内部可运行产品变成可重复安装和使用的 macOS MVP。

任务：
- 完整功能回归、真实项目 E2E 和异常注入。
- 安全测试：本机 API、IPC、凭据、路径、Worktree、Provider 权限和日志脱敏。
- 数据迁移、备份恢复、升级/回滚演练。
- 测量启动、项目加载、Goal Tree、查询、事件写入和运行监控性能，再制定阈值。
- 安装包、签名/公证、版本、升级说明和诊断。
- 用户手册、权限说明、已知限制和恢复指南。
- 独立评审，阻断问题修复后重新验证。
- 使用真实项目验收，不以 fixture 替代。

Gate MVP-G8：
- 干净 macOS 环境可安装、启动、升级和回滚。
- 所有 P0 验收通过，阻断安全问题为零。
- 真实项目完整闭环至少成功一次，异常恢复通过。
- 数据迁移无损且恢复演练成功。
- Provider 版本、限制和权限边界明确。
- 用户完成最终产品验收。

## 5. MVP 依赖关系

    MVP-0 Baseline & Spikes
      ├── MVP-1 Core & SQLite
      ├── MVP-2 Desktop Host
      └── Provider/Worktree capability probes
    MVP-1 + MVP-2 → MVP-3 Runtime & Workspace
    MVP-0 + MVP-3 → MVP-4 Provider Adapter
    MVP-1 → MVP-5 Vision & Goals
    MVP-1 + MVP-3 + MVP-4 + MVP-5 → MVP-6 Engineering Loop
    MVP-1 + MVP-5 + MVP-6 → MVP-7 Knowledge & Intervention
    MVP-2 + MVP-6 + MVP-7 → MVP-8 Release

MVP-0 的 Tauri spike、Provider 探测、数据盘点和 Worktree 安全验证可并行。Schema/迁移工具可在设计冻结后并行实现，但共享契约由单一负责人集成。MVP-6 不得早于 Core、Workspace、Provider、Goal/Task 契约可用。

## 6. MVP 最小领域对象

只实现真实闭环需要的对象：
- Project / Repository / SourceOfTruthPolicy
- Vision / Goal / GoalVersion / GoalDependency
- RequirementReference / RequirementSnapshot
- Task / TaskDependency / TaskEngineeringLink
- ExecutionPlan / Run / SessionRunLink
- Runtime / Workspace / WorkspaceLease
- Provider / CapabilitySnapshot / AgentProfile / Agent / Session
- Decision / Intervention / ApprovalGrant / GrantUsage
- Artifact / Evidence / DomainEvent / OutboxRecord / ReconciliationRecord

Bot/Role/Team 首期用轻量 Profile/Template 表达，预留 Worker/Assignment 扩展；不建设 Agent 市场或复杂动态团队编译器。

## 7. Provider 策略

- Codex 是 P0 主 Provider；以 MVP-0 实测版本为准，复用现有实现并补齐 Contract。
- Claude 在 MVP-0 并行探测；只有启动、事件、权限、取消和恢复 E2E 全通过才标记 Supported。
- Provider 能力逐项标 Supported/Unsupported/Unknown 并绑定证据版本。
- 不同 Provider 的差异必须保留，不为统一接口而虚构能力等价。

## 8. 自主权限默认策略

| 操作 | 默认策略 |
|---|---|
| 读取已绑定项目和授权仓库 | 允许只读 |
| 目标/需求分析和计划草稿 | 自主生成，保存 Draft/Proposal |
| 修改批准的 Goal/Requirement 基线 | 用户确认或明确策略 |
| 创建隔离 Workspace/Worktree | 已批准路径和仓库范围内允许 |
| Workspace 内编辑代码 | 有效 Grant 范围内允许 |
| 白名单构建/测试 | 已批准命令/网络策略内允许 |
| 安装软件、任意 Shell、访问其他目录 | 默认拒绝或单独授权 |
| 网络访问/外部写入 | 按 Provider/Runtime/工具策略授权 |
| 创建 PR | 显式策略授权；默认展示变更摘要 |
| 合并 PR | 默认用户确认；自动合并需独立 Grant 和质量门禁 |
| 删除 Workspace/丢弃改动 | 必须用户确认 |
| 强推、重写历史、生产部署、破坏性迁移 | MVP 默认禁止 |
| 扩大 Agent/Runtime 权限 | 必须重新审批，子权限不得超过父 Grant |

Grant 需定义 Subject、Action、Resource Scope、Purpose、Validity、Limits、Revocation 和 Audit。单次 GrantUsage 不使可重复授权整体失效。

## 9. 非功能验收

### 安全
- Token/凭据不进入前端、日志、Git、Artifact 或模型上下文。
- 本机服务默认 loopback/受控 IPC；拒绝未授权 Origin/Host。
- Workspace 路径规范化、symlink containment、Worktree common-dir 校验。
- Provider 权限和 Runtime 网络策略最小化。
- Agent/Worker/Team 权限不能扩大父 Grant。

### 数据可靠性
- SQLite migration 有版本、事务、校验和回滚策略。
- 旧 JSON 先备份保留；迁移后数量/身份/关系对账。
- Outbox 与状态同事务提交；外部副作用可幂等/对账。
- Unknown 外部结果不得盲目重试。
- 定期备份并验证恢复。

### 可观测性
- 区分 Goal/Task/Run/Session/Runtime/Workspace 状态。
- 状态记录 source、observed_at、version 和 freshness。
- Provider 不提供的 Token、费用、活动状态保持 Unknown。
- 用户可查看失败原因、待介入、证据链接和最近对账时间。

### 质量
- 单元、集成、Contract、UI/E2E、安全负面、故障注入分层。
- 真实 Provider E2E 与模拟器测试分开报告。
- 关键安全/迁移变更由不同执行上下文独立复核。
- PR/CI/合并/验收是不同状态。

## 10. MVP 发布交付清单

- 可安装 macOS Desktop；
- AECC Core 和 SQLite Migration；
- JSON 迁移工具、dry-run、备份和恢复说明；
- Local Runtime 与安全 Workspace/Worktree 管理；
- 至少一个真实 Provider 的可重复执行闭环；
- Vision/Goal/Stage/Requirement/Task 工作台；
- 研发闭环和 PR/CI 证据；
- 用户介入与分级授权；
- Artifact/Evidence/Knowledge 最小中心；
- 自动化回归、真实项目验收报告；
- 用户手册、权限/安全说明、已知限制和恢复手册。

## 11. 计划变更与阶段报告

- MVP Requirement 基线按版本保存；新增需求先记录 Change Proposal 和影响分析。
- 重大架构变更、权限扩大、破坏性迁移和不可逆操作必须提交用户决策。
- 普通实现细节、测试修复、文档和小范围兼容问题由研发 Agent 自主处理。
- 阶段报告给出真实交付、测试证据、未完成项、风险和下一步，不使用无依据完成百分比。
- 每个阶段保留恢复入口和最后验证提交，不依赖单一 Agent Session。
- 本计划完成不等于产品代码实施授权；进入实施需另行确认实施范围、环境和授权策略。

## 12. 当前计划状态

- 本文件冻结为 MVP Plan 1.0；需求 ID、范围和变更规则以 AECC-PRB-1.0 为准。
- 首发形态为 macOS Desktop + Local Runtime。
- Codex 是首个 Provider 最低门槛；Claude 在 MVP-0 并行验证，争取纳入首发。
- Remote Runtime、Web 多用户、Mobile 和 ChatGPT MCP 不进入 MVP。
- 尚未拆分 GitHub Issues/MAEF Tasks；下一阶段先执行 MVP-0，依据验证结果再拆分后续任务，避免过早创建大量任务。
