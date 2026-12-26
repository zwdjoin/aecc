# AECC Core 核心领域模型设计

> 文档版本：Domain Model Draft 0.1  
> 状态：首轮领域设计草案，待产品/架构评审；不是数据库 Schema、API 契约或实施授权。  
> 基线：AECC main `a8e029ea89e8095fa2a2ec22a9540d52b23962a9`  
> 上位文档：[产品愿景与总体目标](../PRODUCT_VISION.md)、[总体架构设计](AECC-OVERALL-ARCHITECTURE.md)、[现状差距分析](../PRODUCT_GAP_ANALYSIS.md)

## 1. 设计目标与范围

本设计回答 AECC Core 必须管理哪些业务对象、对象归谁所有、对象之间如何关联、状态由谁推进，以及哪些事实必须由外部系统提供。

首轮目标：

1. 将产品目标、需求、工作计划、执行尝试和工程证据分离建模。
2. 将可复用 AI 组织定义与一次具体执行实例分离。
3. 将 Provider、Agent、Session、Run、Runtime、Workspace 分离，避免一对一假设。
4. 明确项目知识、原始产物、审批决策和审计事件的边界。
5. 定义足以支持单机 macOS Local Runtime 的核心模型，同时不封死 Remote Runtime 和多客户端扩展。
6. 让现有 AECC 功能能够渐进映射到新模型，不要求推倒重写。

本轮不设计 SQL 表、ORM、REST/IPC 端点、前端页面、完整事件总线或微服务拆分；也不把目标架构描述成已经实现的能力。

## 2. 建模原则

- **结果与工作分离：** Vision/Goal 描述希望得到的产品结果；Requirement 描述可验证的需求约束；Task 描述需要完成的工作。
- **工作与执行分离：** Task 是长期可追踪的工作项；Run 是一次实际执行尝试。重试产生新 Run，不覆盖旧 Run。
- **计划与事实分离：** ExecutionPlan 是某次 Run 启动时冻结的计划快照；运行结果、外部状态和证据另行记录。
- **定义与实例分离：** Bot、Role、Team Template、Agent Profile 是可复用定义；Team Instance、Worker、Agent、Session、Run 是运行时实例或引用。
- **归属与关联分离：** 一个对象有明确的权威归属；跨域关系使用显式关联，不通过复制对象形成第二份事实。
- **树与图分离：** Goal 的父子层级形成树/森林；Goal、Task、Requirement 之间的依赖是独立有向关系，不混入父子层级。
- **本地优先、分布式预留：** 首期可采用单 AECC Core 进程和本地事务存储；不提前引入分布式数据库、消息队列或微服务。
- **证据优先：** 状态与进度必须能追溯到事件、外部事实或证据；缺失时保持 Unknown / Unverified。
- **历史不可静默覆盖：** 目标、需求、计划、授权和文档基线的变化必须保留版本及来源。
- **权限逐级收敛：** 子任务、Team、Worker、Agent、Runtime 不得扩大上级授权。

## 3. 领域边界（Bounded Contexts）

| 领域上下文 | 管理对象 | 主要职责 | 不负责 |
|---|---|---|---|
| Project & Repository | Project、Repository、ProjectRepository、External Reference | 项目身份、仓库关联、项目级配置 | 复制 GitHub/项目仓库中的权威事实 |
| Vision & Planning | Vision、Goal、Requirement Reference/Projection、Backlog Reference、Task、Dependency、Change Proposal、Decision | 目标演进、需求引用/受控管理、跨 Task 规划 | 具体 Agent 进程管理；不接管项目仓库已有 Backlog 的权威性 |
| Organization & Workforce | Project AI Organization、Role、Bot、Team Template、Team Instance、Worker | 定义可复用 AI 工作单元并按任务组队 | Provider 原生会话生命周期 |
| Execution Control | ExecutionPlan、Run、Intervention、Execution Result、Reconciliation | 执行准入、尝试跟踪、待介入事项、结果归档和对账 | 授权策略本身及 Approval/Grant 生命周期；不直接实现 Provider 协议 |
| Provider & Agent | Provider、Provider Capability、Agent Profile、Agent、Session | Provider 适配、Agent 实例及原生 Session 引用 | 项目级目标和跨 Task 调度 |
| Runtime & Workspace | Runtime Node、Workspace、Workspace Repository、Environment Profile | 执行节点能力、隔离工作区和环境生命周期 | 产品目标完成判定 |
| Knowledge & Evidence | Project Document、Knowledge Article、Knowledge Relation、Artifact、Evidence | 文档知识生命周期、原始产物与可验证证据 | 替代 Git、CI、MAEF 成为原始事实来源 |
| Policy & Audit | Policy、Grant、Approval、Audit Record、Domain Event | 权限边界、授权、审计与事件追踪 | 用“已批准”冒充“已执行成功”；不拥有业务 Decision |
| Resource & Evaluation | Resource Budget、Usage Record、Evaluation | 预算、用量对账和效果评估 | 推测未知 Token 或费用 |

