# AECC Core 端到端验证与设计验收方案

> 版本：Core E2E Validation Draft 0.1  
> 状态：验证设计；不是测试执行报告，也不代表产品功能已实现。  
> 目的：为领域模型、状态机、命令事件、持久化和兼容迁移建立可执行验收标准。

## 1. 验证目标

验证 AECC 是否能可靠表达并追踪完整的愿景驱动研发闭环：

用户 Vision → 多层 Goal → Requirement/Backlog 引用 → AECC Task → Team/Worker → Workspace/Runtime/Provider → ExecutionPlan/Run → Review/Test/Evidence → 用户决策/验收 → Knowledge/Document → Goal Progress。

同时验证：
- 多个 Goal 可并行探索、细化和实施；
- 动态新增需求不会破坏既有计划和历史；
- Codex / Claude Provider 差异被 Adapter 隔离；
- Local / Remote Runtime 通过统一协议接入；
- 用户可识别进度、阻塞、风险、待介入事项和数据新鲜度；
- 任何自动化执行均遵守分级授权和权限上限；
- AECC 与 MAEF、GitHub、Git、CI 的数据权威边界不冲突。

## 2. 验证层级

| 层级 | 验证内容 | 证据 |
|---|---|---|
| L0 Domain Unit | 状态迁移、聚合不变量、版本和关系约束 | 单元测试、迁移拒绝用例 |
| L1 Application | 命令处理、授权、幂等、事件和 Outbox | Application Service 测试 |
| L2 Persistence | SQLite FK/unique/check、事务回滚、migration | Repository Integration Tests |
| L3 Adapter Contract | Codex/Claude/Runtime/GitHub/MAEF Adapter 合约 | Contract Tests、录制/脱敏 fixture |
| L4 Workflow | Goal→Task→Run→Evidence→Acceptance | Workflow Integration Tests |
| L5 Recovery/Security | 崩溃、断连、权限撤销、未知结果、Workspace 隔离 | 故障注入、恢复演练、安全测试 |
| L6 UX Acceptance | Goal Tree、进度、介入中心、Run Timeline、知识追溯 | 桌面端 E2E、可访问性和可用性检查 |

测试 Fixture 必须标记 simulated；不能把模拟 Provider 事件或假 CI 当成真实端到端证据。

## 3. 核心端到端场景

### E2E-01：从愿景建立多层目标树

Given：新 Project 已注册并关联仓库。  
When：用户创建 Vision，建立战略 Goal、多个阶段 Goal 和能力子 Goal。  
Then：
- 每个 Goal 有唯一父节点，父子图无环；
- Goal 的 Maturity 与 Execution Status 分离；
- Goal Version 可追溯；
- 同一项目可保留一个当前批准主目标树及探索性候选；
- Goal Tree Query 可显示节点、来源、最近事件和成熟度。

### E2E-02：多个目标并行细化

Given：同一 Vision 下至少三个 Goal。  
When：Goal A 处于 Exploring、Goal B 处于 Refining、Goal C 处于 Active。  
Then：
- 三者可以并行存在，不要求全项目处于单一阶段；
- 父子关系和跨目标依赖分开呈现；
- A/B 的需求讨论不会覆盖 C 的 ExecutionPlan；
- Goal 进度视图区分未知、探索中、实施中、阻塞和已验证完成。

### E2E-03：动态新增需求和变更影响分析

Given：Goal B 已有已批准 Requirement 和正在执行的 Task。  
When：用户追加新需求，AI 提出 Change Proposal。  
Then：
- 新需求先建立来源和版本，不静默修改已批准基线；
- 生成影响分析，识别受影响 Goal、Requirement、Task、ExecutionPlan；
- 已开始 Run 保留原始快照；
- 用户 Decision 与操作 Approval 分离；
- 被接受的变更通过权威 Source-of-Truth Adapter 写回并回读确认；
- 写回结果未知时进入对账，不报告成功。

### E2E-04：Backlog 到 AECC Task

Given：GitHub Issue 或项目仓库 Backlog 是权威源。  
When：用户选择一个 Backlog Reference 并规划成 AECC Task。  
Then：
- AECC 保留 External Reference、source version 和 observed_at；
- AECC Task 有自己的目标、范围、DoD 和验收条件；
- 不创建第二份可写 Backlog 权威对象；
- 外部 Issue 关闭不自动将 AECC Task 标记 Completed。

### E2E-05：MAEF 单 Task 工程协作边界

