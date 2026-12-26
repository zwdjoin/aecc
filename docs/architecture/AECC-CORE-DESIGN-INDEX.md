# AECC Core 设计阶段总索引

> 版本：Core Design Package 1.0  
> 状态：Merged Baseline（PR #16；squash commit `a815bd904464568857cf8646dee57959a2159946`）。运行时、真实 Provider、用户数据和 macOS 打包验证仍属于实施阶段 Gate。  
> 基线：AECC 产品定位与总体架构 Draft 1.2（已合并 main）。  
> 目标：在不改动现有产品运行行为的前提下，形成可实施、可验证的 AECC Core 领域与持久化设计。

## 1. 基线索引

- Core 设计包：PR #16，合并提交 `a815bd904464568857cf8646dee57959a2159946`。
- 全产品研发计划：[`PRODUCT-DEVELOPMENT-PLAN.md`](../PRODUCT-DEVELOPMENT-PLAN.md)，Frozen Baseline 1.0。
- MVP 实施计划：[`MVP-DETAILED-PLAN.md`](../MVP-DETAILED-PLAN.md)，Frozen Baseline 1.0。
- 产品需求：[`PRODUCT-REQUIREMENTS-BASELINE.md`](../PRODUCT-REQUIREMENTS-BASELINE.md)，AECC-PRB-1.0。

## 2. 本阶段设计范围

本阶段一次授权、连续推进、分阶段验收，覆盖：
1. 核心领域对象、关系、权威所有权和迁移边界；
2. Goal/Requirement/Task/Run/Workspace/Grant 等生命周期；
3. Application Commands、Domain Events、Queries 和 Provider/Runtime Adapter 契约；
4. 聚合边界、事务、幂等、并发、Outbox/Inbox 和恢复；
5. SQLite 逻辑持久化模型、索引、约束、迁移和备份；
6. 当前 AECC 代码/文件存储到目标领域模型的兼容映射；
7. 正常、异常、安全、恢复、多 Provider/Runtime 的端到端验收方案。

本阶段不包含产品代码实现、SQLite 实际迁移、桌面 UI 开发、Remote Runtime 部署、Provider 写权限扩大或自动合并授权。

## 3. 设计文档导航

| 文档 | 解决的问题 | 当前状态 |
|---|---|---|
| [总体架构设计](AECC-OVERALL-ARCHITECTURE.md) | 产品定位、系统分层、Provider/Runtime、AI 组织、知识和客户端方向 | Draft 1.2，已进入 main |
| [核心领域模型](AECC-CORE-DOMAIN-MODEL.md) | 领域上下文、对象、关系、所有权、聚合和迁移 | Draft 0.1.1，评审中 |
| [生命周期与状态机](AECC-CORE-LIFECYCLES-AND-STATE-MACHINES.md) | 状态维度、合法迁移、守卫、终态和未知状态 | Draft 0.1 |
| [命令与事件模型](AECC-CORE-COMMANDS-AND-EVENTS.md) | 命令、事件、查询、授权、Adapter、幂等和错误语义 | Draft 0.1 |
| [聚合与事务设计](AECC-CORE-AGGREGATES-AND-TRANSACTIONS.md) | 聚合边界、事务一致性、Outbox/Inbox、Lease、Saga 和恢复 | Draft 0.1 |
| [SQLite 持久化设计](AECC-CORE-PERSISTENCE-AND-SQLITE-DESIGN.md) | 逻辑表、约束、索引、JSON 边界、Migration、备份和容量验证 | Draft 0.1 |
| [当前实现映射](AECC-CURRENT-IMPLEMENTATION-MAPPING.md) | 现有代码/JSON/Adapter 到目标模型的真实映射 | Draft 0.1（静态源码检查） |
| [端到端验证方案](AECC-CORE-END-TO-END-VALIDATION.md) | 多目标、动态需求、AI Team、Provider、Runtime、安全、知识、恢复 | Draft 0.1 |

## 5. 核心领域决策

### 3.1 目标与进度

- Vision 表达长期产品方向。
- Goal 表达可逐步细化的预期结果。
- Goal 使用 goal_kind 区分 Strategic、Stage、Capability、Milestone、Operational；Stage 是带进入/退出条件的 Goal 类型，不另建重复 Stage 聚合。
- 一个 Project 可同时推进多个 Stage Goal；顺序与阻塞通过显式依赖表达，不默认所有阶段串行。
- Goal maturity 与 execution status 分离；阶段进度从子目标、Task、验收条件和 Evidence 汇总，不由 Agent 任意填写百分比。
- Requirement 表达可验证约束；默认以项目指定权威源为准，AECC 保存引用/快照；仅明确配置 AECC 为权威源时才管理原生正文。

### 3.2 计划与执行

- Backlog Reference 是外部候选工作；AECC Task 是跨 Task 规划/协调/验收单元。
- Task 是长期工作身份；Run 是一次执行尝试；重试创建新 Run。
- ExecutionPlan 在派发前冻结版本、Workspace、Runtime、Provider、Agent Profile、Grant、Context、预算和验收条件。
- PR 合并、CI 通过、Task Completed、Requirement Verified、Goal Achieved、User Accepted 分别表达。

### 3.3 AI 组织与 Provider