Project Intelligence 是上述上下文协作形成的跨域能力，不单独拥有一套竞争性业务对象或事实数据库。

## 4. 核心对象定义

### 4.1 Project & Repository

| 对象 | 定义 | 生命周期/约束 |
|---|---|---|
| Project | AECC 管理的长期产品边界 | Project 是目标、需求、AI 组织策略和项目知识的归属根 |
| Repository | Git 仓库的稳定身份及访问配置 | 以规范化远端身份/平台仓库 ID 识别；本地路径不是仓库身份 |
| ProjectRepository | Project 与 Repository 的关联 | 记录用途、默认分支、访问策略和有效期；一个 Project 可关联多个 Repository |
| External Reference | 指向 GitHub Issue/PR、MAEF Task、CI Run 等外部对象的引用 | 保存 Provider、外部 ID、URL、读取时间和同步状态；不复制成权威对象 |

Repository 与 Workspace 中的本地检出不是同一对象。一个 Repository 可同时出现在多个 Workspace；一个 Workspace 可包含多个 Repository。

### 4.2 Vision、Goal 与 Requirement

| 对象 | 定义 | 生命周期/约束 |
|---|---|---|
| Vision | 用户定义的长期产品方向 | 按版本维护；允许长期保持不完整，不强制拆成完整需求 |
| Goal | 可逐步细化的预期结果；通过 goal_kind 区分 Strategic、Stage、Capability、Milestone、Operational 等目标类型 | 通过 parent-child 形成目标树；状态、成熟度和实施进度分开表达；Stage 是带阶段验收/进入退出条件的 Goal 类型，不另建重复的 Stage 聚合 |
| Goal Version | 某个 Goal 在某个版本中的内容、验收定义和基线 | 已被执行计划引用的版本不可原地改写 |\n| GoalTreeRevision | 某个 Project 的目标树结构变更记录 | 记录新增/移动/归档节点、结构版本、原因和影响；普通进度事件不增加结构版本 |
| Requirement Reference / Projection | 外部权威需求的稳定引用与只读版本快照；AECC-owned 模式下才是原生 Requirement Aggregate | 默认保存外部 ID、来源、版本、优先级、验收条件和观察时间；原生正文写入受 Source-of-Truth Policy 控制 |
| GoalRequirement | Goal 与 Requirement Reference 的关联 | 多对多；一个外部 Requirement 可支持多个 Goal，一个 Goal 可由多个 Requirement 支撑 |

**关键决定：Goal 不等于 Requirement。** Goal 关注“为什么/要达到什么结果”；Requirement 关注“系统必须满足什么”；两者均不等同于 Task。

阶段建模规则：Stage 是 Goal 的一种类型，而不是另一套独立目标系统。一个 Project 可同时推进多个 Stage Goal；阶段顺序/前置条件通过 GoalDependency 表达，不假设所有阶段严格串行。Stage Goal Version 可包含 entry criteria、exit criteria、预期时间窗口和阶段验收标准；日期是计划信息，不是完成证据。

- `parent_goal_id` 表示唯一的直接父目标；根目标没有父节点。
- GoalDependency 表示前置条件、阻塞、协同或结果依赖，可跨不同父分支。
- 不允许父子循环；依赖图必须检测循环，不能把循环依赖伪装为普通层级。
- 目标树版本记录结构性变化；普通进度事件不应导致整个目标树频繁复制。

Goal 的成熟度和执行状态是两个维度。Requirement 也必须把业务生命周期与验证状态分开，不能仅用一个 status 同时表达批准、实施和验证：

- 成熟度：Unexplored、Exploring、Refining、Defined。
- 执行状态：Proposed、Active、Paused、Blocked、Achieved、Cancelled。

Requirement 生命周期建议为 Draft、Proposed、Baselined、Implementing、Superseded、Rejected、Cancelled；验证状态另设 Verified、PartiallyVerified、Unverified、Disputed。生命周期描述需求管理状态，验证状态必须由 Evidence 支持。
- 实施进度和验证/验收进度由证据计算或明确标记 Unknown，不直接作为 Agent 可任意写入的百分比字段。

### 4.3 Backlog Reference、Task 与 Dependency

首轮明确区分产品待办和可执行工作：

