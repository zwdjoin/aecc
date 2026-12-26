# AECC 现状盘点与产品目标差距分析

> 盘点日期：2026-12-26  
> 盘点基线：main `29177ec1058b3bdbdc76aa5b7a7812f27819f8c5`；产品愿景分支 `docs/aecc-product-vision-ade`  
> 性质：基于仓库代码、文档、MAEF 任务快照、历史 PR/CI 的静态盘点；不是完整运行时验收，也不构成新功能实施授权。

## 1. 结论摘要

AECC 已经从多项目 GitHub 看板发展出 MAEF 只读集成、Agent 登记、Codex 运行观测、资源统计和本机确认式 Codex 委派等能力。当前代码仍然是一个以浏览器为入口的 React/Vite + Express/Node 单体应用，运行和执行能力围绕可信本机环境构建。

新的产品方向应明确为：

**macOS 桌面端优先 + AECC Core + Local/Remote Runtime + Codex/Claude Provider + 多终端客户端 + MCP/App 集成。**

这不是从头重写。现有 GitHub、MAEF、资源统计、Codex Adapter 和受控委派逻辑应作为可复用资产；需要优先解决的是 Core/Runtime/Client 边界、桌面宿主生命周期、Workspace/Worktree 生命周期和 Provider 能力契约。

## 2. 当前代码与技术基线

| 领域 | main 当前事实 | 判断 |
|---|---|---|
| 前端 | React 19、TypeScript、Vite 7；单个主入口 `src/main.tsx`，页面导航以路径和组件条件分支实现 | Web SPA 基础 |
| 后端 | Express 5，`server/app.ts` 集中创建注册表、GitHub、MAEF、Codex、资源和委派服务 | 单体 API 服务 |
| 运行方式 | `server/index.ts` 在单 Node 进程监听 `127.0.0.1`；生产模式同一服务托管静态文件 | 本机优先，无桌面宿主 |
| 依赖 | React、Express、Vite、TypeScript、Playwright；无 Tauri/Electron 桌面框架依赖 | 尚无桌面打包链 |
| 数据持久化 | `.data/` 下 JSON 文件；项目、Agent、Workspace 绑定和资源文件分开保存 | 单机/单进程基线，不是远程多用户数据层 |
| 项目数据 | GitHub API 只读适配器，项目注册为本地配置 | 可复用 |
| MAEF | 固定 CLI/查询契约适配器，读取绑定项目工作区 | 可复用；不应越权承担跨 Task 调度 |
| Agent | Agent registry 支持 codex、claude-code、self-hosted、other 类型 | 目前是注册模型，不代表 Provider 已接通 |
| Codex | App Server 与 CLI JSON 观测适配；委派执行固定验证过的 CLI 0.166.0 | 已有真实能力，但版本/模式兼容范围有限 |
| Claude Code | 注册平台枚举；接口调查记录未验证 CLI/运行接口 | 尚无可用 Provider 执行闭环 |
| 资源统计 | Session 累计快照、真实/模拟隔离、历史 JSON 持久化 | 已有 Codex 资源基础 |
| 委派 | 预览、显式确认、固定执行器、工作区身份检查、安全策略和运行记录 | 第一阶段本机 Codex 委派 |
| Workspace | 环境变量配置项目到本机 root 的映射；执行检查要求普通 Git 仓库 | 不是通用 Worktree 生命周期管理 |
| 项目目标 | 无 Vision/Goal/Dependency/Decision 的正式领域模型 | 产品目标尚未落地 |
| 项目编排 | 无持久化跨 Task 调度控制器 | 尚未实现 |
| 桌面客户端 | 无原生宿主、sidecar 管理、应用生命周期、系统通知/托盘和桌面安装升级链 | 尚未实现 |
| 远程 Runtime | 有 Ubuntu 单机部署说明，但没有 Runtime 注册、连接、能力协商和远程执行协议 | 不能视为 Remote Runtime |
| Web/手机多端 | 现有 Web 页面可用；没有统一多客户端 API/身份授权体系或手机客户端 | Web 现状不能代表多端架构完成 |
| ChatGPT 集成 | 没有 AECC MCP Server / App 接口 | 尚未实现 |

### 2.1 当前服务 API 面

已核对 `server/app.ts`，主要 API 包括：

