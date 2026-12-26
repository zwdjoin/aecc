# AECC 总体架构设计

> 文档版本：Architecture Draft 1.2  
> 状态：架构讨论基线（待后续专项设计与评审，不代表功能已实现或获得实施授权）  
> 关联产品愿景：[PRODUCT_VISION.md](../PRODUCT_VISION.md)  
> 关联现状盘点：[PRODUCT_GAP_ANALYSIS.md](../PRODUCT_GAP_ANALYSIS.md)  
> 独立总体结构图：[AECC-OVERALL-ARCHITECTURE.mmd](AECC-OVERALL-ARCHITECTURE.mmd)

## 1. 目的与范围

本文保存 AECC（AI Engineering Control Center）的总体架构讨论结果，作为后续回顾、专项架构设计、需求拆分和实施决策的共同基线。

AECC 的目标不是单纯的 Agent 管理器、项目看板或多 Agent 终端，而是一个以产品愿景为中心的自主研发控制平台（An Autonomous Platform for Building Products）。用户负责定义方向、提出需求和关键决策；AECC 通过 Project Intelligence 理解产品目标、技术架构、研发状态和历史知识，组织可复用的 Bot Teams，协调 Codex、Claude Code 等 Provider，在 Local/Remote Runtime 和隔离 Workspace 中持续完成设计、开发、测试、独立 Review、修复与交付，并把研发过程沉淀为可追溯的知识资产。

本文描述目标架构和设计原则。除现状盘点中明确标注的已有能力外，本文所述能力均不得被误认为已经实现、验收或获得具体实施授权。

## 2. 已确定的顶层架构选择

| 维度 | 已确定方向 | 说明 |
|---|---|---|
| Agent 编排 | 混合式 | AECC 项目级全局编排 + Agent 内部局部自主协作 |
| Runtime | Local / Remote 双模式 | 首期 Mac Local Runtime，后续扩展 Linux/Cloud Remote Runtime |
| 自主权限 | 分级自主 | 授权范围内自主执行；决策、越权和高风险操作进入人工介入 |
| 产品入口 | Desktop-first | macOS 桌面端为第一目标，后续 Web、手机和 ChatGPT 接入 |
| 核心架构 | Control Plane + Runtime Nodes | 统一控制平面管理一个或多个独立执行节点 |
| Provider | Adapter + Capability Contract | 接入 Codex、Claude Code 和未来 Provider，保留各自原生语义 |
| 架构形态 | 模块化单体优先 | 先形成清晰领域边界和稳定契约，不提前拆分微服务 |

### 2.1 部署拓扑是独立维度

Control Plane 的部署位置与 Runtime 的部署位置不能混为一谈。目标上支持：

1. **Desktop Local**：Control Plane 与 Runtime 均运行在 Mac。
2. **Desktop + Remote**：Control Plane 运行在 Mac，管理 Mac 和远程 Linux/Cloud Runtime。
3. **Always-on Control**：后续可将 Control Plane 部署到常驻 Linux/Cloud，管理多个 Local/Remote Runtime。

Mac 休眠或 Control Plane 离线时，远端已启动任务可以按执行计划继续运行；但全局调度、审批和实时控制不能被假定仍然可用。Runtime 必须持久化执行状态和待发送事件，在 Control Plane 恢复后对账。未来迁移 Control Plane 所有权时，需要明确租约和单一调度者机制，避免双主调度。

## 3. 产品定位与核心原则

### 3.1 产品定位

AECC 是以产品愿景为中心的自主研发控制平台（An Autonomous Platform for Building Products），管理从目标探索、需求与架构设计、AI 团队协作、工程执行、质量验证到知识沉淀的完整研发生命周期：

- 项目愿景、战略目标、阶段目标和动态需求。
- 跨 Task 依赖、优先级和项目级调度。
- Codex、Claude Code 等 Provider、Agent Profile 和 Session。
- Local/Remote Runtime、Workspace、Git Worktree 和开发环境。
- 可复用 Bot、Role、Team Template、Agent Profile、Memory 和 Session。
- 项目知识与文档资产的创建、评审、版本、关联、检索和演进。
- 权限、用户审批、预算和资源。
- 测试、Review、修复、PR、CI、合并和验收证据。
- 跨会话恢复、事件、审计和多端状态同步。

AECC 的差异化能力是 **Project Intelligence**：基于项目权威数据和证据，跨领域理解产品愿景、目标、需求、架构、实现、测试、风险和知识，支持目标成熟度判断、变更影响分析、下一步规划与知识检索。它是 Goal Intelligence、Project Knowledge、Context Manager、Orchestrator 和 Evidence 等模块协同形成的跨模块能力，不是独立的超级 Agent、第二套事实库或新的必需数据库。

### 3.2 核心原则

1. **愿景驱动**：研发工作应追溯到目标，或明确标记为维护、缺陷、探索等类型。
2. **渐进细化**：不要求项目开始前一次性定义完整需求；目标可以逐步探索、拆分和调整。
3. **多目标并行**：不同阶段目标可处于不同成熟度并行推进，依赖决定可执行性。
4. **目标、任务、执行分离**：Goal 描述结果，Task 描述工作，Execution 描述一次具体执行。
5. **客户端、Control Plane、Runtime 解耦**：客户端不直接拥有业务状态，Runtime 不绑定某个 UI。
6. **Provider 原生语义保留**：统一生命周期和能力表达，不伪造 Provider 不支持的能力。
7. **工作区隔离**：独立研发任务使用受控 Workspace/Worktree；代码隔离与系统 Sandbox 分别解决不同风险。
8. **证据驱动进度**：Agent 自述、任务数量、代码行数和 PR 合并不能单独证明产品目标完成。
9. **权限逐层收紧**：子任务、子 Agent 和 Runtime 不得扩大上级授权。
10. **持久化和可恢复**：系统不依赖某个 Agent Session 或某个客户端长期存活。
11. **历史可追溯**：目标、计划、权限和需求变更均版本化，保留来源和决策记录。
12. **渐进交付**：优先复用 AECC、MAEF、Git、CI 和 Provider 原生能力；先验证单任务闭环，再扩大并发。
13. **诚实表达不确定性**：未知、部分成功、过期、冲突、未授权和未验证必须显式表达。
14. **角色与执行解耦**：Bot 是可复用工作单元，Role 定义职责，Team 定义协作组合，Agent/Session/Run 表示具体执行；不得将角色数量等同于 Agent 并发数量。
15. **知识资产一等公民**：需求、架构、流程图、测试报告、问题分析和验收资料必须可版本化、可追溯、可检索，并保留其事实状态和来源。
16. **知识与证据分工**：Artifact/Evidence 保存原始产物和验证证据；Knowledge Center 管理其语义、权威性、关系和检索，不复制出竞争性事实来源。