| 对象 | 定义 | 说明 |
|---|---|---|
| Backlog Reference / Projection | 项目仓库或项目工具中 Backlog Item 的外部身份及只读/受控同步视图 | 默认保留项目仓库/项目工具为 Backlog 权威来源；仅在项目明确选择 AECC 为权威源时，才由 AECC 原生管理候选项 |
| Task | AECC 需要跨 Task 管理、协调或独立验收的工作单元 | 必须具有目标/工作类型、范围、完成定义和验收标准 |
| Task Dependency | Task 之间的执行依赖 | 记录依赖类型和满足条件；依赖图不得形成无法调度的循环 |
| TaskEngineeringLink | AECC Task 与 MAEF Task 的显式工程关联 | 记录 MAEF instance、external Task ID、关联类型和观察时间；MAEF 仍拥有单 Task 工程状态 |
| Work Assignment | 将 Task 的某部分责任分配给 Worker/Team Instance 的关系 | 分配不代表已经开始执行 |
| WorkerAgentAssignment | Worker 与实际 Agent 的关联 | 记录 Agent 分配和释放时间；Worker 可暂时没有 Agent |

Backlog Reference 可以被 AECC 规划流程细化为一个或多个 AECC Task；Task 也可以直接由已批准 Goal/Requirement 创建。默认不复制项目仓库中的 Backlog 正文并形成第二套权威记录。只有项目明确配置 AECC 为 Backlog 权威源时，AECC 才创建和维护原生 Backlog Item。不是每个 Agent 内部步骤都要成为 AECC Task。

Task 是长期工作身份，Task 状态建议为：

`Proposed → Approved → Ready → Queued → InProgress → Reviewing → Completed`

异常/旁路状态包括 `Blocked`、`AwaitingDecision`、`Cancelled`、`Failed`、`ReconciliationRequired`。实际实现应明确合法迁移，不允许任意状态跳转。

Task 的完成、PR 合并、CI 通过、Goal 达成和用户验收必须分别表达。

### 4.4 Decision、Change Proposal 与 Intervention

这三个对象不能合并成一个“审批状态”：

- **Change Proposal：** 对 Vision、Goal、Requirement、Task 计划、架构或权限策略的变更提案；记录变更前后差异、原因、影响对象和推荐方案。
- **Decision：** 对某个问题/提案作出的业务选择；归属 Vision & Planning，记录决策主体、选择、理由、时间和生效范围。Decision 不自动代表执行权限。
- **Intervention：** 需要用户关注、决策或授权的待处理事项；归属 Execution Control，包含上下文、证据、受影响对象、紧急度和处理状态。
- **Approval / Grant：** 对具体操作、资源范围、执行主体、用途和有效期的授权；归属 Policy & Audit。批准某项方案与授权执行某项操作是两种不同事实。

Decision 可批准、拒绝或要求修改 Change Proposal；Approval 则由 Policy 决定某个具体命令是否可执行。用户完成 Intervention 不意味着相关外部操作已成功。

### 4.5 AI Organization、Bot、Role 与 Team

| 对象 | 定义 | 是否长期定义 |
|---|---|---|
| Project AI Organization | 项目级 AI 工作组织与策略边界，不是 GitHub Organization 或多租户账户 | 是 |
| Role | 职责、输入、输出和质量责任定义 | 是 |
| Bot | 可复用的 AI 工作单元定义，绑定 Role、能力偏好、Skills、知识访问和权限上限 | 是 |
| Team Template | 一组 Bot/Role 的协作结构、交接契约、Review 独立性和失败处理策略 | 是 |
| Team Instance | 为某个 Task/执行阶段实例化的团队组合及其配置快照 | 否 |
| Worker | Team Instance 中一次短期工作分配实例，承载责任、输入输出契约和权限上限；不等同于 OS 进程或 Provider Agent | 否 |
| Work Assignment | Task 与 Worker/Team Instance 的责任关联 | 否 |

Bot 是可复用定义，不是一个正在运行的模型进程。Worker 是 AECC 的工作责任/委派实例；Agent 是 Provider 侧实际执行主体，二者通过明确的 WorkerAgentAssignment 关联，可一对多或暂时无 Agent（排队/人工处理）。Team Template 不等于 Team Instance。Role 数量、Bot 数量和同时运行的 Agent 数量是不同概念。

Project AI Organization 可以引用全局可复用模板，但项目级覆盖必须版本化并受项目策略约束。第一阶段不需要建立复杂的人类组织/多租户组织系统。

### 4.6 Provider、Agent Profile、Agent 与 Session

| 对象 | 定义 | 约束 |
|---|---|---|
| Provider | Codex、Claude Code 等执行平台类型及适配契约 | 保存 Provider 类型、Adapter 版本和支持能力 |
| Provider Capability Snapshot | 某 Runtime 上某 Provider 在某时刻探测到的能力快照 | 能力会因版本、配置和宿主而变化；不能只保存全局布尔值 |
| Agent Profile | 某类 Agent 的角色、工具、Skills、上下文、权限上限、预算和结果契约配置 | 版本化；Run 固定引用使用的版本 |
| Agent | 一次具体可管理的执行主体实例 | 关联 Provider、Runtime、Profile 快照；不等于 Bot 定义 |
| Session | Provider 原生会话引用及必要元数据 | 原生 ID 由 Provider 管理；AECC 保存映射、状态观察和恢复引用，不伪造原生 Session |
| SessionRunLink | Run 与 Session 的显式参与关系 | 支持无 Session 的非交互执行、单 Run 多 Agent Session，以及 Session 延续参与多次 Run；每条关联记录参与角色和时间范围 |
| Agent Event | Agent/Provider 产生的事件或状态观察 | 保存来源、序号、时间和去重标识 |