- `/api/projects`：本地项目注册。
- `/api/projects/:id/snapshot`：GitHub 项目快照。
- `/api/projects/:id/maef-recovery`、`/maef-tasks`：MAEF 只读查询。
- `/api/agents`：Agent 登记和运行元数据。
- `/api/resources`：资源统计查询。
- `/api/delegations`、`/preview`、`/:id/confirm`：本机受控委派。

这些接口是后续 Core API 的复用起点，但目前 API 和服务初始化仍耦合在 Express 应用创建流程中；尚无正式领域服务层、Runtime API、客户端版本协商或统一身份授权。

### 2.2 重要安全与兼容性约束

- 默认 Host/Origin 和委派接口具有本机访问限制；不能直接把现有 Express 服务暴露到公网或远端客户端。
- 委派执行器固定验证 Codex CLI 0.166.0，不能把该兼容结论扩展到其他版本。
- Agent 注册支持 Claude Code 不等于已经能启动、监控或恢复 Claude Code。
- 当前委派检查要求工作区的 `.git` 是普通目录，并校验 Git origin；标准 Git Worktree 通常以 `.git` 文件指向主仓库管理目录，因此当前校验会拒绝这类 Worktree 路径。需独立设计 Worktree identity/containment 校验，不能简单放宽现有检查。
- 资源存储明确为单 AECC 进程写入；远程 Runtime、多端和多用户不能直接复用为并发写入数据层。
- 当前项目配置、MAEF 绑定和执行器配置使用本地路径/环境变量；桌面打包后需统一迁移到受控应用数据目录和秘密存储，不得依赖当前工作目录。

## 3. 历史交付和证据盘点

| 历史交付 | 当前可确认的成果 | 不应误判的边界 |
|---|---|---|
| PR #1 / V0.1 | 多项目 GitHub 只读工作空间、项目总览、Issues/PR/CI/Milestone | 仅限定本地可信环境和公开仓库范围 |
| PR #2-3 / V0.2 | MAEF 恢复面板和集成记录 | MAEF 绑定和版本/查询契约受限 |
| PR #4-8 / V0.3 | 独立 MAEF 任务视图、跨项目概览、结构化任务查询 | 不推断正式验收；保留历史恢复警告 |
| PR #9-11 / V0.4 | Agent 注册、Codex 状态/CLI 事件与 Session 元数据接入 | 完整 Provider 监控未覆盖；其他版本、私人会话和 Claude 未验证 |
| PR #12 / V0.5 | 资源中心和 Session 累计 Token 历史 | 以已验证 Codex 来源为主；单进程本地存储 |
| PR #13 / V0.6 | 本机 Codex 确认式委派 | 仅受控 macOS 本机路径；预算非硬上限；没有通用远程调度 |
| Issue #14 | 明确 AECC 跨 Task 协调、MAEF 单 Task 执行的职责边界 | Issue 仍 OPEN；记录架构原则，不是立即重构授权 |
| PR #15 | 新愿景与总体目标文档 | 当前为文档 PR，尚未合并 |

PR #15 的两个最新 CI 运行在提交 `fc0988b` 上均为 SUCCESS；它们属于仓库 CI，不等于产品功能验收。

### 3.1 MAEF 项目任务快照

main 中的 `.maef/progress/tasks/` 快照记录：

- `TASK-MODEL-RESOURCE-CENTER`：`DONE`。
- `TASK-AGENT-RUN-MONITORING`：`IN_PROGRESS`。
- `TASK-CONTROLLED-DELEGATION`：`VERIFYING`。
- `TASK-PROJECT-TASK-VIEW`：`VERIFYING`。

以上是当前读取到的仓库任务文件状态，不等于本轮已重新执行 MAEF 原生 recover/check，也不等于正式产品验收。后续实施前应在本地项目工作区使用当前可用 MAEF 版本重新核验，并保留历史记录。

## 4. 目标能力差距

