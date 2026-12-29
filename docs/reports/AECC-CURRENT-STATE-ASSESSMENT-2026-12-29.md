# AECC 当前状态与架构差距评估

- 评估日期：2026-12-29
- 仓库：zwdjoin/aecc
- 基线分支：main
- 基线提交：`f9c6499fa6265d83a9e9f1ba5eb4e2985a9ee774`
- 需求基线：AECC-PRB-1.0（Frozen）
- 范围：只读静态评估；未修改产品代码、需求基线或 MAEF 账本，未重新运行测试。

## 1. 执行摘要

AECC 已经具备相当完整的核心领域模型和管理界面。本阶段不应重新设计或重复实现 Task、Run、Task Dependency、Evidence Registry、Acceptance Engine 等已存在能力。

当前关键差距是：已实现的领域能力尚未全部接入默认产品启动路径，也尚未连接成真实、受控、可恢复的 AI 研发执行闭环。首个可用版本应优先解决 Core 生产集成、可信身份与授权、真实 Codex 执行、Workspace 物理安全、证据验收和恢复能力。

本报告是基于指定 main 提交的静态代码评估，不等同于功能验收或测试通过证明。

## 2. 已有能力盘点

### 2.1 核心领域

已存在的主要领域能力：

- Project / Repository
- Vision / Goal / Goal Version / Goal Dependency
- Requirement Reference
- Task / Task Version / Task Dependency
- ExecutionPlan / Run / RunAttempt
- Domain Event
- Evidence Registry
- Acceptance Engine
- Human Intervention
- Workspace 生命周期状态和 Lease

因此：
- 不新增与 AECC Task 重复的 Work Item 聚合。
- 不重建 Task、Run、Dependency、Evidence 或 Acceptance 的基础模型。
- AECC Task 负责跨 Task 的规划、依赖、分配和项目协调。
- MAEF Task 负责单个工程任务的流程、进度账本和恢复证据。
- Run 表示一次实际执行尝试。
- GitHub Issue 等外部对象按 Source-of-Truth Policy 管理，不与 AECC Task 混为一谈。

### 2.2 已有界面

已存在 Goal / Task Tree、Task / Run、Human Intervention、Evidence、Workspace 状态、资源统计、MAEF 恢复和受控委派等页面或组件。

但有界面不代表完整业务闭环。例如 TaskRunBoard 当前以读取和展示为主，不能视为已具备完整的创建、规划、启动、取消、恢复和验收体验。

### 2.3 当前实现状态矩阵

| 能力 | 状态 | 说明 |
|---|---|---|
| Vision / Goal / Goal Version | 已实现 | 领域模型与持久化已存在 |
| Goal / Task Dependency | 已实现 | 有依赖和防环设计 |
| Requirement Reference | 已实现 | 外部需求引用基础已存在 |
| Task / Task Version | 已实现 | 不可变版本及状态管理 |
| ExecutionPlan / Run / RunAttempt | 已实现 | 执行记录基础已存在 |
| Evidence Registry | 已实现 | 证据关联和记录基础 |
| Acceptance Engine | 已实现 | 有验收逻辑基础 |
| Human Intervention | 已实现 | 介入记录与处理能力 |
| Workspace Lifecycle / Lease | 部分实现 | 数据层状态和租约，不等于 OS 级隔离 |
| Git Worktree 身份检查 | 部分实现 | 身份识别不等于自动创建、回收和写入 fencing |
| Core 默认启动集成 | 缺口 | 默认 createApp 路径尚未完整注入 Planning API 依赖 |
| 生产身份解析与授权 | 部分实现 | 有身份/授权契约，生产可信身份链未闭合 |
| Provider Contract | 缺口 | 缺统一且经过真实执行验证的 Provider 接口 |
| Codex Run 执行连接 | 缺口 | 现有观测/旧委派不等于新 Run 的真实执行闭环 |
| Claude Provider | 未完成 | 不应将 Agent 平台登记视为可执行能力 |
| Local Runtime 管理 | 未完成 | 缺完整健康、启动、停止、心跳和对账 |
| Worktree 自动生命周期 | 未完成 | 缺真实创建、复用、释放与成果保护闭环 |
| OS Process / 文件写入 fencing | 未完成 | 数据库 Lease 不能阻止旧进程继续写文件 |
| 动态规划与 Change Proposal | 未完成 | 缺需求变化的影响分析和决策闭环 |
| AI Workforce | 未完成 | Bot / Role / Team 尚未形成最小可用产品能力 |
| 证据驱动多维进度 | 部分实现 | 需区分成熟度、实施、验证和正式验收 |
| Project Knowledge | 部分/未完成 | 尚未形成完整的版本、权威性、关联和检索产品能力 |
| macOS Desktop | 未完成 | Tauri / Sidecar 正式交付尚未完成 |
| Remote Runtime | 未来能力 | 不应阻塞首个本地可用版本 |

## 3. 四项关键架构缺口