关系不是一对一：一个 Provider 可部署在多个 Runtime；一个 Runtime 可运行多个 Agent；一个 Agent 可拥有多个 Session。Run 与 Session 不强制一对一：Run 可没有 Session（非交互任务）、关联一个 Session，或通过多个 Session 完成多 Agent 协作；Session 也可跨多个 Run 延续。必须通过 SessionRunLink 记录参与角色和关联区间，不能仅凭时间相近推断。

Bot 与 Agent Profile 可有关联但不等同：Bot 定义长期职责和可复用配置，Agent Profile 是执行时可解析、可版本化的技术配置快照。

### 4.7 Runtime、Workspace 与 Environment

| 对象 | 定义 | 约束 |
|---|---|---|
| Runtime Node | 本地或远端的实际执行节点身份 | 有节点 ID、协议版本、健康、能力、认证身份和撤销状态 |
| Runtime Capability Snapshot | 某节点在特定时间可提供的 Provider、工具链、硬件、资源和网络能力 | 调度依据必须带采集时间和有效期 |
| Workspace | 隔离的研发工作空间 | 绑定 Runtime、目录、生命周期策略和隔离策略 |
| Workspace Repository | Workspace 中某个仓库的检出/Worktree 实例 | 记录 Repository 身份、路径、分支、Base SHA、当前 SHA 和 Git Worktree 身份 |
| Environment Profile | 工具链、依赖、初始化、缓存和 Doctor 验证定义 | 可被多个 Workspace 复用；实际安装状态属于具体 Workspace/Runtime |
| Workspace Lease | 对 Workspace 的写入/使用租约 | 防止未协调的并发写入；租约过期后需检查真实进程和 Git 状态，不能直接认定安全回收 |

Task 与 Workspace 是多对多关联，应通过 TaskWorkspace 记录用途（Development、Review、Integration、Comparison）、责任、创建原因和生命周期状态。

Git Worktree 只是 Workspace 的一种实现方式。代码目录隔离与操作系统 Sandbox/Container/VM 隔离分别建模，不能互相替代。Workspace 回收前必须检查未提交变更、未推送提交、运行进程和未完成 Run。

### 4.8 ExecutionPlan、Run 与 Result

| 对象 | 定义 | 约束 |
|---|---|---|
| ExecutionPlan | 某次执行开始前冻结的计划快照 | 不可变；包含 Task/Goal 版本、仓库 Base SHA、Workspace/Runtime、Provider/Profile、权限、Context、预算和验收条件 |
| Run | 一次真实执行尝试 | 记录唯一 Run ID、计划引用、开始/结束时间、执行状态和外部关联 |
| Run Result | Run 的结构化输出、完成情况和失败原因 | 保留部分成功、未知和失败，不用单一布尔值 |
| Run Evidence Link | Run 与 Artifact/Evidence 的关系 | 证据可以来自 Git、CI、MAEF、Provider 或测试系统 |
| Reconciliation Record | AECC 与 Runtime/Provider/外部系统对账的结果 | 外部结果未知时保持待对账，不盲目重复执行 |

一个 Task 可以有多次 Run；每次重试创建新 Run 和新 ExecutionPlan，历史 Run 不覆盖。ExecutionPlan 固定引用运行时所用的策略和配置版本，避免配置变化改变历史执行含义。

### 4.9 Project Document、Knowledge 与 Artifact/Evidence

- **Project Document：** 有生命周期和版本的研发文档，例如 PRD、架构、ADR、测试报告和验收报告。正文的权威存储位置可在项目仓库或用户指定资料源。
- **Knowledge Article：** 从可追溯来源中整理的可复用知识条目；必须标注验证状态、适用范围和来源。
- **Knowledge Relation：** 表达引用、派生、替代、冲突、验证和实现关系。Goal Tree 层级不属于 Knowledge Relation。
- **Artifact：** 文件、日志、Diff、报告、测试输出等原始产物的存储实体或外部对象引用。
- **Evidence：** 对某项声明/验收条件的证据记录，包含来源、采集时间、提交/版本、内容哈希、验证者和验证状态。

