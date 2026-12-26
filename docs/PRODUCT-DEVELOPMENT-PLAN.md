# AECC 全产品研发计划（Product Development Plan）

 > 版本：1.0  
> 状态：Frozen Product Development Baseline  
> 冻结日期：2026-12-26  
> 基线依据：PR #16 squash merge `a815bd904464568857cf8646dee57959a2159946`；需求基线：[PRODUCT-REQUIREMENTS-BASELINE.md](PRODUCT-REQUIREMENTS-BASELINE.md)  
> 产品愿景：[PRODUCT_VISION.md](PRODUCT_VISION.md)  
> 总体架构：[AECC-OVERALL-ARCHITECTURE.md](architecture/AECC-OVERALL-ARCHITECTURE.md)  
> Core 设计：[AECC-CORE-DESIGN-INDEX.md](architecture/AECC-CORE-DESIGN-INDEX.md)  
> MVP 详细计划：[MVP-DETAILED-PLAN.md](MVP-DETAILED-PLAN.md)  
> 现状基线：[PRODUCT_GAP_ANALYSIS.md](PRODUCT_GAP_ANALYSIS.md)

本文将 AECC 长期愿景转化为完整、可分阶段交付的研发路线。它是规划文件，不代表所有阶段已获得实施授权。当前只制定计划；产品代码、权限扩大、数据迁移和远程部署仍需相应实施授权。

## 1. 产品目标

AECC 是以产品愿景为中心的自主研发控制平台。用户定义方向、需求和关键决策；AECC 理解项目、持续细化目标、组织 AI 研发团队，协调 Codex / Claude 等 Provider，在隔离 Workspace 与 Local / Remote Runtime 中完成规划、设计、开发、测试、独立 Review、修复、集成和交付，并沉淀可追溯知识资产。

完整产品闭环：

Vision → Goal/Stage → Requirement → Plan → Bot Team → Task → Run → Build/Test/Review/Fix → PR/CI → Merge/Acceptance → Knowledge → Next Plan

### 1.1 成功标准

1. 用户可从不完整愿景开始，逐步形成可执行的阶段目标和需求基线。
2. 多个阶段目标可并行探索和推进，依赖、阻塞、成熟度和验收状态清晰可见。
3. 新需求可随时进入，系统能分析影响、提出变更并保留决策历史。
4. Codex 与 Claude 可在隔离 Workspace 执行任务；Provider Session 中断不丢失 AECC 项目状态。
5. 研发闭环可持续运行：规划、实施、测试、独立 Review、修复、PR/CI、合并和验收。
6. 用户始终知道进度、证据缺口、风险、阻塞和需要介入的事项。
7. 需求、架构、流程图、测试报告、疑难问题和决策成为长期可检索知识资产。
8. macOS 桌面端是完整首发产品；后续 Web、手机、Remote Runtime 和 ChatGPT 集成复用同一 Core。

### 1.2 研发原则

- 以可运行产品增量为验收单位，不以文档或任务数量衡量进度。
- 复用现有 React/TypeScript、Node/Express、GitHub、MAEF、Codex 集成和资源中心；禁止无证据的大规模重写。
- 模块化单体优先，不提前拆微服务或引入通用消息平台。
- Desktop Client、AECC Core、Runtime、Provider Adapter 分层；业务状态不归 UI 或 Agent Session 所有。
- 项目资料按 Project + artifact type 配置唯一权威源；Projection/Cache 不冒充权威资料。
- MAEF 负责单 Task 工程协作、进度和恢复证据；AECC 负责跨 Task 目标、规划、编排、Runtime/Workspace 协调和项目级验收。
- 进度必须由状态、验收条件和 Evidence 汇总；无证据时显示 Unknown / Partial。
- 最小权限、分级自主、用户可暂停；高风险/不可逆操作不默认授权。
- 简单任务单 Agent；复杂协作默认总计不超过 4 个 Agent。
- 每个阶段保留恢复检查点、决策、测试结果、PR/CI 和验收证据。

## 2. 当前产品基线

根据 2026-12-26 仓库静态盘点：