### 3.1 Core 未接入默认产品启动路径

当前代码中 `server/app.ts` 仅在传入 `options.planningApi` 时挂载 Planning API，而默认 `server/index.ts` 使用 `createApp()`。需要实现明确的生产 Bootstrap：数据库路径、迁移、Repository、Application Services、可信 Principal Resolver、Authorization Policy 和 API 注入。

禁止以测试身份、默认管理员或无条件信任本地请求来绕过身份设计。

### 3.2 Run 尚未连接真实 Provider 执行

已有 ExecutionPlan、Run、RunAttempt、状态机和 Reconciliation 基础，但这不代表会启动 Codex/Claude。必须实现 Provider Capability Contract、启动/附着、事件流、取消、结果采集、版本兼容和可信状态观察。无真实证据时必须保持 Unknown，不得推断完成或 Token 用量。

### 3.3 Workspace 只有部分数据层安全

Workspace 状态、Lease 和 generation fencing 不能自动阻止已过期 Agent 进程继续写文件。真实执行前必须验证 Worktree 创建/复用、路径 containment、进程身份、终止确认、写入隔离、未提交成果保护和 Release Inspector。

### 3.4 身份与授权未形成生产闭环

需要确定本地 HumanUser、LocalRuntime、Agent、Service 的可信身份来源和权限映射；实现 Grant 生命周期、授权继承、撤销、执行前检查和高风险操作确认。首发先做最小本地可信方案，不提前引入复杂云端多用户体系。

## 4. 产品需求覆盖判断

| PRD | 当前判断 | 主要缺口 |
|---|---|---|
| PRD-001 愿景驱动 | 基础已实现 | 全链路追溯 |
| PRD-002 渐进细化 | 部分实现 | AI 目标细化 |
| PRD-003 多目标并行 | 部分实现 | 调度和依赖执行 |
| PRD-004 动态需求 | 缺失 | Change Proposal / Decision |
| PRD-005 权威源唯一 | 部分实现 | Source-of-Truth Policy 落地 |
| PRD-006 AECC / MAEF 边界 | 基础已实现 | 工程链接闭环 |
| PRD-007 Provider 可替换 | 缺失 | 真实 Provider Contract |
| PRD-008 AI 组织 | 缺失 | Bot / Role / Team |
| PRD-009 Workspace 隔离 | 部分实现 | OS 级执行隔离 |
| PRD-010 研发闭环 | 部分实现 | 真实执行、验证和回写 |
| PRD-011 持续与恢复 | 部分实现 | 进程重启及 Provider 对账 |
| PRD-012 用户控制 | 部分实现 | Grant / Approval |
| PRD-013 证据驱动进度 | 部分实现 | 多维进度和证据追溯 |
| PRD-014 知识资产 | 部分实现 | 生命周期和检索 |
| PRD-015 桌面优先 | 未完成 | macOS Desktop |
| PRD-016 远程扩展 | 架构预留 | Remote Runtime，首发不要求 |

以上为静态评估，不构成正式需求验收。

## 5. 规划调整

取消重复建设：
- 不新增重复的 Work Item 聚合。
- 不重建 Task、Run、Dependency、Evidence、Acceptance。
- 不为已有领域模型重复创建平行状态机或 Repository。

保留并优先建设：
- Core 生产 Bootstrap 与身份授权。
- Provider Contract 与真实 Codex 执行。
- Local Runtime。
- Workspace 物理安全。
- Run 事件、取消、恢复和对账。
- 动态规划与用户决策。
- 最小 AI Workforce。
- 证据驱动进度与项目知识。
- macOS Desktop。

## 6. 研发原则

1. 复用当前 main 已有领域模型、API、迁移、测试和界面。
2. 先查代码和测试再新增实现，禁止仅根据文档推断缺失。
3. AECC 管理跨 Task 规划与调度；MAEF 管理单 Task 工程流程和恢复证据。
4. 未获得真实 Provider 事件和结果证据时不得标记 Run 成功。
5. SQLite Lease 不得被描述为 OS 级文件写入隔离。
6. 所有高风险操作必须经过可信授权。
7. 首个可用版本优先本地单用户、单机运行，远程、多用户和云端编排后置。
8. 保留旧数据、历史文档、迁移和回滚能力。
9. 以真实端到端场景验收，不以页面数量、表数量或单元测试数量替代产品可用性。

## 7. 结论

AECC 已完成核心领域模型的重要基础建设，下一阶段应从“补充管理模型”转向“打通可控执行闭环”。首个可用版本应让用户能够创建目标和 Task、制定计划、授权执行、在隔离工作区运行真实 Codex、查看过程、取消或恢复、审查成果、验证证据并完成验收。

后续研发入口和验收标准见：
- [首个可用版本研发计划](../AECC-FIRST-USABLE-VERSION-PLAN.md)
- [首个可用版本 Backlog](../AECC-FIRST-USABLE-VERSION-BACKLOG.md)
