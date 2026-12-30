# ADR-0002：AECC 首个可用版本采用单用户、本地优先模式

- 状态：APPROVED
- 决策日期：2026-12-30
- 决策主体：用户（项目产品决策）
- 适用范围：AECC 首个 CLI-first 可验证版本及后续完整桌面首发
- 需求基线：AECC-PRB-1.0（Frozen；本 ADR 不修改其正文）
- 关联路线：AECC 首个可用版本研发计划
- 关联架构决策：ADR-0003（AECC 独立决策加载与 MAEF 可选集成）

## 背景

AECC 已经实现 Principal、Membership、Grant、LocalRuntime、Agent Binding、项目授权和首次 Owner 初始化等领域/服务能力。此前的首发计划将可信 HumanUser、Owner Bootstrap、Grant 生命周期、Keychain/IPC 等内容放在 P0/P6，后续会话因此容易把已有领域模型和技术选项误判为首发产品必须交付的用户功能或基础设施。

用户已明确首个版本只有一个本地实际使用者，不需要注册、登录或多用户管理。首发价值应来自真实研发闭环，而不是先建设账号平台或复杂本地安全基础设施。

## 决策

### 1. 产品形态

首个可用版本采用**单用户、本地优先（Local-first）**模式，面向当前本机使用者提供项目管理和受控本地研发执行能力。

首个可验证版本采用 **CLI-first**：先以 CLI 自动初始化本地运行环境和必要数据，完成单用户本地 Core 与真实 Codex 研发闭环，不开发新的 UI、Tauri Workbench 或桌面宿主。已存在的界面能力继续保留，不成为该里程碑的前置。

完整桌面首发是后续里程碑：复用已验证的 Core，完成 macOS 桌面宿主、安装、升级、恢复和界面；首次启动直接进入 AECC 主界面。两个里程碑均不要求创建账号、注册、独立登录或 Owner 初始化向导。此为实施顺序澄清，不改变冻结 PRB 的桌面完整产品交付要求。

### 2. 首发明确不建设

- 用户注册、独立登录页面或账号密码体系。
- 多用户邀请、成员注册、成员管理和多租户权限产品流程。
- Owner 创建向导或要求用户手工创建 Owner 账号的首次启动流程。
- 独立身份认证服务。
- 为了抽象而预先建设完整的本地身份提供商平台。
- 将独立 IPC 框架或 macOS Keychain 设为首发无条件前置任务。
- 复杂、常驻的多 Agent Team/Bot 自动编排。

### 3. 必须保留的最小安全要求

单用户不等于无安全边界。首发仍必须：

- 不信任浏览器或普通客户端自行声明的用户名、Principal ID、角色或权限。
- 保护本地 API 和 Sidecar 调用边界，避免未经允许的本地/远程调用。
- 限制 AECC 和 Codex 对项目仓库、Worktree 及文件系统的访问范围。
- 保护 Provider/GitHub 凭证，不将 Secret 暴露给前端、日志、Git 或模型上下文。
- 对高风险、破坏性和不可逆操作保留必要的显式确认。
- 保证过期执行者不能继续使用已失效的 Workspace/Lease 写入。
- 按冻结基线 MVP-FR-022 复用并验证受保护操作的授权主体、动作、资源、用途、期限、限制、撤销、审计以及子权限不超过父授权；不因为单用户或 CLI-first 而豁免。

实现时优先复用操作系统用户权限、CLI 的可信进程边界和 AECC 已有授权逻辑；后续桌面阶段复用宿主原生能力。具体 IPC 传输、进程间凭证或秘密存储方案按实际威胁模型和运行需求选择，不在本 ADR 中预先指定技术实现。

### 4. 身份、授权与现有领域模型的处理

- 当前操作系统登录会话和实际 CLI/桌面宿主可信进程边界是相应里程碑的单用户运行前提；不得仅凭客户端传入一个用户名或 Principal ID 建立信任。
- 已有 Principal、Membership、Grant、LocalRuntime 和 Agent Binding 模型可以保留并按实际执行路径复用，但模型存在不代表必须开放完整账号生命周期或管理 UI。
- 首发只实现真实业务操作所需的最小本地调用信任和项目/操作权限检查；不以完整多用户身份平台作为 Golden Path 前置。
- 如果现有 fail-closed 默认启动路径阻止首发必需的单用户操作，应先设计并验证最小本地可信调用方式；不得直接开放无认证 API，也不得因此扩展成注册/登录产品。

### 5. 凭证与 Keychain

- 优先复用 Codex CLI、GitHub CLI 或相应 Provider 已有的认证和凭证机制，不复制一套账号密码管理。
- AECC 不持久化保存自有敏感凭证时，不因 Keychain 尚未接入而阻断首发。
- 只有 AECC 自身确实需要持久化保存敏感凭证时，才使用 macOS Keychain 或适当的系统秘密存储，并验证访问范围、日志脱敏和恢复行为。