| 领域 | 当前事实 | 研发方向 |
|---|---|---|
| 前端 | React 19 / TypeScript / Vite | 复用并迁移到桌面宿主 |
| 服务端 | Express 5 / Node 单进程 | 抽出 Core Domain/Application/Infrastructure |
| 持久化 | .data JSON，单进程写入 | SQLite 事务状态库和安全迁移 |
| GitHub | 项目、Issue、PR、CI、Milestone 只读接入 | 保留 Adapter，按授权扩展 |
| MAEF | 固定 CLI/查询契约只读集成 | AECC Task ↔ MAEF Task 显式关联 |
| Codex | 特定版本 App Server/CLI 观测及本机委派 | 版本矩阵、Provider Contract、执行/取消/恢复 |
| Claude Code | Agent 类型登记，真实 Provider 未验收 | 官方 CLI/接口探测与真实执行验收 |
| Workspace | 项目 root 映射和基础身份校验 | Git Worktree 生命周期、锁、回收、成果保护 |
| 桌面 | 尚无原生 macOS 宿主 | 验证 Tauri 2 + Node sidecar 后冻结路线 |
| Goal/Orchestration | 无正式 Goal 模型和持久化跨 Task 控制器 | Core、状态机、调度和恢复 |
| 知识资产 | 仓库文档和执行证据 | Artifact/Evidence/Knowledge 关联检索 |
| Remote/Web/Mobile/MCP | 未形成完整能力 | 后续阶段引入 |

PR #16 Core 设计包已合并至 main（squash commit `a815bd904464568857cf8646dee57959a2159946`），作为本计划的架构基线。需求范围和变更规则以 [AECC-PRB-1.0 产品需求基线](PRODUCT-REQUIREMENTS-BASELINE.md) 为准。CI 通过不等于产品功能验收。

## 3. 产品分层

| 层 | 能力 | 责任 |
|---|---|---|
| Client | macOS Desktop、Web、Mobile、ChatGPT/MCP | 展示、交互、通知、审批，不持有权威业务状态 |
| Application | Project Workbench、Goal Explorer、Agent Workbench、Review/Delivery、Intervention Center | 用户工作流和应用服务 |
| AECC Core | Project、Vision/Goal、Requirement Reference、Task、Decision、Policy、Knowledge、Orchestrator | 领域规则、状态、命令、事件、项目级调度 |
| Runtime | Local/Remote Runtime、Workspace/Worktree、Environment | 受控执行环境和隔离 |
| Provider | Codex、Claude Code、Future Providers | Provider 原生 Agent/Session 适配和能力声明 |
| Integrations | Git/GitHub、CI、MAEF、文档存储 | 外部权威源和工程工具 |
| Persistence | SQLite、Event、Outbox/Inbox、Artifact Storage、Secret Store | 事务、恢复、审计和资产存储 |

## 4. 全产品研发阶段

阶段按依赖和可交付能力排序，不绑定未经验证的日历日期。各阶段可有并行工作流，但必须通过 Gate 才能扩大风险或进入下一能力层。

### P0 — 架构基线冻结与实施准备

目标：把 Core 设计包变成可实施基线，消除 MVP 启动的关键不确定性。

工作：
- 完成 PR #16 独立评审、修订和合并。
- 冻结 Domain、Lifecycle、Commands/Events、Aggregates、SQLite 逻辑模型和兼容映射。
- 确认 AECC Task ↔ MAEF Task 的引用/状态边界。
- 核对 main 的代码、JSON 数据结构、环境变量、API 和测试基线。
- 验证 Tauri 2 + Node sidecar；不预先认定 Tauri 是最终选择。
- 确认 MVP 安全边界、Provider 真实能力和 Worktree 校验策略。

交付：Core Architecture Baseline、桌面技术验证报告、数据迁移盘点、MVP 任务依赖图。

退出条件：无重大领域冲突；桌面技术路线有实测结论；迁移风险和安全边界有测试方案；MVP 验收门禁冻结。

### P1 — AECC Core 与本地数据基础

目标：从 Express/JSON 单体演进出客户端无关、可测试、可恢复的 Core。

工作：
- Domain/Application/Infrastructure/API 分层和依赖方向。
- SQLite Schema、Repository、Migration、Backup/Restore。
- Project、Repository、Vision、Goal/Stage、Requirement Reference、Task、Decision、Intervention、Grant 等最小聚合。
- 状态机、命令、事件、审计、Outbox/Inbox、幂等和并发控制。
- JSON 数据备份、映射、影子读取、对账和可回滚切换。
- Core API 契约和客户端版本策略。