## 4. 总体结构设计图

总体结构图的独立 Mermaid 源文件为 [AECC-OVERALL-ARCHITECTURE.mmd](AECC-OVERALL-ARCHITECTURE.mmd)。以下为同一图的内嵌版本，便于在 GitHub 文档中直接查看。

```mermaid
flowchart TB
  subgraph CLIENT["客户端层（Client Layer）"]
    DESKTOP["macOS Desktop"]
    WEB["Web"]
    MOBILE["Mobile"]
    CHATGPT["ChatGPT / MCP"]
  end

  subgraph APP["应用交互层（Application Layer）"]
    WORKBENCH["Project Workbench"]
    GOAL_UI["Vision / Goal Tree / DAG / Timeline"]
    AGENT_UI["Agent & Session Workbench"]
    REVIEW_UI["Diff / Review / Delivery"]
    DECISION_UI["Intervention & Approval Center"]
  end

  subgraph CORE["AECC Control Plane（统一控制平面）"]
    API["Core API / Client Gateway"]
    PROJECT["Project & Repository Management"]
    GOAL["Goal Intelligence<br/>Vision / Goal / Requirement / Dependency"]
    PINTEL["Project Intelligence<br/>Cross-domain understanding / Impact / Next-step planning"]
    ORCH["Project Orchestrator<br/>Planning / DAG / Scheduling / Recovery"]
    POLICY["Policy & Authorization<br/>Approval / Scope / Audit"]
    CONTEXT["Context Manager<br/>Context Package / Knowledge Retrieval"]
    BOT["AI Organization & Bot Teams<br/>Organization / Team / Bot / Role / Worker / Memory"]
    AGENT["Agent Management<br/>Profile / Agent / Session Registry"]
    KNOW["Project Knowledge & Documentation Center<br/>Documents / Evidence Links / Knowledge / Retrieval"]
    PROVIDER["Provider Gateway<br/>Capability Contract / Adapters"]
    WORKSPACE["Workspace & Environment Manager"]
    EVIDENCE["Artifact & Evidence Center"]
    RESOURCE["Resource & Evaluation Manager"]
    EVENT["Event / Notification / Reconciliation"]
  end

  subgraph RUNTIME["Runtime Control & Execution Layer"]
    LOCAL["Local Runtime Node<br/>macOS"]
    REMOTE["Remote Runtime Node<br/>Linux / Cloud"]
    CONTAINER["Isolated Container / VM"]
  end

  subgraph PROVIDERS["Agent Provider Layer"]
    CODEX["Codex Provider"]
    CLAUDE["Claude Code Provider"]
    OTHER["Future Providers"]
  end

  subgraph WORK["Workspace & Engineering Layer"]
    WT["Git Worktree / Branch"]
    ENV["Environment Profile / Toolchain"]
    TEST["Build / Test / Simulation"]
    GIT["Git / GitHub / CI"]
    MAEF["MAEF Task Engineering Contract"]
  end

  subgraph DATA["Persistence & Platform Foundation"]
    DB["Transactional State Store"]
    LOG["Append-only Event / Audit Log"]
    ART["Artifact / Object Storage"]
    KINDEX["Knowledge Index / Search Metadata"]
    SECRET["OS Secret Store / Credential Vault"]
    OBS["Logs / Metrics / Traces"]
  end

  DESKTOP --> API
  WEB --> API
  MOBILE --> API
  CHATGPT --> API
  WORKBENCH --> API
  GOAL_UI --> API
  AGENT_UI --> API
  REVIEW_UI --> API
  DECISION_UI --> API
  API --> PROJECT
  API --> GOAL
  API --> ORCH
  API --> POLICY
  API --> AGENT
  ORCH --> GOAL
  ORCH --> PINTEL
  GOAL --> PINTEL
  KNOW --> PINTEL
  PINTEL --> CONTEXT
  POLICY --> PINTEL
  ORCH --> POLICY
  ORCH --> CONTEXT
  ORCH --> BOT
  ORCH --> AGENT
  ORCH --> KNOW
  BOT --> AGENT
  KNOW --> CONTEXT
  ORCH --> WORKSPACE
  ORCH --> PROVIDER
  ORCH --> EVIDENCE
  ORCH --> RESOURCE
  POLICY --> PROVIDER
  CONTEXT --> EVIDENCE
  AGENT --> PROVIDER
  PROVIDER --> LOCAL
  PROVIDER --> REMOTE
  LOCAL --> CODEX
  LOCAL --> CLAUDE
  REMOTE --> CODEX
  REMOTE --> CLAUDE
  REMOTE --> OTHER
  LOCAL --> CONTAINER
  REMOTE --> CONTAINER
  WORKSPACE --> WT
  WORKSPACE --> ENV
  CONTAINER --> WT
  WT --> TEST
  WT --> GIT
  TEST --> EVIDENCE
  GIT --> EVIDENCE
  MAEF --> EVIDENCE
  EVENT --> API
  PROJECT --> DB
  GOAL --> DB
  ORCH --> DB
  POLICY --> DB
  AGENT --> DB
  EVENT --> LOG
  EVIDENCE --> ART
  KNOW --> ART
  KNOW --> KINDEX
  POLICY --> SECRET
  RESOURCE --> DB
  CORE --> OBS
```

