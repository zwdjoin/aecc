# AECC 首个可用版本 Backlog

- 日期：2026-12-30
- 基线：`main@350306f615dc11cb79da9f6bbfb1724e268af60d`
- 状态：候选 Backlog，需实施前核对当前 main；不是已授权执行清单。

## 使用规则

1. 先检查当前 main、AECC Task 和测试，禁止重复创建已实现工作；MAEF 信息仅在可选集成相关任务中检查。
2. 以下是能力切片，不要求一次性全部转成执行 Task；任务由 AECC 管理，执行工具可按需选择。
3. 每个正式 Task 必须有独立交付、范围、依赖、Definition of Done、Acceptance Criteria 和测试证据。
4. 先创建 P0 任务，再按依赖逐步展开。
5. AECC 自身管理项目、跨 Task 规划及 Task/Run/证据/验收；MAEF 可选增强单 Task 工程执行，不是任务管理前置。
6. 默认 Agent 数量不超过 4，优先单 Agent；不要求安装或启用 MAEF。
7. 本 Backlog 不改变冻结需求基线，不代表产品代码实施授权。
8. 首发范围遵循 [ADR-0002](decisions/ADR-0002-first-usable-version-single-user-local-first.md)；事实、决策和提案不得混为一谈。
9. CLI-first 首个可验证版本先完成 P0–P3 和闭环所需 P4/P5 最小能力，不新增 UI/Tauri；P6 为后续完整桌面首发。冻结 PRB 的桌面产品及其他适用 MVP 门禁不被豁免。

## P0 — 单用户本地默认运行路径与必要安全边界

| ID | 候选工作 | 主要交付 | 关键验收 |
|---|---|---|---|
| P0-01 | Core Bootstrap 现状核查 | 当前启动路径、依赖和测试矩阵 | 明确已有与缺失，不重复造轮子 |
| P0-02 | 默认 Core Bootstrap 与首次初始化 | 默认启动接入 SQLite、Migration、Repository、Application Service、必要 API；首次启动自动初始化 | CLI 干净启动自动初始化并可受授权操作；重启、升级和失败安全 |
| P0-03 | 单用户本地运行上下文 | 复用操作系统登录会话和宿主进程边界；不建设账号/Owner 生命周期 | 无注册、登录或 Owner 向导；不信任浏览器自报身份 |
| P0-04 | 最小本地 API 与项目操作授权 | 复用现有 Authorization/Grant 能力，覆盖实际受保护操作及 MVP-FR-022 授权生命周期 | 伪造身份、跨项目访问、越权、过期/撤销授权和子权限超出父权限均被拒绝；主体、动作、资源、用途、限制和审计可追溯；高风险操作需明确确认 |
| P0-05 | 数据目录与备份恢复 | 正式数据目录、自动初始化、备份、恢复和诊断 | 数据关系完整、恢复可验证 |
| P0-06 | 兼容回归 | 旧 API、资源中心和既有委派功能；MAEF 相关兼容仅在可选集成启用时验证 | AECC 核心回归不依赖 MAEF |

依赖：P0-01 → P0-02；P0-02 → P0-03 / P0-05；P0-03 → P0-04；P0-02 / P0-04 / P0-05 → P0-06。

**范围约束：** 本批不建设注册/登录、独立账号服务、用户邀请/成员管理、Owner 创建向导、完整多用户身份平台。已有 Principal/Membership/Grant 模型只在首发实际操作需要时复用，不因模型存在而扩大首发范围。独立 IPC 和 Keychain 不是预设前置；按实际本地信任边界和 AECC 自有凭证存储需求选择最小机制。

## P1 — Local Runtime 与真实 Codex Provider

| ID | 候选工作 | 主要交付 | 关键验收 |
|---|---|---|---|
| P1-01 | Provider Capability Contract | Probe / Start / Attach / Events / Cancel / Result / Reconcile | 明确 Unsupported / Unknown |
| P1-02 | Local Runtime Registry | 注册、健康、能力、版本、心跳和停止 | Runtime 状态来自可信观察 |
| P1-03 | Codex 版本能力基线 | 受支持版本和真实接口验证 | 版本不匹配安全拒绝 |
| P1-04 | Codex Run Adapter | Run / Attempt 与原生 Session 关联 | 真实执行、事件、结果可追溯 |
| P1-05 | Event Ingestion | 事件去重、排序、来源时间和持久化 | 重放不重复产生副作用 |
| P1-06 | Cancel / Reconcile / Resume | 取消确认、断线对账和安全恢复 | 不重复启动、不推测成功 |
| P1-07 | Token / Resource Usage | 真实用量及来源范围 | 缺失数据保持 Unknown |