Given：AECC Task 关联一个 MAEF Task Reference。  
When：AECC 请求 MAEF Recovery 并读取证据。  
Then：
- MAEF Task 的 ID 使用 MAEF instance/project namespace；
- AECC 只读取并关联 MAEF 恢复结果；
- MAEF unavailable/incompatible/unknown 不被映射为 Completed；
- AECC 不绕过 MAEF 自行改写其单 Task Progress/Lease/Fencing；
- AECC Task 与 MAEF Task 的状态分别展示。

### E2E-06：AI Team 与 Worker/Agent 关系

Given：一个 Task 绑定 Team Template Version。  
When：实例化 Team，创建多个 Worker，分别委派给 Codex/Claude Agent。  
Then：
- Team Instance 保存 Template/Member 配置快照；
- Worker 表示责任而非 OS 进程；
- Agent 表示 Provider 执行主体；
- Worker 可等待 Agent、由多个 Agent 协作或转人工；
- WorkerAgentAssignment 记录参与角色和生命周期；
- Reviewer 与作者的独立性按 Review Policy 验证。

### E2E-07：Local Workspace 安全创建与并发

Given：两个 Task 需要同一 Repository 的独立工作目录。  
When：分别申请 Workspace 和 Write Lease。  
Then：
- 两个 Workspace Repository 使用隔离的 Git Worktree/检出；
- Workspace 路径与 Repository identity 分别记录；
- 同一 Workspace 不允许冲突 Write Lease；
- Lease 带 generation/fencing token；
- 过期 Lease 进入 RecoveryRequired，不能直接释放；
- 进程/未提交/未推送状态检查后才能释放。

### E2E-08：Codex / Claude Provider 适配

Given：相同 Agent Profile 的逻辑任务可选择两个 Provider。  
When：通过 Provider Adapter 创建和观察 Run。  
Then：
- Provider 原生 Session ID 和事件被保留为外部引用；
- AECC Run 状态由统一生命周期表达；
- Provider 特有字段保留在版本化 Adapter Payload；
- 一个 Run 可关联多个 Session；
- 不支持的能力显式报告，不伪造能力等价；
- 真实 Codex 与 Claude 测试分别标记 Provider/版本/Runtime。

### E2E-09：Remote Runtime 断连和恢复

Given：Run 被派发到 Remote Runtime。  
When：Runtime 在派发后断连，AECC 无法确定 Provider 是否接受。  
Then：
- Run 进入 Unknown/ReconciliationRequired；
- 不因超时直接创建第二次执行；
- Runtime 恢复后通过 external ID/idempotency key 对账；
- 结果未知时向用户创建 Intervention；
- Runtime 无法访问 AECC 时按租约和命令有效期拒绝过期写操作。

### E2E-10：分级授权与撤销

Given：用户为特定 Task 授予只读或有限写入 Grant。  
When：Worker 请求超出范围的命令，或 Grant 在执行期间被撤销。  
Then：
- 超范围命令在执行前被拒绝并记录 Audit；
- 子 Worker/Agent 无法扩大权限；
- Grant 的主体、资源、用途、有效期和策略版本完整；
- 撤销后新命令被拒绝；
- 已经开始的操作按明确中止策略处理并记录真实结果；
- Approval Granted 不被当成 Run Succeeded。

### E2E-11：Run、Review、Evidence 与 Task 验收

Given：一个 Task 通过 Codex Run 完成实现。  
When：执行测试、独立 Review、CI 和用户验收。  
Then：
- 每次 Run 保留 ExecutionPlan、Base SHA、Profile、Grant Snapshot；
- 测试/Review/CI Artifact 绑定 commit/tree/Task Version；
- Evidence 明确验证者、来源和结论；
- Review 不通过时 Task 回到 InProgress，旧 Run 不覆盖；
- PR 合并、CI Pass、Task Completed、Requirement Verified、Goal Achieved 分别记录。

### E2E-12：知识资产沉淀与检索

Given：项目形成架构方案、ADR、流程图、测试报告、根因分析和验收报告。  
When：Document 发布并提取 Knowledge Article。  
Then：
- 文档正文权威源和版本明确；
- Knowledge Article 可追溯到原文和 Evidence；
- 冲突/过期知识不会被无标记地当成当前事实；
- 用户可从 Goal/Task/Run 回溯相关资料；
- Agent Context Package 仅按权限和来源状态检索。

### E2E-13：资源用量与预算可信性