### 4.1 分层职责

| 层 | 职责 |
|---|---|
| Client Layer | 桌面、Web、手机和 ChatGPT 等交互入口 |
| Application Layer | 项目工作台、目标图、Agent 工作台、Review 和用户介入体验 |
| Project Intelligence | 综合愿景、目标、需求、架构、研发状态、风险、证据和历史知识，支持成熟度判断、影响分析与下一步规划；作为跨模块能力，不是独立超级 Agent |
| Bot & Team Management | 可复用 Bot、Role、Team Template、Bot Memory 和协作策略 |
| Project Knowledge & Documentation | 研发文档生命周期、知识关系、权威版本、检索和知识演进 |
| Orchestration Control Plane | 跨 Task 规划、调度、生命周期状态机、质量门禁和恢复 |
| Policy & Context | 授权、审批、执行上下文和资源边界 |
| Provider & Agent | Provider Adapter、Agent Profile、Session 和执行事件 |
| Runtime | 本地/远程执行节点、进程管理、健康、能力和安全通道 |
| Workspace & Engineering | Worktree、环境、构建、测试、GitHub、CI 和 MAEF |
| Platform Foundation | 持久化、事件、Artifact、密钥、审计和可观测性 |

### 4.2 关键依赖方向

- 客户端只通过稳定 Core API 或受控本地 IPC 访问 Core。
- Orchestrator 通过 Policy、Context、Bot/Team、Workspace、Provider 和 Runtime 契约执行任务。
- Project Intelligence 通过 Goal、Knowledge、Context、Orchestration 和 Evidence 等现有领域能力协同提供，不另建超级 Agent 或独立事实库。
- Bot & Team Management 定义可复用的角色化工作单元和团队配置；Agent Management 管理具体执行主体、Profile、Session 和 Run，两者不可混为一谈。
- Project Knowledge Center 管理项目文档和知识资产的生命周期、关系与检索；Artifact & Evidence Center 保存原始产物及其真实性证据，两者共享存储但职责不同。
- Provider 不拥有项目目标和跨 Task 状态。
- Runtime 不决定产品目标是否完成，也不自行扩大授权。
- MAEF 负责单 Task 工程协作规范、进度和恢复证据；AECC 负责跨 Task 规划和协调。
- Git/GitHub/CI 继续作为代码、提交、PR 和 CI 的事实来源。
- 项目仓库继续保存项目自身需求、架构、ADR、Backlog 和研发证据。
- AECC 保存自身控制状态、跨 Task 关系、授权、事件和外部事实引用，不建立竞争的项目事实副本。

## 5. 关键领域模型与对象关系

### 5.1 领域对象

| 对象 | 责任 |
|---|---|
| Project | 长期产品和目标管理边界 |
| Repository | Git 仓库身份、默认分支和访问关系 |
| Vision | 项目长期愿景 |
| Goal | 战略目标、阶段目标、子目标和能力目标 |
| Requirement | 用户需求及其版本 |
| Backlog Item / Task | 可管理、可分配和可验收的工作 |
| Dependency | Goal/Task 间依赖关系 |
| Decision / Change Proposal | 方案决策、需求变化和批准记录 |
| Workspace | 隔离研发空间，可关联一个或多个仓库 |
| Environment Profile | 工具链、依赖、初始化和验证配置 |
| Runtime Node | 真实执行节点及其能力、健康和身份 |
| Provider | Codex、Claude Code 等执行平台 |
| Project AI Organization | 项目范围内的 Bot / Team 配置与策略边界，不等同于 GitHub Organization 或平台多租户组织 |
| Team Template / Instance | 团队协作模板与某次 Goal / Task 中的实际团队组合 |
| Role | Bot 的职责定义，如 Product Planner、Architect、Developer、Test Engineer、Reviewer |
| Bot | 可复用的 AI 工作单元身份、长期目的、角色绑定和能力策略 |
| Team Template / Instance | 多个 Bot/Role 的协作组合及某次执行中实例化的团队；记录交接和团队级约束 |
| Bot Memory | 经筛选、可追溯的长期工作经验；与项目权威知识和 Session Context 分离 |
| Project Document | 需求、架构、ADR、流程图、实现说明、测试计划/报告、RCA、发布与验收资料 |
| Knowledge Article / Relation | 结构化技术知识及其与 Goal、Requirement、Task、ADR、Commit、PR、Test Run、Release 的关系 |
| Agent Profile | 角色、能力、工具、Skills、上下文和权限上限 |
| Agent | 可管理的 Agent 身份 |
| Session | Provider 原生会话引用 |
| Execution Plan | 一次执行的不可变依据 |
| Run | 一次具体执行实例 |
| Artifact / Evidence | 代码、测试、Review、CI、PR 和验收证据 |
| Intervention / Approval | 用户关注、决策和授权事项 |
| Event | 状态变化、外部事件和执行事件 |

### 5.2 关系原则

