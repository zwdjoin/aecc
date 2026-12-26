# AECC Core 设计包一致性审查记录

 > 版本：Review Record 1.0  
> 范围：Domain Model、Lifecycle、Commands/Events、Aggregates/Transactions、SQLite、Current Implementation Mapping、E2E Validation。  
> 审查方式：基于 GitHub 分支文件的静态交叉核对；不声称由未执行的 Agent/工具完成独立外部评审。  
> 结论：主要模型边界已统一；少数实现前约束必须通过真实 Provider/Runtime 和实际用户数据验证。

## 1. 已修订的问题

| 发现 | 修订 |
|---|---|
| Requirement/Backlog 可能形成 AECC 与项目仓库双重权威 | 引入 Project + artifact type 的 Source-of-Truth Policy；默认外部 Reference/Projection，AECC-owned 必须显式配置 |
| Stage 可能形成第二套与 Goal 重叠的对象 | Stage 统一作为 Goal kind；阶段入口/退出条件和验收放在 Goal Version；支持并行 Stage Goal |
| Goal maturity 与 execution status 容易混合 | 拆为独立状态维度 |
| Requirement lifecycle 与 verification 容易混合 | 拆为独立维度，Verified 必须有 Evidence |
| Worker 与 Agent 容易被视为同一个执行进程 | Worker 表达责任/委派，Agent 表达 Provider 执行主体；增加 WorkerAgentAssignment |
| Session 与 Run 容易形成错误的一对一假设 | 增加 SessionRunLink，允许无 Session Run、多 Session Run 和 Session 跨 Run 延续 |
| Grant 单次使用与可重复使用混淆 | 通过 GrantUsage 记录消费；只有限次授权耗尽才进入 Exhausted |
| AECC Task 与 MAEF Task 可能互相复制状态 | 增加 TaskEngineeringLink，只保存显式关联，MAEF 仍拥有单 Task 工作流 |
| Goal Tree 结构版本没有明确持久化对象 | 增加 GoalTreeRevision，仅结构变更递增，进度事件不复制整棵树 |
| Outbox/外部调用可能误认为单事务 | 明确本地短事务 + Outbox + Adapter + Reconciliation，不在数据库事务中调用 Provider |
| Workspace Lease 过期可能被误判为安全释放 | 增加 generation/fencing 语义；TTL 过期必须先核验进程和 Git 状态 |
| 资源预算与观测可能混淆 | 区分 advisory/enforced，保留 cumulative snapshot/delta 和 real/simulated/unknown |
| 现有 Agent Registry 有 Claude 平台枚举，可能被误报为完整 Provider | 明确 Claude Provider Adapter 尚不能由枚举字段推断为已实现 |

## 2. 跨文档一致性检查

检查范围：
- 核心对象名称和归属；
- Stage / Goal 的统一建模；
- TaskEngineeringLink、WorkerAgentAssignment、SessionRunLink 的关系；
- GrantUsage 和 Grant lifecycle；
- Goal/Requirement 状态维度；
- Unknown / Reconciliation 行为；
- SQLite 表与领域关系覆盖；
- 当前代码现状与目标架构的状态边界；
- E2E 正常/异常/安全/恢复场景。

PR #16 最终 Head `c09f7c39b82ab888b17da88234fe39ddee54c71b` 的 GitHub Actions CI 已全部成功；PR 已于 2026-12-26 以 squash commit `a815bd904464568857cf8646dee57959a2159946` 合并。当前记录反映合并前设计审查和合并后的静态复核。文档语法检查不等同于 Mermaid 渲染、SQL 执行或产品运行测试。

## 3. 必须保留为实现前验证的问题

1. **Codex/Claude Provider 实际基数：** Worker-Agent、Agent-Session、Session-Run 的关系需用真实 Provider 版本/Runtime 合约测试确认。当前模型采用显式关联实体以避免提前假设一对一。
2. **Source-of-Truth Adapter 写回：** GitHub、项目仓库和未来项目工具的 ETag/commit/version、冲突检测和回读语义需逐 Adapter 验证。
3. **SQLite 驱动与版本：** WAL、同步级别、partial index、备份 API、migration DDL 和目标 macOS 打包版本需要实际验证。
4. **本地 Workspace fencing：** 本地文件系统/进程无法仅凭数据库 Lease 完成强 fencing；需要本机 Core 单写入协调、Runtime 命令 generation 校验和回收核验。
5. **真实 JSON 数据盘点：** 本次未访问开发机实际 .data 文件；记录数量、损坏率、敏感数据和旧格式兼容性仍 Unknown。
6. **macOS Desktop/ChatGPT Desktop：** 当前 Web + Node 服务不能被视为原生桌面宿主；需单独做桌面技术和集成架构验证。

## 4. 设计阶段验收判断

| Gate | 判断 | 说明 |
|---|---|---|
| G1 Domain | 通过首轮一致性检查 | 对象、Stage、权威源、MAEF 边界已明确 |
| G2 Lifecycle | 设计已形成 | 状态维度和 Unknown/Recovery 规则明确，需转换测试 |
| G3 Commands | 设计已形成 | 命令/事件/查询和 Adapter 契约明确 |
| G4 Consistency | 设计已形成 | 聚合、事务、并发、Outbox/Lease 已定义 |
| G5 Persistence | 逻辑设计已形成 | Schema 目录完整度需在实现前由 SQL migration tests 验证 |
| G6 Compatibility | 静态代码映射已形成 | 运行时 JSON 数据盘点未完成 |
| G7 E2E | 验收场景已形成 | 尚未在真实 Provider/Runtime 上执行 |
| G8 Review | CI PASS；PR 已合并 | 本轮静态审查评论已记录；未取得不同 GitHub 身份的独立 APPROVE。运行时验收仍待实施阶段 |

## 5. 设计阶段最终退出条件

以下事项完成后，才可将 Draft 升级为 Baseline：
- PR CI 全部通过（最终 Head 的 verify checks 均 SUCCESS）；
- GitHub PR 内容和文档内部链接回读一致；
- 合并前已完成文档/领域静态复核，未发现阻断项；GitHub 账号身份与 PR 作者相同，因此未伪称独立账号 APPROVE；
- 关键未决项明确标记为实现阶段验证项，而非被伪装为已解决；
- 用户认可设计基线后，再单独授权实现阶段。

本审查不批准 SQL/ORM 实施、旧 JSON 写路径切换、自动运行权限扩大或破坏性迁移。