依赖：P1-01 → P1-02 / P1-03；P0 身份授权和 P1-02 / P1-03 → P1-04；P1-04 → P1-05 / P1-06 / P1-07。

## P2 — Workspace 物理安全

| ID | 候选工作 | 主要交付 | 关键验收 |
|---|---|---|---|
| P2-01 | Worktree Manager | 创建、复用、身份校验 | 仓库、分支、路径身份正确 |
| P2-02 | Workspace Lease / Process Binding | Lease 与真实执行进程关联 | 过期执行者不能继续操作 |
| P2-03 | 文件系统隔离 | 写入边界和路径 containment | 路径逃逸、符号链接攻击拒绝 |
| P2-04 | Release Inspector | 进程、未提交、未推送、untracked 检查 | 未提交成果默认保留 |
| P2-05 | Workspace Reconciliation | 崩溃和中断后的状态核对 | 未知状态不被误释放 |
| P2-06 | Workspace E2E 安全测试 | 并发、残留进程和异常场景 | 真实环境证据通过 |

依赖：P2-01 → P2-02 → P2-03；P2-02 → P2-04 / P2-05；P2-01～P2-05 → P2-06。P1-04 的真实执行必须与 P2 的安全边界集成。

## P3 — CLI-first 研发闭环（不扩建 UI）

| ID | 候选工作 | 主要交付 | 关键验收 |
|---|---|---|---|
| P3-01 | Task / Plan 操作闭环 | 创建、编辑、审查计划和执行前检查 | 复用现有领域模型 |
| P3-02 | CLI Run 状态与事件输出 | 事件、状态、日志摘要、资源和错误 | 显示真实来源和 Unknown |
| P3-03 | Run 控制 | 启动、取消、恢复和人工介入 | 授权、幂等和状态一致 |
| P3-04 | 工程证据采集 | Diff、Commit、测试、Review、PR、CI；MAEF 证据仅在启用集成时采集 | 核心证据不依赖 MAEF，所有证据可回到原始来源 |
| P3-05 | Acceptance 集成 | 证据与 Goal Version 验收条件关联 | 不以 Run 成功替代验收 |
| P3-06 | 多维 Goal Progress | 成熟度、实施、验证、验收 | 可下钻到 Task 和证据 |
| P3-07 | CLI 端到端验证 | 无 MAEF 环境完成一次真实研发任务 | 核心构建、测试和从项目创建到验收全链路通过；不依赖 UI/Tauri |

## P3-08 — 可选 MAEF 工程增强集成（非核心依赖）

| ID | 候选工作 | 主要交付 | 关键验收 |
|---|---|---|---|
| P3-08 | Optional MAEF Adapter | 能力探测、显式启停、只读读取 AECC ADR、可选工程证据关联 | MAEF 缺失/故障不影响 AECC 核心流程；无第二份决策权威副本 |

该项是可选集成增强，不是首发 Golden Path 的前置依赖；只有在需要使用 MAEF 增强单 Task 工程执行时才启用。

依赖：P1、P2 → P3-01～P3-04 → P3-05 / P3-06 → P3-07。P3-08 与核心路径解耦，可独立启用或停用。

## P4 — 动态规划与决策

| ID | 候选工作 | 主要交付 | 关键验收 |
|---|---|---|---|
| P4-01 | Change Proposal | 需求变更提案和来源 | 不直接覆盖批准基线 |
| P4-02 | Impact Analysis | Goal / Requirement / Task / Plan 影响图 | 影响可追溯 |
| P4-03 | Decision Lifecycle | 批准、拒绝、延期和理由 | 身份、授权和审计齐全 |
| P4-04 | AI Goal / Task Refinement | 候选分解、依赖和验收建议 | AI 建议不自动变更基线 |
| P4-05 | 并行规划 | 独立任务推进和阻塞传播 | 依赖未满足不能执行 |