| 目标能力 | 当前基础 | 主要缺口 | 优先级 |
|---|---|---|---|
| 桌面端宿主 | React/Vite UI、Node 服务 | 桌面窗口、sidecar、应用生命周期、安装/升级、系统集成 | P0 |
| AECC Core 边界 | Express 路由和部分服务类 | 领域服务/API 分层、持久化接口、事件契约、客户端无关 | P0 |
| Local Runtime | 本机 Codex 委派和路径绑定 | Runtime registry、健康状态、能力声明、进程管理、Workspace 生命周期 | P0 |
| Workspace/Worktree | 项目 root 绑定 | 安全创建/回收 Git Worktree、多仓库、锁/租约、未提交成果保护 | P0 |
| Codex Provider | 单一已验证版本适配 | Provider capability contract、版本矩阵、统一执行/事件/取消语义 | P0 |
| Claude Code Provider | Agent 类型登记 | CLI 探测、启动、Session、事件、权限、停止和恢复适配 | P1 |
| 愿景/目标模型 | 产品文档 | Vision/Goal/Dependency/Decision 数据模型、版本和迁移 | P1 |
| 目标进度视图 | 项目任务统计 | 树形目标图、DAG、时间线、证据驱动进度 | P1 |
| 用户介入中心 | 委派确认 | 通知/关注/决策/授权统一模型、审批后续状态流 | P1 |
| 项目级编排 | 单次委派 | 持久化跨 Task 状态机、调度、依赖、并发和失败恢复 | P1 |
| 质量闭环 | GitHub PR/CI、MAEF 只读证据 | 独立 Review、失败回流、集成门禁、目标验收证据关系 | P1 |
| Remote Runtime | Ubuntu 单机部署文档 | Agent/Runtime 控制平面、双向认证、远程命令通道、隔离与心跳 | P2 |
| Web 多端 | 当前 Web SPA | 统一身份授权、服务端持久化、远程访问和版本兼容 | P2 |
| 手机端 | 无 | 通知、决策、审批、只读状态及安全认证 | P3 |
| ChatGPT 桌面端 | 无 MCP Server | MCP 工具/资源契约、认证、Secure Tunnel、权限分级与端到端验证 | P2 |

优先级表示产品依赖顺序，不是已批准实施的任务列表。

## 5. 桌面优先的目标架构

### 5.1 客户端与 Runtime 两条轴

| 维度 | 第一阶段 | 后续 |
|---|---|---|
| 客户端 | macOS Desktop | Web、手机、ChatGPT Desktop MCP/App |
| Runtime | Mac Local Runtime | Remote Linux/Cloud Runtime |
| Provider | Codex | Claude Code、其他 Agent |
| Workspace | 本地 Git 仓库与受控 Worktree | 多仓库、远端 Worktree/容器 |

客户端不应直接管理业务状态；Runtime 不应绑定某一种客户端。桌面端是第一阶段的完整研发主工作台，但 AECC Core API 必须为后续 Web、手机和 MCP 客户端保留稳定边界。

### 5.2 推荐的桌面技术路线

建议先验证 **Tauri 2 + 现有 React/Vite UI + Node.js sidecar**：

- 复用当前 React 页面、样式、API 客户端和 Express 服务。
- Tauri 宿主管理窗口、应用菜单、托盘、系统通知、自动启动/退出、单实例和系统权限。
- Node sidecar 承载现有服务和后续 AECC Core/Local Runtime；进程由宿主管理，不能依赖用户手工开终端启动。
- 桌面宿主与 sidecar 使用受控 IPC 或 loopback + 一次性本地凭据；不向 LAN 暴露服务。
- 数据、日志、缓存和秘密迁移到 macOS Application Support/Keychain 等受控位置；不再依赖 cwd 下的 `.data/`。
- 先做 macOS 打包、签名/公证、安装/升级/卸载、退出回收、崩溃恢复、文件授权和自动更新的技术验证，再确定正式技术选型。

Tauri 2 是推荐候选，不代表已完成选型。应避免在没有打包/sidecar 实测前重写服务端。

### 5.3 ChatGPT 桌面端继承路径

采用独立 MCP Adapter 暴露 AECC Core 的受控能力。工具按权限分层：只读查询、提案/草稿写入、需用户确认的执行操作。MCP 不能直接暴露任意 shell、任意路径、通用文件系统或未经确认的 Agent 启动。

ChatGPT 连接方式必须区分宿主：支持本地 STDIO MCP 的桌面宿主可配置本地进程；ChatGPT Apps 自定义 MCP 使用受支持的远程 HTTPS Streamable HTTP，私有本机服务通过受支持 Secure MCP Tunnel 等方式安全连接。不能将 ChatGPT Apps 的远程连接能力误认为可直接访问用户 Mac 的 localhost。

## 6. 推荐实施阶段

### D0：盘点收敛与桌面技术验证

