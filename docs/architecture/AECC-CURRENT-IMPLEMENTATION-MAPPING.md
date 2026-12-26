# AECC 当前实现与 Core 领域模型映射

> 版本：Current Implementation Mapping Draft 0.1  
> 基线：PR #16 所基于的 main 产品代码；通过只读源码检查建立。  
> 状态：现状盘点与迁移建议，不代表已实现目标领域模型。  
> 检查范围：server/、src/、tests/、package.json、docs/MVP.md。

## 1. 结论摘要

AECC 当前是已具备实际产品功能的 TypeScript/React/Express 应用，V0.1 以 GitHub 多项目只读看板、Agent Registry、Codex 运行状态观测、受控 Codex CLI 委派、MAEF Recovery 查询和资源历史为主。

当前持久化主要是本地 JSON 文件与进程内缓存，不是 SQLite。当前产品形态是 Web UI + 本地 Node 服务，不应误称为已完成 macOS 原生桌面应用。桌面端第一目标、Remote Runtime、多 Provider 自主研发闭环属于已确定的产品方向，尚不能从当前代码推断为已实现。

本次只读检查确认的主要文件：
- server/registry.ts：Project Registry、WorkspaceBindings。
- server/agent-registry.ts：Agent Registry。
- server/delegation.ts：DelegationManager、预览/确认/执行、JSON 记录和重启恢复状态。
- server/codex-adapter.ts：Codex App Server 状态观察。
- server/codex-cli.ts：Codex CLI JSONL 安全元数据快照。
- server/resources.ts：资源/Token 使用历史 JSON 存储。
- server/maef/adapter.ts：MAEF Recovery 只读适配器。
- server/github.ts：GitHub Issue/PR/CI/里程碑快照与缓存。
- server/execution-policy.ts：Codex 沙箱约束和 containment preflight。
- server/app.ts：服务组装、API 和适配器连接。
- src/DelegationCenter.tsx、src/ResourceCenter.tsx：当前 UI 主要功能。

## 2. 现有能力与目标领域映射

| 当前模块/文件 | 已观察到的真实职责 | 目标领域映射 | 迁移判断 |
|---|---|---|---|
| Registry / projects.json | Project id、name、GitHub owner/repository、status/priority label mapping | Project、ProjectRepository、Source-of-Truth Policy | 可迁移；保留原 project ID 和 repo identity |
| WorkspaceBindings / workspaces.json | Project → repository + local root path | Workspace 候选配置、WorkspaceRepository Binding | 仅是路径绑定，不足以认定为完整 Workspace、Lease 或隔离环境 |
| AgentRegistry / agents.json | Agent id/name/platform/sessionReference/model/runtimeEnvironment/capabilities/project bindings/MAEF Task IDs | Provider Reference、Agent Profile Metadata、Agent/Project Binding、External Reference | 当前 Agent Record 混合定义与运行引用；迁移时拆分，先保留旧 ID |
| CodexAdapter | 对显式 allowlisted Codex Session 进行状态轮询/观察 | Provider Adapter、Provider Capability/Observation、Session Reference | 当前主要是 Codex；不等同于完整 Agent/Run 生命周期 |
| CodexCliAdapter | 消费显式管道中的 Codex CLI JSONL，只保留线程/Turn/用量安全元数据 | Provider Event、Session、Run Observation、Usage Observation | 保留来源、CLI 版本、事件顺序；不能从单个 CLI Snapshot 推断完整 Run |
| DelegationManager | 预览、显式确认、受限启动、执行状态和 digests、原子 JSON 记录、重启后 Unknown/Expired 处理 | Execution Request、ExecutionPlan Candidate、Run Candidate、Approval/Grant Evidence、Artifact/Observation | 最重要的迁移对象；先建立兼容层，严格保留权限与 containment fail-closed 行为 |
| execution-policy.ts | 固定只读文件系统/网络策略、禁用多 Agent/browser/computer use，并用 preflight 验证 containment | Policy Version、Grant Constraints、Runtime Security Capability | 不能把当前只读授权扩大为自动写入；策略原文和测试证据保留 |
| ResourceStore / resources.json | Session 累计用量观测、来源、时间、数据类型、归因、去重和历史 | Usage Record、Provider Observation、Resource Budget（预算尚非等价实现） | 保留真实/模拟/未知区分、累计快照语义和历史 |
| MaefAdapter | 在允许的 workspace 内调用 MAEF CLI 的只读 recovery 查询，记录版本/退出码/诊断 | MAEF External Reference、Recovery Evidence、Single-Task Engineering Context | AECC 只协调跨 Task；MAEF 仍拥有单 Task 工程工作流与恢复语义 |
| GitHub adapter | 只读抓取 Issue/PR/CI/Milestone，分页、缓存、错误和新鲜度 | External Reference、External Observation、Project Activity Projection | GitHub 保留权威；AECC 不复制成可写 Issue/PR 数据库 |
| API / React UI | Project Dashboard、Delegation Center、Resource Center | Project Overview、Intervention/Run Timeline、Usage Projection | 当前 UI 是功能基础，不是目标桌面产品完整 IA |