- 一个 Project 可关联多个 Repository。
- 一个 Project 拥有一棵版本化 Goal Tree；Goal 可以有多个父子/依赖关系，但树形归属与跨节点依赖应分开表达。
- 一个 Goal 可以关联多个 Requirement、Backlog Item 和 Task。
- 一个 Task 可以拥有多个 Workspace（开发、对照实现、集成或 Review）。
- 一个 Workspace 可以在生命周期内关联多个 Session 和 Run。
- 一个 Runtime Node 可以承载多个 Workspace 和 Agent 进程。
- 一个 Provider 可有多个版本和能力声明；一次 Run 固定记录实际 Provider 版本/能力快照。
- 一个 Role 可被多个 Bot 采用；Bot 可绑定一个主要 Role，并按任务组合多个受控能力。
- Project AI Organization 为项目级配置边界，引用可复用 Role、Bot 和 Team Template；不与平台账户/多租户组织混淆。
- Team Template 定义职责、输入输出、交接和协作规则；Team Instance 是某个 Goal / Task 中按需实例化的组合。
- Orchestrator 根据复杂度、风险、预算和授权创建 Worker / Team Instance，不要求所有 Bot 常驻运行；角色模板数量不等于并发 Agent 数量。
- Bot Memory、Project Knowledge 和 Session Context 是三种不同范围的记忆，不得互相替代。
- 一个 Agent Profile 可被多个 Agent 使用，但执行时绑定不可变 Profile 版本。
- 一个 Run 必须关联准确的 ExecutionPlan、授权快照、Context Package 摘要和结果证据。

### 5.3 对象关系图

```mermaid
flowchart TD
  P[Project] --> R[Repository]
  P --> V[Vision]
  V --> G[Strategic / Stage / Sub-goal]
  G --> REQ[Requirement]
  G --> T[Backlog Item / Task]
  T --> D[Dependency]
  T --> W[Workspace]
  W --> N[Runtime Node]
  W --> E[Environment Profile]
  N --> PR[Provider]
  PR --> A[Agent]
  AP[Agent Profile] --> A
  A --> S[Native Session]
  S --> RUN[Execution Run]
  RUN --> PLAN[Immutable ExecutionPlan]
  RUN --> EV[Artifact / Evidence]
  RUN --> I[Intervention / Approval]
  EV --> G
```

## 6. 混合式 Agent 编排

### 6.1 两级编排

**Project Orchestrator（AECC）** 负责全局：

1. 同步项目愿景、目标树、Backlog、GitHub、CI、MAEF 和历史证据。
2. 识别可推进目标、依赖、风险和用户待决策事项。
3. 选择目标并生成跨 Task 计划。
4. 检查权限、预算、资源和并发容量。
5. 分配 Provider、Agent、Runtime 和 Workspace。
6. 监控任务状态，处理跨 Task 冲突和失败恢复。
7. 汇总证据，判断任务完成条件和目标验收状态。
8. 重新评估目标，进入下一轮规划。

**Agent Orchestrator（局部 Agent 协作）** 负责单个 Task 内：

- 任务分析和技术方案细化。
- 创建适当的子任务。
- 委派开发、测试和独立 Review。
- 处理子 Agent 结果、修复缺陷和重新验证。
- 按 Result Contract 返回结构化成果和证据。

Agent 可以提出任务拆分和委派，但不能扩大授权、静默更改批准目标或把未经批准的提案变成正式基线。

### 6.2 Task 粒度边界

不是所有 Agent 内部步骤都要成为 AECC Task。

只有需要跨 Agent 协调、跨 Workspace、独立验收、长期跟踪或项目级依赖管理的工作，才提升为 AECC 管理的 Task。普通实现步骤、局部测试和临时分析可保留在 Provider 原生子任务或 Agent 内部计划中。

### 6.3 调度准入

调度前依次检查：

1. 目标和 Task 是否足够明确。
2. 是否存在阻塞的用户决策。
3. 前置依赖是否满足。
4. 是否存在重复或冲突任务。
5. Runtime、Workspace 和环境是否可用。
6. 权限、预算和并发容量是否满足。
7. Provider 是否声明所需能力。
8. 是否有明确完成定义、验收标准和结果格式。

普通任务优先单 Agent；复杂任务才采用多 Agent。并发上限由资源策略控制，初始建议默认不超过 4 个 Agent，后续根据实测调整。

### 6.4 编排状态

建议至少支持：

- Proposed
- Approved
- Ready
- Queued
- Running
- Awaiting Input
- Awaiting Approval
- Reviewing
- Repairing
- Integrating
- Completed
- Failed
- Reconciliation Required
- Cancelled

Task Completed、PR Merged、CI Passed、Goal Achieved 和 User Accepted 是不同事实，必须分别记录。

## 7. Provider、Agent、Session 与 Runtime

### 7.1 六个概念必须分离

| 概念 | 定义 |
|---|---|
| Provider | Agent 执行平台，例如 Codex、Claude Code |
| Agent Profile | 角色、工具、Skills、权限上限和行为配置 |
| Agent | 可管理的执行主体身份 |
| Session | Provider 原生会话 |
| Runtime | 承载进程和工具的执行节点 |
| Workspace | 实际代码和文件工作的隔离空间 |

它们不是一对一关系：一个 Runtime 可运行多个 Provider/Agent；一个 Agent 可有多个 Session；一个 Session 可产生多个 Run；一个 Task 可关联多个 Workspace。

### 7.2 Provider Adapter 契约

统一契约覆盖：

- Provider 元数据和版本。
- Capability Discovery。
- Session 创建、输入和状态查询。
- 原生事件订阅。
- 取消、终止和可选恢复。
- 错误、诊断和资源字段。
- 原生 Session ID 与执行身份关联。

不支持的能力必须明确返回 unsupported/unknown，不得伪造成功。Codex 和 Claude Code 的原生权限、工具和会话语义应保留。

### 7.3 Agent Profile 版本化

Profile 至少包括角色、任务类型、Provider 偏好、Skills、工具、Context 策略、权限上限、预算和输出契约。每次执行绑定确定版本，修改 Profile 不得静默改变正在运行的 Run。

### 7.4 Bot、Role 与 Team