- Bot、Role、Team Template 是可复用定义；Team Instance、Worker 是运行实例。
- Worker 是责任/委派单元，不是 OS 进程；Agent 是 Provider 侧执行主体，通过 WorkerAgentAssignment 关联。
- Session 是 Provider 原生会话；Run 是 AECC 执行尝试，通过 SessionRunLink 显式关联，允许非交互 Run 和多 Session 协作。
- Codex/Claude 的能力差异由 Provider Adapter 和 Capability Snapshot 表达，不伪造能力等价。

### 3.4 权限与数据所有权

- Decision（业务选择）、Intervention（用户介入事项）、Approval/Grant（操作授权）是不同对象。
- 子 Worker/Agent/Runtime 权限不能超过上级 Grant。
- Requirement、Backlog、ADR 等可变资料按 Project + artifact type 配置唯一权威源。
- Git/GitHub、MAEF、Provider、Runtime 保留各自事实权威；AECC 保存关联、必要快照、状态观察和编排事实。
- MAEF 负责单 Task 工程工作流与恢复证据；AECC 负责跨 Task 目标、规划、编排和验收。

## 4. 首期技术基线建议

- 模块化单体，不提前拆微服务。
- macOS 桌面优先；本地 AECC Core 管理本地数据。
- 首期单写入协调器 + SQLite；Remote Runtime 通过认证协议访问 Core，不直接连接数据库文件。
- State + Append-only Domain Event + Transactional Outbox；不做全量 Event Sourcing。
- Provider/Runtime/GitHub/MAEF 外部动作在本地事务外执行，使用幂等键和 Reconciliation。
- 旧 JSON 文件先备份、映射、影子双读和对账；不直接删除或一次性切换。
- SQLite 的 WAL/同步参数和性能边界必须在目标 macOS/驱动上实测，不把建议参数当成已验证结果。

## 5. 设计阶段验收门禁

| Gate | 验收内容 | 不通过时 |
|---|---|---|
| G1 Domain | 对象定义、关系、Source-of-Truth、MAEF 边界无歧义 | 修订 Domain Model |
| G2 Lifecycle | 状态维度分离、合法迁移、Unknown/Recovery/终态完整 | 修订 State Machines |
| G3 Commands | 命令/事件/查询/Adapter、授权和幂等契约完整 | 修订 Commands & Events |
| G4 Consistency | 聚合边界、事务、并发、Outbox/Lease/恢复一致 | 修订 Aggregates |
| G5 Persistence | Schema 覆盖领域模型、约束/索引/迁移/备份完整 | 修订 SQLite Design |
| G6 Compatibility | 当前真实代码和持久化映射完整，未知项明确 | 补充只读源码/数据盘点 |
| G7 E2E | 正常、动态变更、多 Agent/Provider/Runtime、安全、恢复场景覆盖 | 补充验收场景 |
| G8 Independent Review | 跨文档一致性、可实施性和无重大架构阻断 | 修复并重新评审 |

每个 Gate 通过后自动进入下一阶段，不因普通设计问题等待用户确认。涉及产品方向、MAEF 职责边界、权限扩大、破坏性迁移或重大不可逆决策时暂停提交用户选择。

## 6. 关键跨文档一致性约束

- Canonical state token 必须一致；展示标签可以本地化，但持久化值统一。
- Stage 必须作为 Goal kind，不得在某文档另建冲突的 Stage 状态机。
- Grant 使用次数通过 GrantUsage 记录；可重复授权不能因单次使用整体失效。
- TaskEngineeringLink 只表达 AECC Task 与 MAEF Task 的关联，不复制 MAEF 状态。
- SessionRunLink 和 WorkerAgentAssignment 是显式关联，不从时间/名称推断。
- SQLite Projection 不得成为权威状态；所有投影可重建。
- External Outcome Unknown 时先 Reconciliation，不盲目重试。
- 设计文件中的目标能力不得写成当前已实现能力。

## 7. 当前阶段状态

- 已完成领域模型、状态机、命令事件、聚合事务、SQLite 逻辑模型、现状映射、E2E 验收场景和一致性审查记录。
- 设计文件均为 Draft；尚未通过独立维护者评审，也没有执行 SQL、数据库迁移或真实 Provider/Runtime E2E。
- 当前 CI 和最终 PR head 状态以 PR #16 实时结果为准。

## 8. 后续产品研发计划

- [AECC 全产品研发计划](../PRODUCT-DEVELOPMENT-PLAN.md)：P0–P8 完整阶段路线、里程碑、依赖、并行泳道、质量门禁和风险决策。
- [AECC Desktop MVP 详细实施计划](../MVP-DETAILED-PLAN.md)：MVP-0 至 MVP-8 详细工作包、验收条件、Provider 策略、权限边界和发布门禁。
- 历史 Web V0.1 仍由 [MVP.md](../MVP.md) 保存，不与新桌面 MVP 混淆。

## 9. 设计阶段完成后的交付

- 一套统一领域模型与状态/命令/事件契约；
- 聚合/事务/并发/恢复约束；
- SQLite 逻辑 Schema 和 migration 计划；
- 现有系统兼容映射与无损迁移门禁；
- 可执行端到端测试目录；
- 独立评审报告、未决事项和下一阶段实施计划。

设计完成不自动授权产品代码实施或数据迁移；下一阶段须形成明确实施范围与风险清单。
