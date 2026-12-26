# AECC 产品需求基线（Product Requirements Baseline）

> 基线编号：AECC-PRB-1.0
> 状态：Frozen Baseline
> 冻结日期：2026-12-26
> 产品愿景：[PRODUCT_VISION.md](PRODUCT_VISION.md)
> 全产品计划：[PRODUCT-DEVELOPMENT-PLAN.md](PRODUCT-DEVELOPMENT-PLAN.md)
> MVP 计划：[MVP-DETAILED-PLAN.md](MVP-DETAILED-PLAN.md)
> Core 架构基线：PR #16，合并提交 a815bd904464568857cf8646dee57959a2159946

本文冻结 AECC 产品方向、MVP 范围和验收原则。需求编号用于后续 Epic、Issue、AECC Task、MAEF Task、测试和验收追踪。冻结不等于未来阶段获得实施授权。

## 1. 产品职责边界

- AECC：跨 Task、跨阶段的项目目标、规划、依赖、Agent/Provider、Runtime/Workspace 协调、执行监控、用户介入和项目级验收。
- MAEF：单 Task 工程协作规范、进度账本、恢复证据和单 Task 工程验收。
- Codex / Claude：实际编码和 Agent 执行 Provider；保留各自原生能力和限制。
- Git / GitHub / CI / 项目仓库：代码、PR、CI 和配置为其权威源的研发资料。
- Agent Workbench / Orchestrator：可承担 Session、终端、Worktree 和并行执行管理；不得形成与 AECC 重复的项目目标/任务事实源。

## 2. 全产品需求（PRD）

| ID | 需求 | 验收原则 | 优先级 |
|---|---|---|---|
| PRD-001 | 愿景驱动 | 正常研发目标追溯至 Vision/Goal；维护、缺陷、探索任务标记独立类型和理由 | Must |
| PRD-002 | 渐进细化 | 愿景逐步细化为战略、阶段、能力目标和 Task，不要求预先定义完整 WBS | Must |
| PRD-003 | 多目标并行 | 多个 Stage Goal 可处于不同成熟度/执行状态；依赖 DAG 决定阻塞 | Must |
| PRD-004 | 动态需求 | 新需求形成影响分析和 Change Proposal；批准前不静默修改基线 | Must |
| PRD-005 | 权威源唯一 | 按 Project + artifact type 配置 Source-of-Truth；外部权威内容默认引用/投影 | Must |
| PRD-006 | AECC/MAEF 边界 | AECC 管跨 Task；MAEF 管单 Task 工程流程和恢复；显式关联，不复制状态机 | Must |
| PRD-007 | Provider 可替换 | 支持 Codex、Claude 及后续 Provider；保留原生协议、能力、权限和版本差异 | Must |
| PRD-008 | AI 组织 | 支持 Bot、Role、Team Template，按 Task 实例化 Worker/Assignment | Should |
| PRD-009 | Workspace 隔离 | 独立 Task 使用隔离 Workspace/Git Worktree；锁、租约、回收和成果保护明确 | Must |
| PRD-010 | 研发闭环 | 规划、实施、构建、测试、独立 Review、修复、回归、PR、CI、合并、验收分别建模 | Must |
| PRD-011 | 持续与恢复 | 状态不依赖单一 Agent Session；中断后恢复或进入 Unknown/Reconciliation | Must |
| PRD-012 | 用户控制 | 区分通知、关注、决策、授权；高风险/不可逆操作不绕过用户 | Must |
| PRD-013 | 证据驱动进度 | 成熟度、实施、验证/验收进度分开；可追溯 Task、Run、Evidence | Must |
| PRD-014 | 知识资产 | 需求、架构、ADR、流程图、实现、测试、Review、RCA、验收版本化和追溯 | Must |
| PRD-015 | 桌面优先 | macOS Desktop 为首发完整产品；Web/Mobile/ChatGPT 后续复用 Core | Must |
| PRD-016 | 远程扩展 | 后续支持 Remote Runtime；不共享本地 SQLite 文件作为远程多写入方案 | Should |

## 3. MVP 功能需求（MVP-FR）