Artifact 是“保存了什么”；Evidence 是“它支持什么结论”。一个 Artifact 可支撑多个 Evidence；Evidence 可引用多个 Artifact。Git、GitHub、CI 和 MAEF 的原始数据保留其权威来源，AECC 保存引用和必要快照，不制造竞争性事实副本。

### 4.10 Resource、Event 与 Audit

- **Resource Budget：** 为 Project/Task/Run 设定的预算和硬/软限制。
- **Usage Record：** Provider/Runtime 返回的实际用量观测，保留来源、币种/单位、时间窗口和可信度；未知字段保持 Unknown。
- **Domain Event：** 领域状态发生变化的业务事实，如 GoalApproved、TaskBlocked、RunStarted。
- **Audit Record：** 谁在何时基于何种授权执行了什么操作，结果如何；审计记录不可由普通业务更新覆盖。
- **Outbox Record：** 与状态变更同事务写入的待派发事件，保障事务提交与异步派发的一致性。

Domain Event 用于业务集成和恢复；Audit Record 用于安全审计；Provider 原始事件用于解释执行过程。三者来源和保留策略不同，不应简单合并成一张“日志表”。

## 5. 关键对象关系

```mermaid
flowchart TB
  P[Project] --> V[Vision]
  P --> PR[ProjectRepository]
  V --> G[Goal Tree]
  G --> GR[GoalRequirement]
  REQ[Requirement Reference] --> GR
  G --> BI[External Backlog Reference]
  BI --> T[AECC Task]
  T --> TEL[TaskEngineeringLink]
  TEL --> MT[MAEF Task Reference]
  G --> T
  T --> TD[Task Dependency]
  T --> TW[TaskWorkspace]
  TW --> W[Workspace]
  W --> WR[Workspace Repository]
  WR --> R[Repository]
  W --> N[Runtime Node]
  W --> EP[Environment Profile]

  P --> ORG[Project AI Organization]
  ORG --> BOT[Bot]
  ORG --> ROLE[Role]
  ORG --> TT[Team Template]
  TT --> TI[Team Instance]
  TI --> WK[Worker]
  WK --> WA[Work Assignment]
  WA --> T

  WK --> WAA[WorkerAgentAssignment]
  WAA --> A[Agent Instance]
  A --> AP[Agent Profile]
  A --> S[Provider Session]
  S --> SR[SessionRunLink]
  SR --> RUN[Run]
  T --> RUN
  RUN --> PLAN[Immutable ExecutionPlan]
  RUN --> RES[Run Result]
  RUN --> EV[Evidence]
  EV --> ART[Artifact]

  T --> CP[Change Proposal]
  CP --> D[Decision]
  RUN --> INT[Intervention]
  INT --> APR[Approval / Grant Reference]
  RUN --> INT

  P --> DOC[Project Document]
  DOC --> K[Knowledge Article]
  K --> KR[Knowledge Relation]
  K --> EV
```

此图表达主要关系，不代表每个关联都应实现为数据库外键；跨系统对象应使用 External Reference 或 Evidence Link。

## 6. 聚合边界与一致性

首期建议采用模块化单体。聚合边界用于明确事务和不变量，不等于必须创建独立服务或独立数据库。

**权威源策略：** 每个 Project 对每类可变业务资料（Requirement、Backlog、ADR 等）配置唯一权威来源：Project Repository、指定外部系统或 AECC。AECC 可保存只读 Projection/Cache 和版本快照，但必须标注来源、observed_at、source_version 与 freshness；缓存不得被当作可写权威对象。变更通过权威源 Adapter 提交，并回读确认后更新观察状态。

| 聚合根（建议） | 聚合内主要对象 | 核心不变量 |
|---|---|---|
| Project | Project、Project Settings、Source-of-Truth Policy | 项目身份稳定；项目级配置和各类资料权威源策略有版本 |
| Vision | Vision Version | 每个版本不可变；当前基线显式指向一个版本 |
| Goal | Goal、Goal Version | 父子归属无环；目标版本可追溯 |
| Requirement Projection / Aggregate | Requirement Reference、Requirement Version Snapshot、Acceptance Criteria Reference | 默认追踪外部权威需求；仅 AECC-owned 模式下由 AECC 维护正文与版本，批准基线不能静默改写 |
| Backlog Reference | Backlog Reference / Projection | 外部 Backlog 身份和来源可追溯；不复制成第二权威源 |
| Task | Task、Task Version、Task State | 状态迁移合法；Task 版本与执行计划关联 |
| Team Template | Team Template Version、成员定义 | 模板版本冻结；实例不反向修改模板 |
| Team Instance | Worker、Work Assignment | 实例成员及授权快照明确 |
| Workspace | Workspace Repository、Lease | 路径身份、仓库身份和租约一致；回收前检查成果 |
| Runtime Node | Runtime Capability Snapshot | 节点身份与能力观测有版本/时间 |
| Run | ExecutionPlan、Run Result、Evidence Links | 计划不可变；Run 结果只能按合法迁移推进 |
| Change Proposal | Change Set | 影响范围和批准结果可追溯 |
| Intervention | Intervention、Decision/Approval References | 处理状态与实际操作结果分离；Decision 和 Approval 分别归其权威上下文 |
| Project Document | Document Version | 版本不可覆盖；权威位置明确 |
| Knowledge Article | Knowledge Version / Relations | 来源、验证状态和适用范围完整 |

