# AECC 首个可用版本研发计划

- 日期：2026-12-29
- 基于：`main@f9c6499fa6265d83a9e9f1ba5eb4e2985a9ee774`
- 目标：交付一个用户可以真实使用、可以持续完成受控研发任务的第一个版本。
- 定位：Local-first、单用户优先、真实 Codex 闭环优先；不是仅供演示的管理界面，也不是完整的多租户云平台。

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
9. 收集测试、Review、Git Diff、Commit、PR、CI 和 MAEF 工程证据。
10. 基于验收标准进行 Acceptance，更新 Goal 的实施和验证进度。
11. 重启 AECC 后恢复项目、Task、Run、授权和证据状态，不重复派发已运行的任务。

首发只要求至少一个真实 Codex Provider 端到端通过。Claude、Remote Runtime、多用户协作和全自动多 Agent 调度不作为首发阻塞。

## 2. 首发范围

### P0 — Core 正式运行路径和本地身份

- 建立生产 Core Bootstrap，将 SQLite、Migration、Repository、Application Services 和 Planning API 接入默认启动。
- 明确正式数据目录、初始化、升级、备份、恢复和诊断。
- 建立可信本地 HumanUser 身份；不能依赖测试注入身份。
- 建立 LocalRuntime / Agent / Service Principal 解析和 Authorization Policy。
- Grant 最小闭环：创建、范围约束、过期、撤销、执行前校验、审计。
- 高风险操作需明确用户确认。
- 保留旧 API 和旧 JSON 数据迁移兼容，不破坏已有资源统计和委派功能。

验收：干净环境可启动；身份伪造和越权请求被拒绝；迁移、重启、备份恢复通过；旧功能回归通过。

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

### P3 — 真实研发闭环与最小用户工作台

- 让 TaskRunBoard 从只读展示扩展为受控的 Task / Plan / Run 操作。
- 依赖检查、执行前检查和计划冻结。
- 执行过程展示、取消、等待用户决策和恢复。
- 真实测试、独立 Review、修复、回归、PR、CI 结果关联。
- MAEF 只作为单 Task 工程流程与证据来源，不复制其状态机。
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

### P5 — 最小 AI Workforce 与资源控制

- 先实现可复用 Role / Bot Profile / Team Template 的最小定义。
- Team Instance 按 Task 按需创建，不常驻空闲 Agent。
- 默认单 Agent；复杂任务按明确理由增加协作者。
- 同时运行 Agent 默认不超过 4 个，遵循用户资源约束。
- Planner、Implementer、Reviewer 职责分离；Reviewer 使用独立上下文。
- 预算、并发、运行时长、取消和重试受 Grant 约束。
- 首发不要求 Claude Provider；架构允许后续增加，不伪造跨 Provider 等价能力。

验收：至少一个可复用 Team Template 能在授权范围内执行，并准确记录资源和运行结果。

### P6 — 首发交付和可运维性

- macOS 桌面宿主和 Node Sidecar 生命周期。
- 应用数据目录、Keychain/Secret Store、日志脱敏与轮转。
- 单实例、启动/关闭、崩溃回收、健康检查和诊断导出。
- 安装、升级、迁移、回滚和用户数据保护。
- Web 开发路径可保留，但桌面运行不依赖当前 shell、CWD 或开发工具目录。
- 形成用户入门流程、示例项目和故障恢复说明。

验收：干净 macOS 环境可安装、启动、执行真实 Codex Task、关闭重启并恢复数据。

## 3. 首发明确不做

- 不新增重复 Work Item 聚合。
- 不重建 Task / Run / Evidence / Acceptance。
- 不要求 Claude 与 Codex 同时达到首发支持。
- 不要求 Remote Runtime、云端多租户、移动端或公网 Web。
- 不要求全自动多 Agent 团队常驻运行。
- 不把自动合并 PR 作为默认行为；合并权限由用户单独授权。
- 不在缺少真实执行证据时推断完成状态。
- 不以新增数据库表或页面数量作为版本完成标准。

## 4. 端到端首发验收场景

在一个隔离测试仓库中完成以下真实流程：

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

首个可用版本只有同时满足以下条件才能发布：

- 默认产品启动路径真正使用生产 Core。
- 身份、授权、撤销和审计闭环通过安全测试。
- 至少一个真实 Codex Provider 完成端到端执行。
- Workspace 物理隔离和未提交成果保护通过。
- Run 事件、取消、异常、恢复和对账通过。
- Evidence / Acceptance 与真实结果关联。
- Goal 进度可追溯到 Task、验收条件和证据。
- macOS 安装、升级、重启和数据恢复通过。
- 现有功能回归通过，关键数据迁移可回滚。
- 用户能够按入门说明独立完成一次真实研发任务。

## 6. 实施原则

- 按依赖增量实施，先 P0，再 P1/P2，再 P3；P4/P5 可在基础稳定后并行，P6 贯穿准备但最终统一验收。
- 每个阶段先检查现有实现和测试，尽量复用。
- 一个阶段只建立必要的任务，不预先生成整个路线的海量 Task。
- 每个 Task 明确范围、Definition of Done、Acceptance Criteria、依赖和验证证据。
- 默认不超过 4 个 Agent；优先单 Agent，只有模块边界清晰时才并行。
- 避免紧密轮询、重复读取和重复测试。
- MAEF 管单 Task；AECC 管跨 Task；不重复实现 MAEF 状态机。
- 未经授权不修改冻结需求基线，不做破坏性迁移，不自动合并 PR。

## 7. 本阶段建议入口

先执行 P0 的一次性实施前核查：
1. 对照 main 当前代码、迁移和测试，确认哪些 P0 能力已经存在。
2. 列出真正缺失的最小改动。
3. 形成 P0 任务依赖图、验收标准和风险清单。
4. 只在用户明确授权后开始产品代码实施。

参考：
- [当前状态评估](reports/AECC-CURRENT-STATE-ASSESSMENT-2026-12-29.md)
- [首发 Backlog](AECC-FIRST-USABLE-VERSION-BACKLOG.md)