| ID | 需求 | 验收条件 |
|---|---|---|
| MVP-FR-001 | macOS Desktop | 干净环境可安装、启动、关闭、重启；升级失败可回退且数据不丢 |
| MVP-FR-002 | 本机 Core 生命周期 | 管理 sidecar 启停、健康、单实例和崩溃恢复；API/IPC 不暴露 LAN |
| MVP-FR-003 | Core 分层 | Domain/Application/Infrastructure/API 边界清晰；UI 不直接写业务存储 |
| MVP-FR-004 | SQLite | Schema version、Migration、约束、事务、并发、备份和恢复 |
| MVP-FR-005 | 现有能力兼容 | 复用 React/Express、GitHub、MAEF、Codex、资源和委派能力，不无证据重写 |
| MVP-FR-006 | Project/Repository | 项目与仓库身份、默认分支和权威源策略可持久化核验 |
| MVP-FR-007 | Vision/Goal Tree | 创建 Vision、多层 Goal、版本、父子关系和验收条件 |
| MVP-FR-008 | 多 Stage 并行 | 同一 Project 可并行探索、细化和执行多个 Stage Goal |
| MVP-FR-009 | Dependency DAG | 跨分支依赖显式表达；循环检测和阻塞传播有效 |
| MVP-FR-010 | Requirement Reference | 保存外部 ID、权威源、版本、观察时间和验收快照，不复制权威正文 |
| MVP-FR-011 | Dynamic Change | 新需求形成影响分析和变更提案；用户决策前不改批准基线 |
| MVP-FR-012 | Task/Plan/Run | Task 是长期身份；每次尝试独立 Run；派发前冻结执行输入和授权 |
| MVP-FR-013 | Local Runtime | 本机 Runtime 注册、能力、健康、启停、心跳和状态对账 |
| MVP-FR-014 | Workspace/Worktree | 安全创建/绑定/锁定/回收；路径、symlink、.git common-dir 校验；保护未提交成果 |
| MVP-FR-015 | Codex Provider | 当前受支持 Codex 路径完成真实启动、状态/事件、失败、取消和恢复验证 |
| MVP-FR-016 | Capability Snapshot | Provider 能力按版本标记 Supported/Unsupported/Unknown，不伪造支持 |
| MVP-FR-017 | Claude Provider Gate | MVP-0 探测；启动、事件、权限、取消、恢复全部通过才纳入首发 |
| MVP-FR-018 | Quality Loop | 真实 Task 完成构建、测试、独立 Review、修复、回归和 PR/CI 证据 |
| MVP-FR-019 | 状态分离 | CI Pass、PR Merged、Task Completed、Requirement Verified、Goal Achieved、User Accepted 分开记录 |
| MVP-FR-020 | Failure Recovery | 失败重试创建新 Run；外部结果未知先对账，不盲目重试 |
| MVP-FR-021 | Decision/Intervention | 查看待决策、待授权、风险、阻塞及证据/影响，记录处理结果 |
| MVP-FR-022 | Grant/Audit | 授权有主体、动作、资源、用途、期限、限制、撤销和审计；子权限不超过父授权 |
| MVP-FR-023 | Progress Workbench | 总览、Goal Tree、依赖/阻塞、Task/Run 和待介入；无证据显示 Unknown/Partial |
| MVP-FR-024 | Artifact/Evidence | 设计、提交、测试、Review、CI、验收产物关联 Goal/Task/Run，保留来源版本 |
| MVP-FR-025 | Knowledge Retrieval | 从 Goal/Task/Run 查找关联文档和问题记录，并追溯原始证据 |
| MVP-FR-026 | Pause/Resume | 可暂停/恢复项目、Goal、Task 或 Run；无关安全分支可继续 |

## 4. 非功能需求（NFR）

| ID | 需求 | 验收原则 |
|---|---|---|
| NFR-001 | 最小权限 | 只授予已批准 Task 所需权限；Agent 不得自行扩权 |
| NFR-002 | 凭据保护 | Secret 不进入前端、日志、Git、Artifact 或模型上下文；使用系统秘密存储 |
| NFR-003 | Workspace 安全 | 路径规范化、symlink containment、仓库身份、Worktree common-dir、fencing 有负面测试 |
| NFR-004 | 事务可靠性 | State/Event/Outbox 原子提交；外部副作用不在 DB 事务内执行 |
| NFR-005 | 幂等对账 | 重复命令不重复副作用；结果未知进入 Reconciliation |
| NFR-006 | 迁移安全 | 备份、dry-run、影子读取、对账、回滚；旧 JSON 未验收前保留 |
| NFR-007 | 可观测性 | 状态带来源、时间、版本、新鲜度；缺失/过期/模拟/未知明确显示 |
| NFR-008 | 可恢复性 | 桌面崩溃、Provider 断线、Runtime 断连和 DB 恢复有故障注入证据 |
| NFR-009 | 可维护性 | 模块化单体优先；契约、依赖方向、迁移版本和可复现构建明确 |
| NFR-010 | Agent 成本 | 简单任务优先单 Agent；复杂协作默认总数不超过 4，扩容记录理由 |
| NFR-011 | 测试真实性 | Mock/Simulated 与真实 Provider/Runtime 分开；不得以 Fixture 冒充 E2E |
| NFR-012 | 可追溯性 | 决策、变更、ExecutionPlan、Run、Review、合并和验收保留来源历史 |