跨聚合的 Goal-Requirement、Task-Workspace、Task-Dependency、Run-Evidence 等关系由所属领域服务协调，避免把整个 Project 做成一个巨型事务聚合。

## 7. 核心生命周期与规则

### 7.1 目标与需求演进

**Goal 成熟度（独立维度）**

```mermaid
stateDiagram-v2
  [*] --> Unexplored
  Unexplored --> Exploring
  Exploring --> Refining
  Refining --> Defined
  Defined --> Refining: 需求重新细化
```

**Goal 执行状态（独立维度）**

```mermaid
stateDiagram-v2
  [*] --> Proposed
  Proposed --> Active
  Active --> Paused
  Paused --> Active
  Active --> Blocked
  Blocked --> Active
  Active --> Achieved
  Proposed --> Cancelled
  Active --> Cancelled
```

两组状态可以组合，例如 Defined + Paused、Exploring + Active；具体组合需由领域规则校验，不得把两个维度压成一个枚举。

### 7.2 Task 与 Run

- Task 生命周期描述工作项整体状态。
- Run 生命周期描述一次执行尝试，例如 Created、Prepared、Dispatched、Running、Awaiting Input、Succeeded、Failed、Cancel Requested、Cancelled、Unknown、Reconciliation Required。
- 进程断开不等于 Run Failed；如果无法确认 Provider 是否已执行，状态必须是 Unknown 或 Reconciliation Required。
- 取消请求与取消成功是不同事实；只有 Provider/Runtime 确认终止后才能进入 Cancelled。
- Run 成功只说明本次执行按 Result Contract 返回成功，不自动把 Task、Goal 或 Requirement 标记为完成。

### 7.3 审批和授权

- Decision 回答“选择哪个方案”；Approval/Grant 回答“是否允许执行这个操作”。
- Grant 至少绑定主体、操作、资源范围、用途、有效期和策略版本；可通过 GrantUsage 记录每次消费，单次授权耗尽与可重复授权必须区分。
- 授权在 Run 启动时形成快照；执行期间权限撤销应有明确的中止/收敛策略。
- 子 Worker/Agent 继承上级权限上限，不允许自行扩大。
- 审批记录不代表外部命令成功，必须由 Run Result / Evidence 证明结果。

### 7.4 幂等、并发与外部同步

- 对外命令有稳定 Command ID / Idempotency Key；相同命令重放不得重复创建执行。
- GitHub、Provider、Runtime、MAEF 的外部 ID 均保留来源系统命名空间。
- 外部状态同步保存 observed_at、source_version/ETag（若可用）和同步结果。
- 不能确定外部动作是否成功时先对账，不盲目重试。
- Workspace 写租约、Run 状态和 Runtime 进程状态必须协调；租约过期不等于进程已停止。
- 本地事务采用 State + Append-only Event + Transactional Outbox；不要求全量 Event Sourcing。

## 8. 数据权威性与所有权

| 数据类别 | 权威来源 | AECC Core 的职责 |
|---|---|---|
| Project Vision / 跨 Task Goal / 编排计划 / 用户决策 | AECC | 版本化管理与审计 |
| Requirement、Backlog、ADR 等项目资料 | 每个 Project 按资料类型配置的唯一权威源 | 默认保存外部引用和必要版本快照；只有权威源明确配置指向 AECC 时才接受原生写入 |
| 单 Task 工程协作与恢复证据 | MAEF | 查询、关联、验证；不接管 MAEF 的单 Task 契约 |
| Domain Event / Audit | AECC 对自身领域事件和审计记录负责；Provider/Runtime 原始事件归各自来源 | 记录来源、序号、时间和关联 ID；不混淆业务事件、执行事件与安全审计 |
| Git Commit / Branch / Worktree 事实 | Git | 检查、关联和快照 |
| Issue / PR / CI | GitHub 或实际托管平台 | 同步与引用 |
| Provider Session / 原始事件 | Codex、Claude Code 等 Provider | 保存外部 ID、必要元数据和状态观测 |
| Runtime 真实健康/进程/能力 | Runtime Node | 采集、校验和对账 |
| 原始日志/测试产物 | 实际执行系统或 Artifact Store | 保存或引用、计算哈希 |
| 文档权威正文 | 项目仓库或用户指定资料源 | 管理版本元数据、关系和检索索引 |