Given：Provider 返回部分或累计 Token Usage。  
When：AECC 汇总 Project/Task/Run 资源。  
Then：
- usage scope（增量/累计快照）明确；
- 重复快照不重复累计；
- missing/stale/simulated/unknown 明确展示；
- 未有可靠价格数据时不推算费用；
- planned budget 不冒充硬限制；
- 超预算的阻止行为必须由已验证的 Runtime/Provider enforcement 支持。

### E2E-14：SQLite 崩溃恢复与迁移回滚

Given：SQLite 有未完成 Outbox、Active Run 和 Workspace Lease。  
When：AECC 在事务提交、外部派发、回写前后分别崩溃。  
Then：
- 事务内 State/Event/Outbox 保持原子；
- 重启恢复 Outbox 时不重复执行副作用；
- Active Run 状态通过 Provider/Runtime 对账；
- 过期 Lease 不直接回收 Workspace；
- 数据库备份和 Artifact manifest 可恢复；
- Migration 中断后可重试/恢复，不丢失源 JSON。

## 4. 故障注入矩阵

| 故障 | 预期行为 | 禁止行为 |
|---|---|---|
| 同一命令重复提交 | 返回原命令结果 | 创建第二个 Run |
| 同 Idempotency Key 不同载荷 | 拒绝冲突 | 覆盖原记录 |
| 聚合 expected_version 过期 | StaleVersion | 静默覆盖 |
| Outbox 发送后进程崩溃 | 先对账，再确认/重投 | 无条件重发 |
| Provider 超时且结果未知 | Unknown/ReconciliationRequired | 标记 Failed 后盲目重试 |
| Runtime 离线 | 保留最后观察时间，状态变 stale | 将未知状态显示为正常 |
| Grant 撤销 | 拒绝新命令，执行中按策略停止/收敛 | 继续扩大权限 |
| Workspace Lease 过期 | RecoveryRequired + 核验 | 自动删除目录 |
| Artifact 丢失/Hash 不匹配 | Evidence Disputed/Expired | 保留 Verified 假象 |
| SQLite 磁盘满 | 事务失败、保留可恢复状态、用户告警 | 报告成功 |
| 迁移导入重复运行 | 幂等 no-op/差异报告 | 重复导入 |
| Source-of-Truth 外部版本冲突 | 拒绝写回并提示重新评估 | 覆盖用户新版本 |

## 5. 设计验收矩阵

| 设计阶段 | 必须交付 | 验收方式 |
|---|---|---|
| Domain Model | 对象、关系、权威所有权、聚合 | 领域一致性 Review |
| Lifecycle | 状态维度、迁移、终态、守卫 | 状态转换矩阵和测试案例 |
| Commands & Events | 命令、事件、查询、Adapter 契约 | 命令事件目录完整性 |
| Aggregates & Transactions | 聚合边界、事务、并发、Outbox/Inbox | 不变量和故障场景 Review |
| Persistence | SQLite 逻辑 Schema、约束、索引、Migration | Schema Review / migration dry-run 设计 |
| Compatibility | 当前代码/数据映射、ACL、分阶段迁移 | 字段映射和数据对账策略 |
| E2E | 业务闭环、Provider、Runtime、安全、恢复 | 端到端场景与验收证据 |

## 6. 设计阶段退出条件

设计阶段可以结束的条件：
1. 所有设计文档互相引用且对象名称、状态和所有权一致；
2. 核心不变量可映射到具体命令和数据库约束；
3. 当前代码到目标模型映射完整，Unknown 和未实现项明确；
4. SQLite Schema 与 Migration 策略满足幂等、备份、恢复和审计；
5. E2E 场景覆盖正常、异常、权限、恢复和多 Provider/Runtime；
6. 独立评审无未解决的架构阻断；
7. 所有仍需用户决策的事项形成明确决策记录；
8. 明确下一阶段实施范围、风险和单独授权点。

## 7. 非目标

本方案不代表：
- 已实现 Codex/Claude 双 Provider 的完整自主执行；
- 已实现 Remote Runtime、macOS 原生桌面或 ChatGPT Desktop 集成；
- 已实现 SQLite 或完成 JSON 数据迁移；
- 已授权写入项目仓库、自动合并 PR、修改分支保护或扩大执行权限；
- 测试场景已在真实 Provider/Runtime 上运行。

设计验收通过后，另行形成实施计划和风险清单；实施仍遵守用户授权边界。