## 5. MVP 范围冻结

### 首发必须交付
- macOS Desktop + Local Core；
- SQLite、兼容迁移和恢复；
- Project、Vision、Goal、Requirement Reference、Task、Run；
- Local Runtime 和安全 Workspace/Worktree；
- 至少一个真实 Provider（Codex）；
- 构建、测试、独立 Review、修复、PR/CI 证据；
- 分级授权、用户介入、暂停/恢复；
- Progress Workbench 和最小 Artifact/Evidence/Knowledge；
- 真实项目完整闭环与稳定性验收。

### 有独立能力门禁、争取首发
- Claude Code Provider；
- 最小 Bot/Role/Team Template；
- 文档评审/批准和增强全文检索。

### 明确不进入 MVP
Remote Runtime/云端控制平面、Web 多用户、Mobile、ChatGPT Desktop/MCP、Always-on 远程调度、跨设备同步、自动部署、生产环境操作、默认自动合并、复杂多租户、Agent 插件市场、强制向量数据库/完整知识图谱。

## 6. MVP 验收门禁

| Gate | 阶段 | 退出条件 |
|---|---|---|
| MVP-G0 | MVP-0 | 现状基线、桌面 spike、Provider 能力、Worktree 安全和需求范围明确 |
| MVP-G1 | MVP-1 | Core/SQLite 初始化、迁移 dry-run、恢复、并发和回滚通过 |
| MVP-G2 | MVP-2 | macOS 安装/启停/重启/升级回滚和 IPC 安全通过 |
| MVP-G3 | MVP-3 | Worktree 隔离、锁/fencing、成果保护和异常恢复通过 |
| MVP-G4 | MVP-4 | Codex 真实执行、失败、取消和恢复通过；Claude 按能力门禁判定 |
| MVP-G5 | MVP-5 | 多目标、动态需求、依赖 DAG 和证据进度 E2E 通过 |
| MVP-G6 | MVP-6 | 真实研发闭环、独立 Review、修复、PR/CI 和恢复通过 |
| MVP-G7 | MVP-7 | 知识追溯、版本和用户介入闭环通过 |
| MVP-G8 | MVP-8 | 干净环境发布、真实项目验收、迁移恢复和安全门禁通过 |

## 7. 需求追踪规则

- PRD-* 追踪全产品能力；MVP-FR-* 追踪首发功能；NFR-* 追踪横向质量。
- 每个 Epic/Goal 引用 PRD ID；MVP 实施 Task 引用 MVP-FR/NFR ID。
- 测试引用需求 ID；Evidence 绑定测试、提交、Run、PR/CI 和验收。
- 需求状态区分 Proposed、Baselined、In Progress、Implemented、Verified、Accepted、Deferred、Rejected。Implemented 不等于 Verified，Verified 不等于 Accepted。
- MAEF Task 是单 Task 工程记录；AECC Task 是跨 Task 规划/协调身份，以显式 link 关联。
- GitHub Issue/PR 默认作为外部引用；只有配置权威源或镜像策略时才写回。
- 未验证能力保持 Planned/Unknown，不标记 Implemented。

## 8. 基线变更控制

本基线自 2026-12-26 冻结为 AECC-PRB-1.0。后续范围、产品形态、优先级、验收条件或职责边界变更必须：
1. 创建 Change Proposal 并引用受影响需求 ID；
2. 说明原因、收益、影响、依赖、成本和风险；
3. 分析对路线、MVP、架构和现有实现的影响；
4. 需要用户决策时先取得明确决定；
5. 批准后发布新基线版本，保留旧版和差异；
6. 不直接改写冻结文件以抹除历史决策。

冻结不等于实施授权。每个阶段仍需按当前授权、数据风险和不可逆操作单独执行。

## 9. 未决验证项

本基线不宣称以下事项已经实现或验证：
- 当前开发环境真实 .data 内容、数量、损坏情况和敏感字段盘点；
- SQLite 驱动/版本、Migration DDL、WAL、备份恢复实测；
- Tauri/Node sidecar 的 macOS 打包、IPC、Keychain、签名、公证和升级实测；
- 真实 Codex/Claude Provider 版本的事件、权限、取消和恢复能力；
- 本机 Worktree fencing 与并发回收故障注入；
- Remote Runtime、Web 多用户、Mobile、MCP。

以上进入 MVP-0 或相应阶段 Gate 验证，不得提前标记通过。