## P5 — 后续 AI Workforce 扩展（不作为首发门禁）

| ID | 候选工作 | 主要交付 | 关键验收 |
|---|---|---|---|
| P5-01 | 单 Agent Golden Path | 默认一个 Agent 完成一个 Task，保留执行与 Review 证据 | 不依赖通用 Team 系统即可完成真实任务 |
| P5-02 | Role / Bot Profile（后续） | 可复用角色和能力约束 | 仅在多个真实场景证明需要时实现 |
| P5-03 | Team Template / Instance（后续） | 按 Task 按需组建协作团队 | 不常驻无任务 Agent，不重复宿主调度能力 |
| P5-04 | 资源预算和并发 | 预算、时长、并发和取消策略 | 默认并发 Agent 不超过 4 |
| P5-05 | 独立 Review Context | 独立评审上下文和证据 | Review 不以实现者自述作为唯一证据 |

首发只要求单 Agent 优先和必要的独立 Review；通用 Bot、Team Template、Team Instance 与复杂多 Agent 自动编排不作为首发发布门禁。

## P6 — 后续完整桌面首发与可运维性

| ID | 候选工作 | 主要交付 | 关键验收 |
|---|---|---|---|
| P6-01 | Tauri / Sidecar 集成 | 桌面宿主和进程生命周期 | 单实例、健康、退出回收 |
| P6-02 | 最小本地安全与秘密保护 | 可信本地通信、API 边界、日志脱敏；按实际需要复用系统秘密存储 | 不信任客户端自报身份；秘密不泄露、不监听非授权 LAN |
| P6-03 | 安装与升级 | 安装、首次自动初始化、迁移、升级、回滚 | 首次启动直达主界面，用户数据不丢失 |
| P6-04 | 诊断与恢复 | 日志、诊断导出和故障恢复 | 用户可定位常见问题 |
| P6-05 | 首发用户体验 | 直接进入项目工作台、项目创建和示例流程 | 不需要注册、登录或 Owner 创建向导；用户可完成首次研发任务 |

Keychain 仅在 AECC 自身需要持久化保存敏感凭证时采用；独立 IPC 框架不是首发前置，优先复用桌面宿主原生通信。

## 后续阶段，不阻塞 CLI-first

- 统一项目治理与上下文管理（[AECC #85](https://github.com/zwdjoin/aecc/issues/85)），先复用现有 ADR 入口，不新增产品前置。

- Claude Provider 的完整能力支持。
- Remote Runtime / Cloud Runtime。
- 多用户协作与云端账户体系。
- Mobile。
- ChatGPT / MCP 深度集成。
- 高级长期运行 Agent 团队与复杂调度策略。

## CLI-first 首个可验证版本门禁

以下条件全部通过才可确认 CLI 里程碑完成，不代表完整桌面首发：

1. 默认启动路径使用生产 Core。
2. 单用户默认启动和本地调用信任边界通过安全测试；MVP-FR-022 的适用授权期限、限制、撤销、审计及父子权限约束通过验证，不要求注册、登录或多用户账号生命周期。
3. 至少一个真实 Codex Provider 完成端到端执行。
4. Workspace 物理安全、未提交成果保护通过。
5. Run 事件、取消、异常、恢复和对账通过。
6. Evidence / Acceptance 与真实结果关联。
7. Goal 多维进度可追溯。
8. 无 MAEF 安装或配置时，核心构建、测试及真实 CLI Golden Path 通过；可选 MAEF 集成单独验证，启停和故障不阻断核心路径。
9. 既有功能回归通过，数据迁移可回滚。
10. 用户可以按文档独立完成一次真实研发任务，无需注册、登录或 Owner 创建向导。
11. 首发不依赖未被实际需求证明必要的独立 IPC 框架或 Keychain 集成。

## 完整桌面首发发布门禁（后续）

CLI-first 门禁通过后，完成 P6 的 macOS 安装、升级、重启、恢复、桌面工作台、本地通信，以及冻结 PRB 的全部适用 MVP 功能与验收 Gate（包括 MVP-G2）。桌面核心路径同样不依赖 MAEF。独立验证并记录证据，不能以 CLI 里程碑通过替代完整产品发布验收。