- **Role** 描述职责和结果责任，不绑定具体 Provider、模型或机器。
- **Bot** 是长期可复用的工作单元，包含 Identity、Purpose、Role、Skills、Knowledge Access、Provider/Runtime Policy、Permission Ceiling、Budget、Triggers 和 Output Contract。
- **Team Template** 定义多个 Bot 的职责组合、协作顺序、交接契约、Review 独立性和失败处理。项目可继承模板并受控覆盖。
- **Worker** 是某次 Task 内创建的短期执行实例，可以由 Bot 配置实例化，也可以直接使用 Agent Profile；Worker 结束后保留执行记录，不要求成为长期 Bot。
- **Agent** 表示一次可管理的执行主体实例；Session 仍是 Provider 原生会话，Run 是具体执行。

建议内置 Role 模板：Product Planner、Project Orchestrator、Requirement Analyst、Architect、Developer、Test Engineer、Reviewer、Knowledge Manager、Release Manager。它们是可配置模板而非固定常驻 Agent。简单任务可由单个 Bot 完成多个相容步骤；独立 Review、权限边界或质量要求需要时才分配独立 Reviewer/Test Bot。

Bot Memory 只保存经过筛选的长期经验、工作偏好和可复用操作经验；项目需求、架构基线和正式技术结论必须保存在 Project Knowledge 中。Bot Memory 不得覆盖项目权威资料，也不得将未经验证的推测提升为事实。

## 8. Local / Remote Runtime 与 Workspace

### 8.1 Runtime Node

Runtime Node 启动并注册：

- Runtime ID、Host ID、系统和架构。
- Runtime 版本与协议版本。
- Provider 和模型能力。
- Workspace 和 Environment 能力。
- 工具链版本。
- CPU、RAM、磁盘和并发容量。
- 网络可达性和访问策略。
- 当前任务、健康状态和心跳。

调度先做能力筛选，再按位置偏好、负载、成本、健康度和资源排序。任务要求特定 Zephyr SDK、Renode 或硬件访问时，不具备对应能力的节点不得被选中。

### 8.2 Runtime 安全协议

Remote Runtime 主动建立到 Control Plane 的认证出站连接。避免开放通用远程 Shell API。需要：

- 节点唯一身份和双向认证。
- 短期执行授权和最小权限。
- 协议/版本协商。
- 心跳、断线恢复和状态对账。
- 事件序号、去重和重放保护。
- 密钥轮换和节点撤销。
- 网络访问控制和审计。

### 8.3 Workspace 与 Environment 分工

- **Runtime**：机器、进程、Agent 执行和健康状态。
- **Workspace**：项目工作目录、Git Worktree、分支、仓库和隔离生命周期。
- **Environment**：工具链、依赖、初始化脚本、版本和 Doctor 验证。
- **Provider**：Agent 执行协议和原生会话。

Workspace 管理必须正确识别 Git Worktree 的 `.git` 文件和 common dir，验证路径包含关系，管理锁/租约，防止两个 Agent 无约束写入同一工作区。删除或回收前检查未提交改动、未推送提交和未完成任务，禁止静默丢弃成果。

Environment Profile 支持固定版本、校验和、安装清单、共享只读依赖缓存、初始化脚本和环境快照，避免多个 Worktree 重复安装大型 SDK。

### 8.4 Sandbox 与 Worktree

Git Worktree 解决代码分支和文件修改冲突；Sandbox/Container/VM 解决进程、文件系统、网络和系统资源隔离。两者不能互相替代。高风险测试和受限网络任务可分配到 Docker、VM 或远端隔离节点。

## 9. 分级自主权限与用户介入

### 9.1 权限继承

授权范围从系统策略、用户授权、项目策略、Runtime、Workspace、Task 到 Agent Capability 逐层收紧。下级只能继承或缩小权限，不能扩大上级授权。子 Agent 继承父任务的授权上限。

### 9.2 操作风险分类

| 操作 | 默认策略建议 |
|---|---|
| 读取已授权项目资料和代码 | 自动允许 |
| 修改授权 Workspace | 在 Task 范围内自动允许 |
| 执行已批准测试和构建 | 自动允许 |
| 使用已批准网络和依赖源 | 按环境策略允许 |
| 安装依赖或修改环境 | 按项目策略/审批 |
| 访问其他项目或敏感凭据 | 明确范围授权 |
| Git Push / 创建 PR | 可按项目策略预授权 |
| 合并 PR | 独立质量门禁和授权 |
| 修改架构基线或目标范围 | 用户决策 |
| 删除数据、清理 Workspace | 明确授权并检查未保存成果 |
| 发布、部署和不可逆迁移 | 明确授权 |

授权必须绑定操作、资源范围、执行主体、有效期和用途。用户批准仅代表允许执行，不代表外部操作已经成功。

### 9.3 自主模式

- **Supervised**：重要操作需要用户确认，适合新 Provider 和高风险任务。
- **Bounded Autonomy（默认建议）**：授权范围内自动规划、开发、测试和修复；越权或重大决策暂停。
- **High Autonomy**：在严格预算、沙箱、质量门禁和可恢复机制下持续推进；重大架构、发布和不可逆操作仍受用户控制。

### 9.4 用户介入分类

1. 信息通知：进度和普通完成事件。
2. 需要关注：风险、潜在延期和质量问题。
3. 需要决策：范围、优先级、方案和依赖取舍。
4. 必须授权：权限扩大、敏感访问、破坏性和不可逆操作。

介入事项包含背景、证据、影响目标/Task、选项、推荐、风险、进度影响和决策记录。只暂停受影响的任务，其他独立且安全的工作可以继续。

## 10. ExecutionPlan、Context 与动态需求

### 10.1 不可变 ExecutionPlan

每次真实执行开始前，Control Plane 生成不可变执行计划，至少包含：

- Project ID 和 Goal Version。
- Task ID / Task Version。
- Repository Identity 和 Base Commit SHA。
- Workspace / Runtime Identity。
- Provider / Agent Profile Version。
- Skill Versions。
- Context Package Digest。
- Permission Policy / Approval Reference。
- Resource Budget / Timeout。
- Execution Strategy。
- Acceptance Criteria。
- Result Contract。

记录内容摘要或哈希。执行期间新增需求不能静默改写原计划。

