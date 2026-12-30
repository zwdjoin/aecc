# AECC 项目决策登记

本目录是 AECC 项目级重要决策的权威索引。项目愿景、冻结需求基线、已批准 ADR、决策状态和变更历史均由 AECC 自身维护。AECC 必须能够独立发现、加载和执行这些决策，不依赖 MAEF、特定 Agent、Skill、CLI 或外部服务。MAEF 可以作为可选工程增强读取本目录，但不拥有决策、不维护权威副本，也不是 AECC 的运行或研发前置条件。

## 当前入口

| 资料 | 用途 | 状态 |
|---|---|---|
| [ADR-0001 Runtime Principal 与 Authorization Context](../architecture/ADR-0001-runtime-principal-and-authorization-context.md) | Provider-neutral 身份/授权架构提案 | PROPOSED；不是首发身份方案批准 |
| [ADR-0002 首个可用版本：单用户、本地优先](ADR-0002-first-usable-version-single-user-local-first.md) | 首发产品范围、明确非目标和 Golden Path | APPROVED |
| [ADR-0003 AECC 独立决策加载与 MAEF 可选集成](ADR-0003-aecc-independent-decision-loading-and-optional-maef.md) | AECC 自有 ADR 加载入口、独立性和可选集成边界 | APPROVED |

## 信息类型

- **Fact（事实）**：由当前代码、Git、测试、CI、PR 或外部权威来源核验；应记录来源、版本/提交和观察时间。动态事实必须重新读取权威来源，不能把旧报告当作当前状态。
- **Decision（决策）**：由有权主体明确批准、状态为 APPROVED 且仍在适用范围内的正式结论。
- **Proposal（提案）**：Agent、Reviewer 或参与者提出但尚未批准的建议。提案、Backlog、Issue 标签、草案或代码现状都不会自动成为决策或实施授权。

## 决策状态

- **PROPOSED**：待评审/待批准，不得作为已批准产品要求。
- **APPROVED**：有明确批准来源的有效决策。
- **REJECTED**：已明确拒绝；保留记录，不能重新包装成当前推荐方案。
- **SUPERSEDED**：已被后续决策取代；保留历史并链接替代项。

状态变更必须记录批准主体/来源、日期和替代关系，不覆盖历史决策。

## 决策优先级与冲突处理

1. 平台安全、工具权限和当前有效授权决定哪些操作可执行；文档不能授予额外权限。
2. 用户最新明确决定是产品范围与取舍的最高决策来源。
3. 冻结需求基线继续有效；若新决定与其存在实质冲突，必须提出 Change Proposal 并完成基线变更流程，不得静默覆盖基线。
4. 适用的 APPROVED ADR 约束设计和实现；与更高层决策/基线冲突时先报告冲突并走变更流程。
5. 研发计划、Backlog 和 Task 细化执行范围，不得自行改变上层目标或决策。
6. 当前代码结构是实现事实，不是产品方向或需求批准。
7. Agent 自行提出的建议始终是 Proposal，不能因写入文档、Issue 或 ExecutionPlan 自动升级。

如果某计划与有效决策冲突，停止受影响的计划项，列出决策 ID、冲突、影响和需要的决策；无依赖且已授权的其他工作可以继续。不得为了让计划通过而改写决策、冻结基线或授权边界。

## AECC 原生加载机制

- 根目录 `AGENTS.md` 是进入 AECC 仓库的引导入口，必须指向本索引。
- 本 README 是唯一导航入口；ADR 正文统一存放在本目录，采用 `ADR-NNNN-*.md` 命名。
- 新会话/新 Task 先读 `AGENTS.md` 与本索引，再按任务范围读取有效 ADR；恢复、压缩或切换工作区后重新核对决策状态和当前 Git 版本。
- 规划、架构、需求范围、安全边界、公共契约和验收标准变更必须读取所有相关 ADR；普通局部编码只加载相关决策，避免无意义地重复读取全部历史。
- 索引链接缺失、编号冲突、状态不一致或决策文件不可读时，必须报告并停止受影响的工作，不得静默跳过。
- 加载机制由 AECC 仓库结构和通用 Agent 仓库指引实现；不依赖 MAEF、MAEF Skill/CLI、外部数据库或运行时服务。

## 何时读取

- 每个新会话/新 Task 接手时：先读根目录 AGENTS.md、本索引和当前任务相关的 ADR。
- 上下文压缩、Session 恢复或工作区切换后：重新核对本索引、相关决策状态和 Git 当前事实。
- 生成/大幅调整首发计划、ExecutionPlan 或架构方案时：读取所有与当前目标相关的有效决策。
- 修改产品范围、公共契约、数据模型、安全边界或验收条件时：检查相关 ADR 与冻结基线。
- 普通局部编码不必每条消息重复读取全部 ADR；引用任务相关决策即可。

## 新增与维护规则

1. 先查现有 Vision、Requirement、ADR、Backlog、Issue 和报告，确认没有重复权威来源。
2. 只有影响产品范围、长期架构、公共契约、安全边界或重要长期取舍的决定才单独建 ADR；普通实现细节留在 Task/PR。
3. ADR 至少包含：状态、日期、决策主体/来源、适用范围、背景、备选方案、决定、理由、后果、明确非目标、关联资料和验证要求。
4. 用户未批准的内容必须保持 PROPOSED；Agent 不得自行标记 APPROVED。
5. 被替代的决策保留原文并标记 SUPERSEDED，链接替代 ADR；不得删除历史决策。
6. 本目录只登记决策正文与索引，不复制完整需求、Task、运行日志、测试证据或项目状态。
7. 需求、实现授权、Task 完成、测试通过、PR 合并和正式产品验收是不同事实，不得相互推导。

## 关联权威资料

- [AECC 产品需求基线 AECC-PRB-1.0](../PRODUCT-REQUIREMENTS-BASELINE.md)：Frozen，不得直接修改。
- [首个可用版本研发计划](../AECC-FIRST-USABLE-VERSION-PLAN.md)：按当前有效决策维护的实施路线。
- [首个可用版本 Backlog](../AECC-FIRST-USABLE-VERSION-BACKLOG.md)：候选能力与依赖，不是授权清单。
- [AECC #85 项目决策登记与决策感知规划](https://github.com/zwdjoin/aecc/issues/85)：结构化产品能力的后续 Backlog。
- [MAEF #170 项目决策遵循与跨会话恢复检查](https://github.com/zwdjoin/maef/issues/170)：可选的单 Task 工程增强；不构成 AECC 的依赖、决策加载入口或验收前置。