交付：可运行 Core、SQLite、迁移工具、领域/API 测试和恢复演练。

退出条件：干净环境可启动；旧数据不丢失；事务/并发/崩溃恢复通过；状态不依赖 UI 或 Agent Session。

### P2 — macOS Desktop 与 Local Runtime / Workspace

目标：成为可安装、可长期运行的 macOS 桌面研发工作台。

工作：
- 桌面宿主、Node sidecar 生命周期、单实例、退出/崩溃回收。
- 应用数据目录、Keychain/Secret Store、日志、升级、签名/公证。
- Local Runtime 注册、健康、能力、启动/停止、心跳和对账。
- Workspace Manager：安全创建/绑定 Git Worktree、路径 containment、锁/Lease、未提交成果保护和回收。
- Environment Profile、工具链探测、桌面通知、文件授权和诊断。

交付：macOS 安装包和真实本机 Runtime/Workspace 生命周期。

退出条件：安装、升级、重启、异常退出和恢复通过；路径逃逸测试通过；现有 Web 路径仍可运行或有迁移方案。

### P3 — Codex / Claude Provider 与 AI Workforce

目标：形成统一但不抹平差异的 Provider 执行能力。

工作：
- Provider Capability Contract 和版本兼容矩阵。
- Codex Adapter：探测、启动/附着、Session、事件、用量、取消、异常和恢复。
- Claude Code Adapter：官方接口探测，启动、Session、事件、权限、取消和恢复。
- Agent Profile、Bot、Role、Team Template、Team Instance、Worker、Assignment。
- Provider 能力缺失时显示 Unsupported/Unknown，不伪造等价能力。
- Grant、预算、并发、运行时长和重试策略。

交付：Codex 与 Claude 各自真实 Local Runtime 执行验收；可复用 Bot/Team 定义。

退出条件：两 Provider 均有真实执行/失败/取消/恢复证据；权限不能超过 Grant；不兼容版本安全拒绝。

### P4 — 愿景、目标树、动态需求与用户决策

目标：落地愿景驱动、渐进细化、多阶段并行。

工作：
- Vision、Goal Tree、Stage Goal、成熟度、执行状态和版本历史。
- 多目标并行、依赖 DAG、关键路径和阻塞传播。
- Requirement/Backlog Source-of-Truth Policy 与外部引用/快照。
- 新需求 intake、分类、影响分析、Change Proposal 和 Decision。
- 用户介入中心：通知、关注、待决策、待授权。
- 成熟度、实施进度、验证进度分别计算。
- 树形目标主视图；DAG、时间线为辅助视图；鱼骨图用于根因分析。

交付：用户从愿景建立阶段目标，插入新需求并看到影响。

退出条件：并行目标和动态需求 E2E 通过；进度可追溯到任务、验收条件和证据。

### P5 — 持续研发编排与质量闭环

目标：从单次委派扩展为可恢复的项目级研发控制器。

工作：
- Planner：目标细化、候选工作、依赖分析、阶段计划和任务拆分。
- Scheduler：优先级、依赖、并发、资源和 Runtime 选择。
- ExecutionPlan 冻结 Context、Workspace、Runtime、Provider、Agent Profile、Grant、预算和验收条件。
- Run 生命周期、派发、等待、失败、取消、Unknown 和对账。
- 分析/设计 → 实施 → 测试 → 独立 Review → 修复 → 回归 → PR → CI → 合并/验收。
- 失败重试创建新 Run；外部结果未知先对账。
- 人工介入后暂停受影响分支；安全无关分支可继续。
- 项目/Goal/Task/Run 级暂停与恢复。
- MAEF 单 Task 证据和恢复接口集成，不复制 MAEF 状态机。

交付：真实项目持续完成多个 Task 的受控研发闭环，跨 Session/进程重启恢复。

退出条件：Provider 断线、Control Plane 重启、CI 失败、Review 返工和外部结果未知均能正确恢复。

### P6 — 项目知识与研发资产中心

目标：让文档、流程图、测试报告和疑难问题成为长期可追溯知识。