### 10.2 动态需求处理

用户可在任意阶段新增、修改或撤回需求。AECC 先识别其属于愿景、目标、需求变更、功能、缺陷、技术债或探索事项，再分析目标树、Task、依赖、架构、Workspace、测试和资源影响，形成变更提案。

执行中的变化可采取：

- **Steer**：向当前 Agent 发送明确指令；必须检查是否仍在原授权和验收范围内。
- **Queue**：当前 Run 完成后处理。
- **Replan**：暂停/终止受影响执行并生成新 ExecutionPlan。

只有按既定授权批准后，才更新权威目标和计划版本。

### 10.3 Context Package

每个 Task 只组装相关上下文：

- 项目概览和相关目标。
- Task 定义与验收标准。
- 架构约束、ADR 和项目规则。
- 相关 MAEF 记录。
- 相关 Git 历史和测试证据。
- 当前 Workspace 状态。
- 权限和预算。
- 返回结果契约。

Context Package 记录来源、版本、哈希、生成时间、有效性、权限、Token/字节预算和缺失项。Agent 返回结构化结果、提案和证据引用，不把完整 Transcript 自动复制进知识库。

## 11. 事件、持久化与恢复

### 11.1 推荐机制

采用 **Transactional State + Append-only Event Log + Transactional Outbox**，不强制全量 Event Sourcing。

命令提交时，应在事务中写入状态变化、执行计划、幂等记录和 Outbox；提交后再向 Runtime 派发。事件按序号持久化，客户端可以从最后确认位置恢复。

必须具备：

- 命令幂等和重复请求保护。
- Runtime 断线后的状态查询和对账。
- 未知结果不盲目重试。
- 事件去重、顺序和断点恢复。
- 部分成功的显式状态。
- Session 结束、上下文压缩和进程重启后的检查点恢复。
- 关键状态、授权和审计记录一致性。

### 11.2 数据所有权

| 数据 | 权威来源 | AECC 职责 |
|---|---|---|
| 项目需求、架构、ADR、Backlog | 项目仓库/项目工具 | 索引、引用和跨 Task 协调 |
| 单 Task 工程协作和恢复证据 | MAEF | 查询、关联和验证 |
| Issue、PR、Commit、CI | GitHub / Git / CI | 同步和引用 |
| 项目愿景与跨 Task Goal | AECC | 版本化管理 |
| 编排、审批、ExecutionPlan | AECC Control Plane | 持久化、审计和恢复 |
| Agent 原生 Session | Codex / Claude | 保存引用和必要元数据 |
| 真实 Workspace/Runtime 状态 | Runtime / Git | 检查、追踪和对账 |

### 11.3 存储建议

- Local：事务型 SQLite。
- Remote Control Plane：PostgreSQL。
- Artifact：文件系统或对象存储。
- Cache：本地缓存。
- Secrets：macOS Keychain / Linux Secret Store。
- Event/Audit：事务型数据库中的追加记录，必要时再扩展独立事件设施。

先保证单机事务、幂等、事件回放和恢复可靠；不因架构预留而提前引入 Redis、Kafka 或 Kubernetes。

## 12. Artifact、Evidence、质量和评估

### 12.1 证据链

每个 Task 形成可追溯交付链：

需求/设计 → 代码/Diff/Commit → 测试 → 独立 Review → 修复和复测 → PR/CI → 合并 → 正式验收。

证据关联 Project、Goal、Task、Execution、Workspace 和提交 SHA，并记录来源、时间、版本和内容哈希。

PR 合并、CI 通过和 Task 完成不能代替正式目标验收。真实硬件测试未执行时必须标记未验证，不以仿真结果替代。

### 12.2 Evaluation Engine

分别评估 Provider、Agent Profile、Skill、Review 质量、Task 成功率、返工、耗时、Token、恢复可靠性和多 Agent 协作收益。建立固定回归任务集，使用真实结果比较模型和策略，不只依赖主观评价。

### 12.3 Resource Manager

统一管理 Token、模型额度、CPU、RAM、磁盘、网络、Workspace 数量、Agent 并发、执行时间和费用。支持预算预留、实际用量对账、预警、暂停和资源回收。未知用量保持未知，不推算成真实数据。

## 13. 项目知识与研发文档中心

### 13.1 定位与职责

Project Knowledge & Documentation Center 是 AECC 的一级领域模块，负责将研发过程中形成的文档和知识组织为长期项目资产。它不是简单的 Markdown 文件列表，也不取代项目 Git 仓库、MAEF、GitHub 或 Artifact/Evidence 存储。该中心为 Project Intelligence 提供可追溯的知识输入，并接收经证据校验的知识沉淀。

- Artifact & Evidence Center 保存原始文件、日志、测试结果、Diff、Review、CI 和验收证据，并保留来源、时间、提交和内容哈希。
- Project Knowledge Center 管理文档类型、生命周期、版本、权威性、语义关系、检索索引和知识演进。
- 项目仓库或项目指定资料源仍是正式需求、架构、ADR、Backlog 和研发文档的权威来源；AECC 通过受控写入或引用管理，不建立相互竞争的事实副本。
- Context Manager 根据 Task、目标、模块和权限，从 Knowledge Center 与权威来源检索必要资料，形成有限的 Context Package。

### 13.2 按研发阶段沉淀资产

| 阶段 | 典型资产 | 主要确认结果 |
|---|---|---|
| 愿景与规划 | 产品愿景、路线图、目标分解、调研报告 | 愿景/目标基线 |
| 需求分析 | PRD、功能/非功能需求、场景、流程图、验收标准、追踪矩阵 | 需求基线 |
| 架构设计 | 总体/模块架构、技术选型、接口/数据模型、时序图、状态机、ADR、风险分析 | 设计基线 |
| 开发实施 | 实施计划、模块说明、代码结构、数据流/控制流图、API 文档、变更记录 | 实现与设计的可追溯关系 |
| 测试验证 | 测试计划/用例/报告、缺陷分析、性能/资源报告、仿真/硬件证据 | 有真实执行证据的验证结论 |
| Review 与问题解决 | Review 报告、故障复现、RCA、替代方案、修复对比、经验总结 | 问题状态和解决证据 |
| 集成与交付 | 集成报告、发布说明、版本记录、验收报告、已知问题 | 交付与验收记录 |