## 3. 当前持久化事实

| 文件/机制 | 存储形态 | 当前语义 | 风险/限制 |
|---|---|---|---|
| projects.json | 本地 data directory | Project 注册及标签映射 | 无数据库级 FK/事务/版本历史 |
| workspaces.json | 本地 data directory | Project 本地仓库目录绑定 | 没有 Workspace 生命周期、Lease、fencing |
| agents.json | 本地 data directory | Agent 配置与项目/MAEF Task 绑定 | 定义、Session 引用和执行主体混合 |
| delegations.json | 本地 data directory | Delegation 记录和状态 | 单文件容量限制、JSON Schema Version 1；记录最多 1000 |
| delegation snapshots | 本地目录 | 受限安全快照/执行证据 | 应保留哈希、权限和路径保护规则 |
| resources.json | 本地 data directory | schemaVersion 1 的资源历史和 observations | 文件上限 16 MiB、history/observations 上限 10000 |
| GitHub cache | 进程内存 | TTL 快照与错误新鲜度 | 进程重启丢失；来源仍是 GitHub |
| Codex runtime state | 进程内存/Session references | 状态轮询、allowlist 和 TTL | 不是持久化 Session 或 Run Source of Truth |

JSON 文件采用临时文件后 rename、串行队列等方式，已具备一定原子替换和单进程写保护。迁移时不能将其简单视为无效临时数据，也不能在 SQLite 切换时丢弃历史。

## 4. MAEF 边界

当前 MaefAdapter 提供只读 Recovery 查询，AECC 的 Agent Binding 可带 MAEF Task IDs。目标模型中：
- AECC Task 是跨 Task 规划、协调、委派和验收对象。
- MAEF Task 是单 Task 工程工作流和恢复证据的权威对象。
- 使用 ExternalReference(source=MAEF, object_type=Task) 和 TaskEngineeringLink（逻辑关联）表达二者关系。
- AECC 不复制 MAEF 的内部 Progress Ledger、Lease、Fencing 或单 Task 状态机作为第二套权威数据。
- MAEF 未配置、版本不兼容、Recovery 证据缺失时显示 Unknown/Unavailable，不推断 Task 已完成。
- MAEF Task ID 必须按 Project/Repository/MAEF instance namespace 识别，不能假设全局唯一。

## 5. 当前能力不应被错误提升为目标模型事实

1. Agent Registry 中存在 platform='claude-code' 选项，不代表 Claude Provider Adapter 已完成。
2. Agent 的 sessionReference 不等于 AECC 管理的完整 Session 聚合。
3. Delegation Record 不等于目标 Run：当前权限是 read-only，budgetEnforced=false，且执行能力受固定 Codex CLI 版本和 containment 检查限制。
4. plannedTokenBudget 不代表硬预算执行；Resource History 是 Session 累计用量观测，不是可计费成本或可靠预算控制。
5. WorkspaceBindings 的本地 root 不等于 Workspace 隔离、Lease、Worktree 生命周期或 Remote Runtime。
6. GitHub Snapshot 中 Issue/PR/CI 状态不等于 AECC Task、Requirement Verification 或 Goal Acceptance。
7. MAEF Recovery 查询不代表 AECC 能写入/调度 MAEF Task。
8. 当前 React/Express Web 应用不等于 macOS 原生桌面交付，也不等于 ChatGPT Desktop 集成。
9. 当前无 SQLite 依赖；不能将设计文件中的逻辑表视为已经存在。