工作：
- Artifact、Evidence、Project Document、Knowledge Article。
- 需求、架构、ADR、流程图、实现说明、测试、Review、故障分析和验收模板。
- 文档版本、来源、作者/Agent、关联 Goal/Requirement/Task/Run、状态和权威性。
- 评审、批准、废弃、替代和历史保留。
- 疑难问题知识卡：现象、环境、复现、根因、修复、验证和适用范围。
- 全文检索与 Context Package；优先复用仓库/本地检索，不为向量数据库引入额外基础设施。
- AI 摘要不得覆盖原始权威资料。

交付：从 Goal/Task/Run 可追溯到文档、测试、Review 和问题证据。

退出条件：版本/权威性/证据链通过；过期或冲突资料正确标记；检索可回到来源。

### P7 — Remote Runtime 与 Web 多端

目标：扩展远程 Linux/Cloud Runtime 和受控 Web 访问。

工作：
- Remote Runtime Agent、注册、双向认证、心跳、能力协商和版本兼容。
- Control Plane ↔ Runtime 任务、事件、取消、断连恢复协议。
- 远程 Workspace/Worktree、容器/VM 隔离、网络和秘密策略。
- 控制平面离线时按冻结计划安全运行，重连后对账。
- Web 复用 Core API；认证、用户/项目权限、审计和安全部署。
- 多客户端并发和一致性；禁止多个 Runtime 直接共享 SQLite 文件。

交付：桌面端管理本地和远程 Runtime；Web 可查看并执行获授权操作。

退出条件：认证、隔离、断连、重放、并发、租约和恢复通过安全评审。

### P8 — Mobile 与 ChatGPT Desktop / MCP

目标：提供轻量移动控制和 ChatGPT 受控接入，不复制 Core 状态机。

工作：
- Mobile：状态、通知、阻塞、风险、决策和审批。
- MCP Adapter：资源、只读查询、提案写入、需确认操作分层。
- 评估适用的本地/远程接入与 Secure MCP Tunnel；不把远程 MCP 当作可直接访问 localhost。
- 认证、权限映射、幂等、防重放、审计和工具版本。
- 多端通知同步、离线状态和授权撤销。

交付：手机监督/决策；ChatGPT 在授权范围内查询并提交受控操作。

退出条件：跨端授权、会话失效、重复调用、撤销权限和高风险确认通过。

## 5. 阶段依赖与并行

主依赖：P0 → P1 → P2 → P3 → P5 → P7 → P8。

P4 依赖 P1，可与 P2/P3 部分并行；P5 需要 P2/P3 的 Runtime/Provider 基础，并与 P4 集成；P6 可从 P1 的 Artifact/Evidence 最小模型开始，后续扩展检索。

| 并行泳道 | 负责范围 |
|---|---|
| Core & Data | Domain、SQLite、Migration、API、Events |
| Desktop & Runtime | 桌面宿主、sidecar、Local/Remote Runtime、Workspace |
| Provider & Workforce | Codex、Claude、Bot/Team/Worker |
| Product Experience | Goal Tree、Progress、Intervention、Knowledge UI |
| Quality & Integration | Contract、测试、Review、恢复、安全、E2E |

默认总计不超过 4 个 Agent。每个模块指定唯一主写入者；先冻结契约再并行实现；集成分支由主协调者管理。

## 6. 里程碑与用户可见成果

| 里程碑 | 用户成果 | 主要证据 |
|---|---|---|
| M0 Architecture Ready | 正式架构基线和实施任务图 | 独立 Review、CI、决策记录 |
| M1 Core Ready | 本地 Core + SQLite + 数据恢复 | Migration/恢复/并发测试 |
| M2 Desktop Alpha | 可安装 macOS 桌面壳、本地 Runtime/Workspace | 安装/升级/崩溃/隔离测试 |
| M3 Dual Provider | Codex 与 Claude 本机执行 | 两 Provider 真实 E2E |
| M4 Goal Workbench | 愿景、目标树、阶段目标、依赖、决策 | 多目标/动态需求 E2E |
| M5 Autonomous Loop | 授权内规划、开发、测试、Review、修复和交付 | 持续运行和恢复证据 |
| M6 Knowledge Center | 文档/证据/问题知识中心 | 来源追溯、版本、检索测试 |
| M7 Remote + Web | 远程 Runtime 和 Web 客户端 | 安全、断连、并发、恢复 |
| M8 Mobile + MCP | 手机监督与 ChatGPT 入口 | 跨端授权和幂等测试 |