AECC 不应把同步缓存包装成源系统的实时事实。每个外部事实至少能说明来源、读取时间和新鲜度。

## 9. 标识符、版本与删除策略

- 内部对象使用稳定、不暴露业务顺序的唯一 ID；跨系统引用额外保存 source/provider namespace 和 external ID。
- 对需要历史复现的配置对象使用显式版本号或不可变版本 ID。
- Run、ExecutionPlan、Grant、Audit Record、Evidence 和 Decision 不允许物理覆盖历史记录。
- 业务对象优先采用归档/软删除或状态终止；真正物理删除需要检查依赖、保留策略和授权。
- 密钥、Token 和敏感凭据不进入领域对象正文、事件负载、日志或 Git；领域对象只保存 Secret Reference。
- 时间统一存 UTC 时间戳；显示时由客户端本地化。外部来源时间和 AECC 观察时间分别保存。

## 10. 首期最小领域切片

不要求一次实现所有领域对象。建议按可验证的产品闭环分批建立：

| 切片 | 首批对象 | 可验证结果 |
|---|---|---|
| A. 项目与目标基线 | Project、Repository、Vision、Goal、Goal Version、Requirement Reference/Projection、GoalRequirement | 能建立项目目标基线并追踪权威需求关联 |
| B. 工作管理 | Backlog Reference、Task、Task Dependency、Change Proposal、Decision | 能将外部 Backlog 与 AECC 跨 Task 工作建立可追溯关联 |
| C. 执行与隔离 | Workspace、Workspace Repository、Runtime Node、Environment Profile、ExecutionPlan、Run | 一个 Task 可安全创建隔离工作区并记录一次真实执行 |
| D. AI Workforce | Role、Bot、Team Template、Team Instance、Worker、Agent Profile、Agent、Session | 按任务组队，保留定义与运行实例边界 |
| E. 质量与知识 | Artifact、Evidence、Project Document、Knowledge Article、Intervention、Approval Reference | 形成从 Task/Run 到测试、Review、交付证据和知识的闭环 |

首期建议先完成 A+B 的领域设计与存储验证，再选择一个真实 Task 打通 C；D 复用现有 Codex 能力渐进接入，E 先引用现有 GitHub/MAEF/CI 证据，不另造一套执行系统。

## 11. 与当前实现的兼容迁移

现有 AECC 不是空项目。迁移时应采用 Anti-Corruption Layer（ACL）把当前模型映射到新领域模型：

| 当前能力/数据 | 目标模型映射 | 迁移原则 |
|---|---|---|
| 当前 projects 配置与 GitHub 项目快照 | Project、Repository、ProjectRepository、External Reference | 保留原始项目 ID 和 GitHub 仓库身份 |
| Agent registry | Provider、Agent Profile、Agent / Runtime Metadata（需逐字段核对） | 不能把注册记录直接认定为可运行 Agent |
| Codex App Server / CLI 观测 | Provider Capability、Agent Event、Session、Run（按证据映射） | 原始事件和来源 ID 保留；不推断缺失关系 |
| Resource history | Usage Record、Resource Budget（只映射有证据字段） | 保留历史数据和真实/模拟来源区分 |
| Delegations | Task/Work Assignment/ExecutionPlan/Run/Approval 的候选映射 | 先核对当前字段、状态和执行语义，不做一对一强制迁移 |
| Workspace root 配置 | Workspace / Workspace Repository 候选记录 | 路径映射不是完整 Workspace/Worktree 生命周期 |

迁移前应建立字段映射、数据质量报告和只读兼容层；在新模型验收前，现有功能保持可运行，不做破坏性替换。

## 12. 尚待评审的关键问题

以下问题会影响模型细节，首轮先明确建议，不阻塞草案成形：

| 问题 | 建议基线 | 需要确认的触发条件 |
|---|---|---|
| Project 是否包含多条 Vision | 一个 Project 可有多条历史 Vision，但同一时刻只有一个当前批准的主 Vision；可保留探索性候选 Vision | 需要并行产品线或多个独立愿景时再细化 |
| Goal 是否允许多父节点 | 层级归属只允许一个父节点；跨目标关系用 Dependency/GoalRelation | 需要真正多重分类视图时再加标签/视图，不改变权威树 |
| Requirement 与 Goal 的关系 | 多对多，通过 GoalRequirement/Requirement Reference | 默认引用项目权威需求；AECC-owned 模式才维护本地需求正文 |
| Backlog 与 Task 是否合并 | 保持分离；外部 Backlog Reference 不自动成为 AECC Task | 通过实际用户流程验证是否过度拆分 |
| Team Instance 生命周期 | 按 Task/阶段创建，保存成员与配置快照 | 长驻团队需求出现后再扩展 |
| Agent 与 Worker 的区别 | Worker 是责任分配实例；Agent 是 Provider 侧实际执行主体，通过 WorkerAgentAssignment 关联 | 具体 Adapter 验证后冻结关联约束 |
| Session 与 Run 关系 | Session 是 Provider 原生会话；Run 是 AECC 一次执行尝试；允许多对多关联但每次 Run 必须可追溯 | Codex/Claude 实测后冻结约束 |
| Decision 与 Approval | 分离 | 不应合并；分别表达业务选择与操作授权 |
| SQLite / PostgreSQL | 领域模型不依赖具体数据库；首期单机事务存储可优先评估 SQLite | 远程多用户、并发写入需求出现时再评估 PostgreSQL |
| 多租户/用户组织 | 首期以单用户本地桌面信任边界设计，Principal 抽象保留 | 引入团队/云端控制平面前必须专项设计身份与租户隔离 |