文档模板按任务类型、风险和复杂度选择，不要求每个 Task 机械生成全部文档。流程图、架构图和时序图应保留可编辑源文件（例如 Mermaid、PlantUML 或适用的原生格式），渲染图作为辅助产物。

### 13.3 文档生命周期与版本

文档至少支持 Draft、Reviewing、Approved/Baseline、Superseded、Deprecated、Archived 和 Rejected 状态。每个版本记录作者/生成者、来源、时间、关联目标/需求/Task、评审人、批准记录、内容哈希和替代关系。

- AI 可在授权范围内创建 Draft；正式需求基线、架构基线和重大决策按项目策略确认。
- 新版本不能覆盖历史版本；需记录变更摘要、原因、影响范围和评审结论。
- 文档过期或与实现不一致时，标记待核对/过期，不删除历史事实。
- 文档状态与事实验证状态分离：例如 Approved 不代表其中每项测试结论都真实通过。
- 项目指定的权威存储位置必须可配置；支持 Git 文档、资料空间和外部文档连接时通过 Adapter 接入。

### 13.4 知识类型与问题解决资产

至少支持 Architecture Knowledge、Engineering Knowledge、Debugging Knowledge、Testing Knowledge、Performance Knowledge 和 Operational Knowledge。

重要疑难问题形成独立 Knowledge Article，记录：问题现象、影响范围、环境/版本、复现步骤、观测证据、假设与排除过程、根因、解决方案、替代方案、修复 Commit、验证结果、未解决风险和适用范围。

验证状态至少区分 Verified、Partially Verified、Unverified、Disputed 和 Superseded。不能把 Agent 推测或模拟测试写成已验证事实。历史问题知识必须关联原始报告、日志、代码提交和测试证据。

### 13.5 知识关系与可追溯性

Knowledge Center 应支持文档/知识与 Project、Goal、Requirement、ADR、Task、Execution、Workspace、Commit、PR、Test Run 和 Release 的关系。用户可从目标追踪到需求、设计、实现、测试、问题解决和验收，也可从某个故障反向找到影响的模块和版本。

文档之间可以有引用、派生、替代、冲突、验证和实现关系。Goal Tree 的层级关系与知识图谱中的多对多关系分开建模。

### 13.6 AI 检索和知识质量

检索采用分层策略：

- **L1 项目基础知识**：项目概览、当前愿景/目标、架构基线、编码规范和关键 ADR。
- **L2 专业知识**：模块设计、接口、测试方案、相关实现和技术经验。
- **L3 历史知识**：历史问题、旧方案、原始日志、过期报告和版本演进。

每次检索遵循权限过滤、项目/版本范围、当前权威性和任务相关性；Context Package 记录命中的来源、版本、状态和摘要。不得默认把整个知识库塞入每个 Agent Session。

AI 可以提出知识条目和文档更新，但必须附来源和证据。测试报告需关联真实执行记录；RCA 需标明已验证根因或待验证假设；正式基线需按审批策略确认。发现文档与代码、测试或当前基线不一致时，创建差异/更新提案，不静默覆盖。

### 13.7 知识存储与数据所有权

知识正文优先保存在项目仓库或用户指定的权威资料位置；大体积日志、报告附件和二进制产物存放在 Artifact Store。AECC 数据库保存文档元数据、版本关系、权限、索引状态和外部引用；搜索索引可重建，不作为事实权威。向量检索是可选实现，不应成为系统可用性的前置条件。

## 14. 客户端与 ChatGPT 集成

### 13.1 客户端路线

- **macOS Desktop（第一目标）**：完整研发工作台、本地 Runtime、Workspace、终端、文件访问、权限确认和系统通知。
- **Web（后续）**：复用 Core API，提供远程访问和团队协作；先建立正式身份认证、授权和 TLS。
- **Mobile（后续）**：优先项目状态、通知、风险、决策和审批。
- **ChatGPT（后续）**：通过 MCP Adapter 提供项目查询、进度分析、提案和受控操作。

### 13.2 桌面技术候选

建议验证 Tauri 2 + 现有 React/Vite UI + 受控 Node.js sidecar/本地服务。Tauri 2 是候选而非最终选型。需实测应用生命周期、单实例、端口/IPC 安全、数据目录、Keychain、文件权限、签名/公证、升级、卸载、崩溃恢复和打包体积。

### 13.3 MCP 安全边界

MCP 是外部交互适配层，不是 Core 或 Runtime 的替代品。工具按只读查询、提案写入和需确认的执行操作分级。不得直接暴露任意 Shell、任意文件系统和未经授权的 Agent 启动。连接方式根据宿主支持的本地 MCP、远程 HTTPS 或受支持安全隧道确定，不直接将本机服务暴露公网。

## 14. 现有 AECC 能力的复用与演进

以当前仓库静态盘点为准：

| 现有能力 | 目标模块 | 演进方向 |
|---|---|---|
| Project Registry | Project Management | 保留，逐步形成领域服务 |
| GitHub Adapter | Integration Hub | 保留 |
| MAEF Adapter | Engineering Integration | 保留，保持单 Task 职责边界 |
| Agent Registry | Agent Management | 增加 Profile、生命周期和能力快照 |
| Codex App Server / CLI Adapter | Provider Gateway | 保留并形成稳定 Provider Contract |
| Delegation Manager | Orchestration / Execution | 拆分 Admission、Policy、Lifecycle、Dispatch、Events、Reconciliation |
| Resource Store | Resource Manager | 从 JSON 逐步迁移事务存储 |
| WorkspaceBindings | Workspace Manager | 演进为安全 Worktree 生命周期管理 |
| Express API | Core API | 逐步形成领域服务和稳定 API |