MVP 首发目标为 M1 + M2 的最小可用切片，并包含至少一个 Provider 的受控执行闭环。双 Provider 是紧邻的增强门槛，具体规则见 MVP 详细计划。

## 7. 全程质量门禁

- 安全：最小权限、凭据不落日志/前端/Git、路径 containment、网络策略、Grant 继承和审计。
- 可靠性：幂等、乐观并发、Outbox、Lease/Fencing、Unknown/Reconciliation、备份恢复和崩溃恢复。
- 可观测性：Run/Session/Runtime/Workspace 状态、结构化日志、来源时间、心跳、错误分类和真实资源用量。
- 可维护性：模块化单体、接口契约、依赖方向、迁移版本和可重现构建。
- 可用性：桌面安装升级、离线/网络失败状态和用户介入清晰度。
- 知识：重要产物可追溯、版本化、检索；原始证据不被摘要替代。
- 成本：并发、时长、Token/费用分开管理；软预算明确标注。
- 测试：单元、集成、Contract、UI/E2E、故障注入、安全负面、真实 Provider/Runtime 验收分层报告。

PR 应包含目标/需求/Task 关联、变更摘要、测试命令/结果、风险、回滚和证据链接。CI 通过不替代产品验收。

## 8. 版本策略

按能力里程碑发布，不承诺未经验证的日历日期：
- MVP / 1.0：本计划中的首个桌面端可用产品，不与历史 Web V0.1 混淆。
- 1.x：Local Runtime、Provider、目标管理、受控研发闭环和知识中心成熟。
- 2.x：Remote Runtime、Web 多端和服务端控制平面。
- 3.x：Mobile、ChatGPT/MCP 和规模化协作。

历史 V0.1–V0.6 是既有 Web 产品演进记录，不重命名或覆盖历史验收。

## 9. 风险与决策门

| 风险 | 推荐处理 | 暂停条件 |
|---|---|---|
| PR #16 未合并 | 先正式评审，合并后冻结 | 重大领域冲突 |
| Tauri/sidecar | P0 spike 后决定 | 生命周期/签名/IPC 不满足 |
| SQLite 与远端并发 | SQLite 仅用于单机 Core | 需要共享文件或多主写入 |
| Worktree 安全 | 独立识别 .git file/common dir | 路径逃逸或清理会丢数据 |
| Claude 能力 | 只按真实接口实现 | 权限/取消/恢复无法验证 |
| 自动合并 | 默认用户确认，严格门禁 | 扩大自动合并/部署权限 |
| 数据迁移 | 备份、dry-run、影子读取、对账、回滚 | 删除旧数据或不可逆转换 |
| Remote Runtime | 本机稳定后实施 | 认证/隔离/网络边界不清 |
| ChatGPT | 独立 MCP Adapter | 宿主接入和安全通道不明确 |

## 10. 计划治理

- 本文件是全产品路线图；MVP 详细范围见 [MVP-DETAILED-PLAN.md](MVP-DETAILED-PLAN.md)。
- 阶段以 Epic/Goal 管理；可交付能力拆为 Requirement 和 Task。
- 一个 Epic 可含多个并行 Stage Goal；依赖使用 DAG。
- MAEF 执行单 Task 工程流程；AECC 管理跨 Task 目标、优先级、依赖、资源和项目验收。
- 计划随新需求和验证结果演进；记录影响、决策和版本，不覆盖历史基线。
- 普通技术问题自主修复；产品方向、职责边界、权限扩大、破坏性迁移和不可逆决策提交用户。
- 阶段报告必须报告真实交付、证据、未完成项和风险，不使用无依据百分比。

## 11. 当前状态

- 全产品研发计划 Draft 1.0。
- Core 设计包已合并；全产品计划和 MVP 需求已冻结为 1.0 基线，当前待进入 MVP-0。
- 本计划不授权直接开始产品代码实施。
- 未来能力均为目标，不代表已经实现。
