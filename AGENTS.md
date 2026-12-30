# AECC 仓库协作约束

开始任何产品规划、架构设计、需求拆解或实现前，先核对当前 Git 基线和本文件引用的权威资料。不要仅凭代码结构、旧会话摘要或 Agent 自己的建议推断产品方向。

## 项目方向与决策（强制）

- 首先阅读 [项目决策登记](docs/decisions/README.md)，再按当前任务读取相关 APPROVED ADR；这是 AECC 自身的原生入口，不依赖 MAEF 或其他 Skill/CLI。
- AECC 首个可交付版本的权威范围决策见 [ADR-0002：单用户、本地优先](docs/decisions/ADR-0002-first-usable-version-single-user-local-first.md)。
- 首发采用单用户、本地优先模式：不建设注册、独立登录、多用户邀请/成员管理或 Owner 创建向导；首次启动自动初始化并直接进入主界面。
- 不得把现有 Principal、Membership、Grant 等领域模型的存在推导成首发必须建设完整身份平台。
- Keychain 和独立 IPC 框架不是首发无条件前置；根据实际凭证持久化需求和威胁模型选择最小实现。
- 首发优先打通一个真实 Codex Provider 的端到端研发闭环，默认单 Agent；Claude、Remote Runtime、多用户和复杂多 Agent 编排不作为首发阻塞。
- 单用户不等于无安全要求：不得信任客户端自报身份，不得绕过本地 API/项目授权、凭证保护、Worktree containment 或执行者 fencing。

## 决策与信息类型

- 区分 Fact（有来源、版本和观察时间的可核验事实）、Decision（有权主体明确批准的有效结论）和 Proposal（尚未批准的建议）。
- Agent 的建议、Backlog、Issue 标签、代码现状和未批准草案不得自动成为产品决策、需求或实施授权。
- 若计划与 APPROVED ADR 冲突，停止受影响的计划项，报告决策 ID、冲突和影响；不得重新包装已否决方案。无依赖且已授权的其他工作可继续。
- 若决策与冻结需求基线 AECC-PRB-1.0 存在实质冲突，先提出 Change Proposal；不得静默修改冻结文件或自行判定豁免。
- 只有用户明确批准才能将 PROPOSED 决策标为 APPROVED 或改变现有决策。

## 研发与资料管理

- AECC-PRB-1.0 是冻结需求基线，未经正式变更流程不得修改。
- 首发计划与 Backlog 必须遵循有效 ADR；计划和 Backlog 不等于实施授权。
- 复用 AECC 自身现有 Project、Goal、Requirement、Task、Run、Evidence、Acceptance 能力，不重复建设状态机。
- AECC 必须在 MAEF 未安装、未配置或不可用时独立规划、开发、测试和运行；MAEF 仅是可选的单 Task 工程增强，不是 AECC 的依赖。
- AECC 项目决策的权威来源始终是本仓库的 docs/decisions；不得要求通过 MAEF 加载 ADR，不得将决策副本或批准权交给 MAEF。
- MAEF 集成必须可选、可关闭、故障隔离；核心功能与核心测试不得以 MAEF 可用为前提。
- 每个新 Task 先检查已有实现、测试、Issue 和有效决策，避免重复开发。
- 重要决策写入 ADR；普通实现细节写入原 Task/PR，不为每次会话创建新文档。
- 保留未提交成果、历史证据和其他 Agent 写集；所有研发在正式持久化工作区执行，不在临时会话/工作区进行代码开发。