- 保留当前 Web 版本可运行能力。
- 建立架构边界和桌面应用技术验证分支。
- 验证 Tauri 2 + Node sidecar 启停、端口/IPC 安全、应用数据目录、macOS 打包。
- 验证当前 GitHub、MAEF、Codex、资源中心和委派功能在桌面壳中的复用情况。
- 产出桌面技术验证结论和 Core/Runtime 拆分方案。

### D1：桌面版 Local Runtime

- 统一 Core API 和服务生命周期。
- 形成 Local Runtime 注册、健康、能力、启动/停止和恢复接口。
- 建设 Workspace/Worktree 管理器，安全创建、绑定、隔离和回收。
- 抽象 Codex Provider，补充 Claude Code Provider 的接口验证和最小执行路径。
- 完成桌面安装、升级、日志、通知和安全权限体验。

### D2：愿景目标与研发闭环

- Vision/Goal/Dependency/Decision 模型。
- 目标树、目标成熟度和证据驱动进度。
- 动态需求影响分析、用户介入中心。
- 跨 Task 编排、测试、独立 Review、修复、PR/CI 和交付闭环。
- 持久化控制器与跨 Session 恢复。

### D3：Remote Runtime 与 Web

- Remote Runtime Agent/Worker、身份认证、心跳、能力协商、任务通道和安全隔离。
- 桌面端连接本地或远端 Runtime；同一个项目/任务可显式选择执行位置。
- Web 客户端复用 Core API；引入用户身份、项目授权、审计和远程访问保护。

### D4：手机端与 ChatGPT 桌面端

- 手机端优先支持状态、通知、风险、决策和审批。
- MCP Adapter 提供项目上下文和受控操作；通过适用的本地 MCP 或 Secure MCP Tunnel 接入 ChatGPT。
- 验证授权、工具元数据更新、连接失效和重复请求保护。

## 7. 关键架构决策与待验证事项

| 事项 | 当前建议 | 验证/决策条件 |
|---|---|---|
| 桌面框架 | Tauri 2 候选 | Node sidecar、签名公证、更新和权限的 macOS 实测 |
| Core 部署 | 桌面宿主管理本地 Node 服务 | 进程生命周期、IPC、凭据、崩溃恢复验证 |
| 数据存储 | 先定义存储接口；单机可先本地事务型存储 | 多客户端并发和远端部署前重新评估，不直接沿用 JSON 单进程限制 |
| Workspace | 独立 Worktree manager | 正确处理 .git 文件、common dir、路径逃逸、清理和未提交改动 |
| Runtime 协议 | 本地/远程统一 Runtime contract | 认证、心跳、能力协商、版本兼容和断连恢复 |
| Provider | Codex/Claude 独立 Adapter | 每个 Provider 单独验证启动、事件、取消、权限、恢复和资源字段 |
| ChatGPT | MCP Adapter | 具体 ChatGPT surface、账户权限、Secure Tunnel 和工具发布条件 |

## 8. 风险与禁止误判

1. **桌面壳不等于桌面产品：** 必须验证应用生命周期、数据目录、权限、升级和 Runtime 管理。
2. **Web 本地服务不等于 Remote Runtime：** 远程执行需要独立身份、协议、隔离和审计。
3. **Agent 注册不等于 Provider 可用：** 每个平台都必须有真实接口和端到端执行证据。
4. **Workspace 路径绑定不等于 Worktree 管理：** 需要独立的 Worktree 身份和生命周期安全。
5. **PR/CI 成功不等于正式验收：** 继续沿用既有证据边界。
6. **MCP 不等于绕过授权：** ChatGPT 发起的操作仍由 AECC 控制策略判定。
7. **目标树不能取代项目仓库 Backlog：** AECC 维护跨 Task 目标与协调，项目/MAEF 仍保留各自权威记录。

## 9. 本轮范围与后续

本轮完成的是基于 main 的静态现状盘点和差距分析，并将桌面优先、多终端与 Runtime 解耦纳入产品目标。尚未修改运行时代码、执行真实桌面打包、启动 Claude Code、建立远程 Runtime 或实现 MCP Server。

下一步应先完成 D0 桌面技术验证和 Core/Runtime 边界设计，再依据验证结果拆分有依赖关系的 MAEF Task/Issue。不要提前创建大批实施任务或直接重构当前稳定路径。