### 6. 首发研发能力范围

首发优先打通一条真实、可恢复的研发闭环：

Project / Vision / Goal / Requirement → Task → ExecutionPlan → 用户确认执行 → Local Runtime / Workspace → 真实 Codex → Run / Attempt / Events → Test → Independent Review → Fix / Regression → PR / CI → Evidence → Acceptance。

- 首发至少支持一个经过真实验证的 Codex Provider。
- 默认单 Agent；独立 Review 可以采用单独上下文或人工评审，不要求通用 Team Template。
- Worktree 隔离、未提交成果保护、Run 恢复、真实测试和证据追溯属于首发核心能力。
- Claude Provider、Remote Runtime、多用户协作、复杂多 Agent 编排和高级自动化不作为首发阻塞。
- MAEF 不属于 AECC 首发运行依赖；AECC 的项目决策与 ADR 加载由 AECC 仓库自身提供。

## 明确不代表

- 本 ADR 不取消 AECC-PRB-1.0 中适用的安全、授权、审计、数据保护和质量要求。
- 本 ADR 不授权开放任意本地 API、绕过项目授权或取消文件系统隔离。
- 本 ADR 不宣告现有 Principal/Membership/Grant 实现已完成真实生产验收。
- 本 ADR 不宣告 Codex 真实执行、Worktree 物理隔离或 macOS 桌面交付已经通过。
- 本 ADR 不选择具体 IPC 技术、Keychain 封装或 Tauri Sidecar 实现方案。
- 本 ADR 不自动授权产品代码实施、数据库迁移、PR 合并或版本发布。

## 备选方案

### A. 首发先完成完整身份与账号体系

不采用。与单用户首发目标不匹配，会把研发资源投入注册、登录、Owner 生命周期和多用户权限产品，而不是真实研发闭环。

### B. 完全取消本地信任与权限边界

不采用。单用户应用仍可能被浏览器页面、其他本地进程、错误配置或越权的 Provider 操作影响；必须保留最小安全边界。

### C. 预先建设独立 IPC 框架和完整 Keychain 集成

不作为默认方案。只有当实际桌面宿主、Sidecar 或凭证持久化需求证明现有原生能力不足时，才选择相应最小机制。

### D. 保留现有身份/授权领域模型，但不将完整用户生命周期列为首发功能

采用。最大化复用既有实现，避免破坏已完成代码；仅为首发真实执行路径补齐必要的本地信任和授权接线。

## 影响

- 首发 P0 从“可信用户/Owner 身份平台建设”调整为“默认 Core 启动、自动初始化、单用户本地调用信任和必要操作授权”。
- P0–P3 优先验证 CLI-first Core Golden Path；P6 为后续完整 macOS 桌面首发，保留桌面生命周期、安装升级和数据恢复。Keychain 与独立 IPC 按实际需求选择，不是无条件前置。
- P5 的 Bot/Team Template 不作为首发发布门禁，先以单 Agent Golden Path 验证产品价值。
- 真实 Codex Provider、Worktree 物理安全、Run/Attempt 持久化与恢复、测试/Review/PR/CI/Evidence/Acceptance 成为首发研发重点。
- 现有 Principal、Membership、Grant 等实现继续保留；后续多用户或远程能力可在明确产品决策后扩展。

## 与冻结需求基线的关系

AECC-PRB-1.0 保持原样和 Frozen 状态。本 ADR 是用户对首发产品范围、非目标和实施优先级的明确决策，不直接修改 PRB 文件或其历史。

若后续审查发现本 ADR 与 PRB 的明确条文存在实质冲突，必须创建 Change Proposal，说明影响并由用户决定是否发布新基线；Agent 不得自行选择忽略任一权威来源。

## 验证要求

1. 新会话读取 AGENTS.md 和本目录索引后，能正确复述首发单用户、本地优先边界。
2. 首次启动不要求注册、登录或 Owner 向导。
3. 浏览器自报身份、伪造 Principal/权限和越权项目操作被拒绝。
4. CLI 本地 Core 调用及后续桌面宿主通信分别使用经过威胁分析的最小可信机制；不得仅凭 loopback 就宣称可信。验证授权期限、限制、撤销、审计及父子权限边界。
5. 首发真实 Codex、Workspace、Run、测试、Review、PR/CI、Evidence 和 Acceptance 按首发验收计划分别提供真实证据。
6. Keychain 只有在 AECC 自有敏感凭证持久化时才成为适用验收项。
7. PRB 文件未修改，所有与其潜在冲突均通过正式变更流程处理。
8. CLI-first 里程碑在无 MAEF 的情况下通过核心构建、测试和真实 Golden Path；不以桌面 UI/Tauri 作为该里程碑验收项。完整桌面首发仍需按冻结基线单独验收。