## 13. 评审验收标准

Domain Model Draft 0.1 只有满足以下条件才可升级为领域基线：

1. 每个核心对象有唯一、无歧义的定义和权威所有者。
2. Goal、Requirement、Backlog Item、Task、ExecutionPlan、Run 的职责不混淆。
3. Bot、Role、Team Template、Team Instance、Worker、Agent、Session、Run 的定义与关系明确。
4. Runtime、Workspace、Repository、Environment 的边界明确。
5. Decision、Intervention、Approval 和实际执行结果分离。
6. Project Knowledge、Artifact、Evidence 和外部权威来源的关系明确。
7. 关键聚合不变量、状态迁移、幂等和恢复规则可验证。
8. 不强制微服务、复杂事件基础设施或一次性大迁移。
9. 能为当前 AECC 数据建立可追溯的渐进映射，不破坏已有功能。
10. 所有未验证能力和未决问题均有显式标记。

## 14. 后续设计顺序

通过本轮评审后，再分别形成：

1. **领域状态机与命令/事件目录：** 固化 Goal、Task、Run、Workspace、Approval 生命周期及合法迁移。
2. **聚合与事务设计：** 进一步确定事务边界、并发控制、幂等和 Outbox。
3. **持久化模型：** 根据首期切片设计 SQLite Schema 和迁移策略；不把领域对象直接机械映射成表。
4. **Core API / Application Commands：** 定义用例、命令、查询和事件契约。
5. **现有数据兼容迁移：** 建立旧模型到新模型的 ACL、字段映射、回滚和双读验证。
6. **单任务端到端验证：** 选择一个真实 AECC Task 验证目标、任务、Workspace、Provider、Run、证据和验收闭环。

本文件仅建立 Domain Model Draft 0.1，不自动批准后续数据库重构、桌面宿主建设、Remote Runtime 或多 Agent 自动调度实施。


## 15. 本轮专项评审修订记录

针对首轮草案的内部一致性检查，补充以下约束，避免后续实现出现重复事实源或对象职责漂移：

8. **Stage 统一建模为 Goal 类型。** 阶段目标通过 goal_kind=Stage 表达，阶段进入/退出条件、预期窗口和验收标准放在 Goal Version；多个阶段可并行推进，依赖关系单独建模，不建立与 Goal 重复的 Stage Aggregate。
9. **权威源按项目、按资料类型配置。** Requirement、Backlog、ADR 等默认由项目仓库/指定工具拥有；AECC 保存外部引用、版本快照和追踪关系。仅当项目明确将 AECC 配置为某类资料的权威源时，AECC 才直接维护其正文。缓存/Projection 不得伪装成权威对象。
2. **Backlog 与 AECC Task 不再默认形成双写。** 项目 Backlog 是外部候选工作来源；AECC Task 是跨 Task 协调和执行管理对象。两者通过稳定外部引用关联。
3. **Decision、Intervention、Approval 归属唯一。** Decision 属于 Vision & Planning；Intervention 属于 Execution Control；Approval/Grant 属于 Policy & Audit。其他上下文仅保存引用。
4. **Worker 与 Agent 分离。** Worker 是责任分配/委派实例，不是进程；Agent 是 Provider 执行主体。二者通过 WorkerAgentAssignment 关联，允许等待分配、一个 Worker 调用多个 Agent 或由人工处理。
5. **Run 与 Session 采用显式关联实体。** 允许非交互 Run 无 Session，也允许一个 Run 使用多个 Session 或 Session 延续参与多个 Run；通过 SessionRunLink 记录角色和时间范围。
6. **状态维度拆开。** Goal maturity 与 execution status 独立；Requirement lifecycle 与 verification status 独立；取消请求与取消确认独立。
7. **目标层级与依赖图分离。** Goal 只有一个直接父节点；跨树依赖通过显式依赖边表达，两个图分别做无环/约束校验。

这些修订仍属于领域设计，不代表已批准数据库或 API 实施。