禁止为了目标目录结构而直接重写现有能力。先通过接口和测试建立边界，再增量迁移。

## 15. 目标模块组织建议

以下是逻辑模块建议，不要求首期创建全部目录，也不意味着立即拆分微服务：

```text
apps/
  desktop/
  web/
  mobile/
  core/
  runtime-node/

packages/
  domain/
  contracts/
  project-management/
  goal-intelligence/
  orchestration/
  agent-management/
  bot-team-management/
  project-knowledge/
  provider-sdk/
  runtime-sdk/
  workspace/
  environment/
  policy/
  context/
  events/
  artifacts/
  evaluation/
  resources/
  integrations/

providers/
  codex/
  claude-code/
  future/

runtimes/
  local/
  remote/
  docker/
  vm/

integrations/
  maef/
  github/
  ci/
  mcp/
```

## 16. 增量架构验证顺序

以下是建议的架构验证顺序，不是已批准的版本承诺或实施授权。

| 阶段 | 验证重点 | 退出条件 |
|---|---|---|
| D0：架构与桌面技术验证 | 领域边界、Tauri/sidecar、应用数据目录、IPC/loopback 安全 | 桌面技术路线有真实打包和生命周期证据 |
| D1：Local Runtime 与 Workspace | Runtime Registry、Codex Provider、Worktree 身份/生命周期、环境配置 | Mac 上可安全创建、执行、恢复和回收一个隔离 Task |
| D2：Provider 与自主闭环 | Claude Provider、ExecutionPlan、Policy、Context、测试/Review/修复/PR | 单 Task 完整闭环可恢复且证据完整 |
| D3：Goal Intelligence 与 Project Intelligence 基础 | Vision/Goal/Dependency/Decision、跨域状态、目标成熟度、影响分析和证据追踪 | 能从权威资料解释目标状态、影响和下一步建议 |
| D4：Bot / Team 组织能力 | Project AI Organization、Role、Bot、Team Template / Instance、Worker、Provider 分配与 Memory 边界 | 可按任务组队并保留执行与权限边界 |
| D5：Project Knowledge Center | 文档生命周期、版本审批、知识关系、问题知识卡、检索和 Context Package | 研发资产可追溯、可检索且不混淆权威性 |
| D6：Remote Runtime 与 Web | 节点认证、心跳、能力协商、事件恢复、远端隔离 | Local/Remote 统一控制且断连可恢复 |
| D7：Mobile 与 ChatGPT | 移动通知/审批、MCP Adapter、安全连接 | 多客户端复用同一 Core 和授权策略 |

先验证单任务端到端，再开放自动并行和长期无人值守运行。

## 17. 关键风险与禁止误判

1. 桌面壳不等于桌面产品，必须完成生命周期和安全验证。
2. Web 本地服务不等于 Remote Runtime。
3. Agent Registry 中出现 Claude 类型不等于 Claude Provider 已真实可用。
4. 项目路径绑定不等于安全 Worktree 管理。
5. Git Worktree 不等于系统 Sandbox。
6. Agent 自报完成不等于 Task 完成。
7. PR/CI 成功不等于产品验收。
8. 目标树不能取代项目仓库 Backlog 或 MAEF Task。
9. MCP 不等于绕过 AECC 权限系统。
10. 远端执行成功不代表控制平面已收到并持久化结果。
11. 自动重试不应在执行结果未知时盲目启动重复副作用。
12. 模块化单体不应在首期被过度拆分成微服务。
13. 本文中的候选技术路线和未来能力不代表已经选型、实现或验收。

## 18. 后续专项设计清单

在进入 V1 之前，建议完成以下六份相互关联的专项设计：

1. **总体架构与领域模型**：模块边界、领域对象、关系、数据所有权和 API 边界。
2. **Orchestration 与 Agent 协作协议**：两级编排、DAG、委派、状态机、幂等和恢复。
3. **Runtime / Workspace / Environment**：Runtime Node 协议、Worktree、安全隔离和环境管理。
4. **Security / Policy / Autonomy**：授权继承、Approval、Sandbox、Secrets 和审计。
5. **Context / Event / Persistence**：ExecutionPlan、Context Package、事件一致性和恢复。
6. **Bot / Team / Memory**：Bot 生命周期、Role 模板、Team Template、Worker 实例化、Memory 边界和协作协议。
7. **Project Knowledge / Documentation**：文档类型与生命周期、版本/审批、知识关系、疑难问题知识卡、检索质量和权威来源。
8. **Client / Integration / Evaluation**：桌面/Web/手机/MCP、Provider 扩展、MAEF/GitHub 和质量评估。

完成专项设计并进行交叉评审后，再回到现有 AECC 代码确定保留、适配和新增范围。不要提前把所有目标模块转换成大批开发任务。

---

## 变更记录

| 版本 | 内容 | 状态 |
|---|---|---|
| Architecture Draft 1.0 | 汇总混合式编排、Local/Remote Runtime、分级自主、总体结构图、领域模型、执行闭环、多端和演进建议 | 历史讨论基线，保留 |
| Architecture Draft 1.1 | 新增 Bot & Team Management、Role/Worker/Memory 边界，以及 Project Knowledge & Documentation Center、文档生命周期、知识关系和 AI 检索；同步更新总体结构图 | 历史讨论基线，保留 |
| Architecture Draft 1.2 | 统一产品定位为愿景驱动的自主研发平台；明确 Project Intelligence 为跨模块能力；补充 Project AI Organization、Team Instance、按需 Worker，以及项目知识资产与完整研发闭环的关系；更新验证顺序 | 本轮产品定位与架构修订基线 |