## 6. 渐进迁移路线

### M0：现状冻结与备份
- 为 JSON 文件定义 schema inventory、schema version、样本数量、hash、敏感字段分类。
- 备份所有用户数据和 delegation snapshots。
- 生成只读迁移 manifest；不更改现有写路径。

### M1：领域 ACL 与双读影子验证
- 建立旧 JSON → Domain DTO 映射层。
- 将 Agent Record 拆为 Agent Profile/Agent Reference/Project Binding，但旧 API 继续兼容。
- 将 WorkspaceBinding 映射为 Workspace Configuration Candidate，不伪造 Lease。
- 将 DelegationRecord 映射为 Legacy Execution Record；只有满足证据条件时才关联 Run。
- 将 ResourceSample 映射为 Usage Observation，保留 session_cumulative_snapshot 和 dataKind。
- MAEF Recovery 作为 External Reference/Evidence，不复制为 AECC Task 状态。

### M2：SQLite Schema 与幂等导入
- 迁移工具以 source file hash + record ID 建立 Import Ledger。
- 导入必须可重复运行；相同文件 hash/记录不得重复插入。
- 保留原始 JSON 文件和 snapshots，初期只读封存。
- 对每类记录做 count、hash、field-level 和 referential integrity 对账。
- 发现非法/未知字段放入 quarantine report，不静默丢弃。

### M3：读路径切换
- 先对照读取：JSON 旧路径与 SQLite 新路径返回的 Domain DTO 必须一致。
- 选择一个低风险读取页面切换，保留 feature flag 和回退路径。
- 验证项目隔离、来源新鲜度、Unknown 状态和敏感字段脱敏。

### M4：受控写路径切换
- 仅对用户已授权的对象逐类启用 SQLite 写入。
- 使用 Outbox/Idempotency/Optimistic Version。
- 对 Delegation/Grant/Workspace 等安全敏感流程先做专项 threat model 和回归测试。
- 旧 JSON 写路径在明确迁移成功和备份可恢复前不得删除。

### M5：旧格式归档
- 所有数据类别完成对账、备份恢复演练和用户验收后，才将旧文件标记为归档。
- 不以删除旧 JSON 文件作为“迁移完成”条件。
- 记录迁移版本、来源文件 hash、导入时间、记录数和差异处置。

## 7. 必须保留的兼容与安全属性

- Delegation preview/confirm 必须保持显式确认，不能因引入 Goal/Task 自动触发执行。
- 固定 Executor/版本校验、工作区身份校验、Git remote 校验和 containment fail-closed 必须保留。
- permission='read-only'、budgetEnforced=false 等真实限制必须映射为策略/执行记录，不可升级为写权限或硬预算。
- 重启后 process ownership unknown 时不自动重试。
- MAEF CLI 使用固定命令、允许根目录、最小环境变量、输出上限和超时限制。
- Codex Session 只允许显式 allowlist；不采集 Prompt/私有消息正文作为默认遥测。
- Resource 数据保留 real/simulated/unknown、sourceAt/observedAt、stale、terminal 和 attribution ambiguity。
- GitHub 权限和现有只读访问策略不扩大。
- Secret 保留在 Keychain/现有安全配置，不导入数据库普通 JSON 字段。

## 8. 当前代码验证范围与限制

本文件基于 GitHub main 当前源码静态只读检查，未运行本地代码、未访问用户机器上的 .data 实际文件，也未核对运行时数据数量、文件 hash 或真实用户配置。因此：
- 代码结构/字段映射是已观察事实；
- 运行时数据规模、实际文件位置和迁移损坏率仍为 Unknown；
- 开始迁移前必须在用户授权的实际开发环境生成数据清单和 dry-run 报告。

## 9. 验收标准

- 当前每个持久化文件、Adapter 和 UI 能力都有目标模型映射。
- 明确区分已实现、仅有配置字段、目标设计和未知状态。
- MAEF、GitHub、Provider、Runtime 的权威边界明确。
- JSON → Domain DTO → SQLite 的迁移可幂等、可对账、可回退。
- 不破坏当前用户数据、Delegation 安全门禁、只读 MAEF/GitHub 行为。
- 迁移前运行时数据清单和用户授权作为实施门禁。
