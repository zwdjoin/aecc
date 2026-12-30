# AECC 项目决策登记

本文件是 AECC 项目级决策的唯一导航索引；各 ADR 正文是对应决策的权威来源。项目愿景、冻结需求基线、决策和变更历史由 AECC 自身维护。根目录 `AGENTS.md` 仅保存简明全局约束与加载入口。AECC 原生加载不依赖 MAEF、特定 Agent、Skill、CLI 或外部服务。

## 决策索引

| 决策 | 状态 | 适用范围 | 摘要 |
|---|---|---|---|
| [ADR-0001 Runtime Principal 与 Authorization Context](../architecture/ADR-0001-runtime-principal-and-authorization-context.md) | PROPOSED | 专题：身份与授权 | Provider-neutral 身份/授权架构提案，尚非批准方案 |
| [ADR-0002 首个可用版本：单用户、本地优先](ADR-0002-first-usable-version-single-user-local-first.md) | APPROVED | 首发与验证里程碑：产品范围、规划、实现与验收 | 单用户、本地优先；先 CLI-first 验证再完整桌面首发 |
| [ADR-0003 AECC 独立决策加载与 MAEF 可选集成](ADR-0003-aecc-independent-decision-loading-and-optional-maef.md) | APPROVED | 全局：所有 AECC 任务 | AECC 独立决策加载、核心能力与可选集成边界 |

- **全局**：所有新会话和新 Task 必须加载有效正文。
- **首发/专题**：任务涉及该范围时必须加载有效正文；涉及多个范围时合并加载。
- **PROPOSED / REJECTED / SUPERSEDED**：不是当前有效约束；仅为评审、追溯或理解替代关系时按需读取。
- 索引摘要用于选取资料，不替代 ADR 正文；状态与正文不一致时按冲突处理规则处理。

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

## AECC 原生加载机制与读取时机

根目录 `AGENTS.md` → 本索引 → 有效全局 ADR + 任务相关 ADR 正文。

| 时机 | 读取要求 |
|---|---|
| 新会话、新 Task、首次进入工作区 | 核对 Git 基线，读取根入口、索引、全部 APPROVED 全局 ADR 和任务相关 APPROVED ADR |
| 上下文压缩、会话恢复、工作区切换 | 重新核对根入口、索引、当前 Git 版本及相关 ADR；重新加载已变化、遗漏或上下文不再保留的正文 |
| 规划或调整产品范围、架构、安全边界、公共契约、数据模型、验收 | 加载所有新增涉及范围的有效 ADR，并核对冻结基线 |
| 同一任务的普通连续工作 | 复用仍有效的已加载正文；仅在范围或版本改变时补充读取，不必每条消息重复加载 |

- 若宿主不会自动发现根 `AGENTS.md`，Agent 接手任务时须主动读取。仓库指引本身不是已实现的运行时强制拦截。
- 新增 ADR 统一存放于 `docs/decisions/ADR-NNNN-*.md`。既有 ADR-0001 保留原 `docs/architecture/` 位置，由本索引链接，避免破坏历史引用。
- 索引链接缺失、编号冲突、状态不一致或决策文件不可读时，报告并停止受影响的工作，不得静默跳过。
- 加载依据是 AECC 仓库内文件、适用范围及当前 Git 版本，无需 MAEF 或外部服务；MAEF 仅可选地只读消费权威决策。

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
