# AECC Core 聚合、事务与并发设计

> 版本：Aggregates & Transactions Draft 0.1  
> 状态：设计草案；不等于实施授权。  
> 部署基线：首期模块化单体、单用户桌面优先、单机事务存储；为 Remote Runtime 和未来多客户端保留明确协议边界。

## 1. 目标与约束

- 明确每个命令的原子一致性边界。
- 避免 Project 巨型聚合和跨域长事务。
- 防止并发 Session、Agent、Runtime 对同一 Workspace 或 Task 造成破坏。
- 外部 Provider、GitHub、Runtime、MAEF 调用不进入数据库事务。
- 通过乐观并发、幂等记录、Outbox、Lease 和 Reconciliation 实现可恢复性。
- 首期不引入分布式事务、消息队列、微服务或全量 Event Sourcing。

## 2. 聚合边界

聚合边界表示需要在一个本地事务中保持的不变量，不要求一聚合一张表或一服务。

| Aggregate Root | 同步一致性范围 | 跨聚合关系 |
|---|---|---|
| Project | Project identity、project settings、source-of-truth policy pointer | Repository、Vision、Goal 等通过 project_id 关联 |
| Vision | Vision Version、current approved version pointer | Goal 通过 vision_id/version 引用 |
| Goal | Goal Version、父节点、成熟度/执行状态、Acceptance Criteria | GoalRequirement、GoalDependency、TaskGoalLink 由规划服务协调 |
| Requirement (AECC-owned only) | Requirement Version、Lifecycle、Acceptance Criteria | 外部需求为 Reference/Projection，不形成 AECC 写聚合 |
| Task | Task Version、Work Status、DoD、验收基线 | TaskDependency、TaskWorkspace、WorkAssignment 独立关联 |
| Change Proposal | Proposed Change Set、Review Outcome | Decision 是独立不可变记录 |
| Team Template | Template Version、成员/交接策略定义 | Team Instance 引用不可变版本 |
| Team Instance | 成员快照、Worker 责任、状态 | WorkerAgentAssignment 独立关联 |
| Runtime Node | Node identity、registration/revocation、latest observation pointer | Capability Snapshot 独立追加 |
| Workspace | Lifecycle、generation、lease owner/version、safety state | WorkspaceRepository、TaskWorkspace、Run links 由 Workspace service 协调 |
| Run | ExecutionPlan reference、Run Status、result pointer、reconciliation status | SessionRunLink、EvidenceLink、Agent events 独立追加 |
| Grant | Scope、constraints、validity、consumption/revocation | Audit Record 独立追加但与 Grant 变更同事务写入 |
| Intervention | Attention status、resolution summary | Decision/Grant/Run 仅引用 |
| Project Document | Document Version、publication pointer | Artifact/Evidence/Knowledge Relation 独立引用 |
| Knowledge Article | Article Version、verification metadata | Knowledge Relation 独立关系 |

## 3. 为什么不把 Project 或 Goal Tree 做成巨型聚合

一个 Project 可能拥有大量 Goal、Task、Run、Workspace、文档和 Agent Event。将其放在单一聚合会造成：
- 任意 Task 状态变化都竞争同一个 Project Version；
- 一个 Goal 的细化锁住整个项目；
- 外部事件洪泛造成写入争用；
- 多 Runtime/远程客户端无法安全并发。

因此：
- Project 只拥有身份、设置和策略引用。
- Goal 每个节点独立聚合；树结构约束由规划应用服务在事务中校验父节点和结构版本。
- Task 独立聚合；依赖图通过专用服务做环检测和版本校验。
- Project Overview、Goal Tree、进度等是查询投影，不是聚合根。

## 4. 事务边界

### 4.1 本地原子事务

以下变更必须在一个 SQLite 事务内完成：

- 聚合 State 更新 + aggregate_version 递增 + Domain Event append。
- 外部命令登记 + Idempotency Record + Outbox Record。
- Grant 消费/撤销 + 对应 Audit Record。
- Workspace Lease 获取/续租/释放 + Workspace generation/version 检查。
- Document Version 创建 + current version pointer 更新。
- Evidence 验证状态变更 + verifier/audit 记录。

### 4.2 不允许的事务模式

- 不在 SQLite transaction 中调用 Codex、Claude、GitHub、Runtime 或 MAEF。
- 不在一个事务中锁住整个 Goal Tree 完成复杂规划。
- 不等待 Agent/CI 执行期间保持数据库事务打开。
- 不因 Outbox 重投就直接创建第二个 Run。
- 不把跨系统多步操作伪装成原子事务；使用 Saga/Process Manager 记录阶段和补偿动作。

### 4.3 跨聚合业务流程

跨聚合流程由 Application Service/Process Manager 协调，采用短事务：
1. 读取相关聚合及版本；
2. 校验不变量、授权和依赖；
3. 写入一个或少量聚合变化及 Outbox；
4. 提交；
5. 执行异步外部步骤；
6. 根据外部结果进入下一短事务；
7. 失败时保留中间状态，允许恢复或人工介入。

## 5. 乐观并发与版本

每个可变聚合具有单调递增的 aggregate_version。命令必须携带 expected_version：
- 匹配：执行状态迁移并 +1；
- 不匹配：返回 StaleVersion，不覆盖新数据；
- 对纯追加记录（如 Provider Event）使用 source event ID/sequence 去重；
- 对外部源写回还需 source_version/ETag，避免覆盖用户在 GitHub/项目仓库的新修改。

SQLite 首期使用条件更新（例如 `UPDATE ... WHERE id=? AND version=?`）并检查受影响行数。不要依赖长时间读锁保护 Agent 执行。

## 6. 幂等性

Idempotency Record 最小字段：
`idempotency_key`、`command_type`、`payload_hash`、`project_id`、`status`、`result_reference`、`created_at`、`expires_at`。

规则：
- 同 key + 同 command type + 同 payload hash：返回原命令结果/当前进度。
- 同 key 但 payload 不同：IdempotencyConflict。
- key 在执行中：返回 Pending，不创建重复操作。
- 对外部系统传递稳定的 idempotency key；若 Provider 不支持，AECC 必须在重试前执行 Reconciliation。
- 保留期限覆盖最大重试/对账窗口；对不可逆外部操作按审计策略长期保留。

## 7. Transactional Outbox 与 Inbox

### 7.1 Outbox

Outbox 与业务状态在同一事务写入。字段：
- outbox_id、event_id、destination、message_type、payload_version；
- idempotency_key、correlation_id、causation_id；
- status（Pending、Leased、Delivered、RetryableFailure、DeadLetter、OutcomeUnknown）；
- attempts、next_attempt_at、lease_owner、lease_until；
- created_at、delivered_at、last_error_category。

Dispatcher 采用短租约领取，调用外部 Adapter 后单独确认。进程崩溃时 Lease 过期可重新领取，但外部调用必须幂等或先对账。

### 7.2 Inbox / External Event Deduplication

外部事件按 `source + external_event_id` 或 `source + session_id + sequence` 建唯一去重键。保留原始载荷引用、schema version、received_at、occurred_at、处理状态。乱序事件需按 Provider sequence/version 和合法状态迁移处理；旧事件保留但不得回退新状态。

## 8. Workspace Lease 与文件系统并发

Lease 是数据库协作机制，不是进程隔离或 OS 锁的替代品。

建议字段：workspace_id、lease_id、owner_type、owner_id、mode（Read/Write）、generation、acquired_at、expires_at、heartbeat_at、released_at。

规则：
- 同一 Workspace 默认最多一个 Write Lease；可按策略允许多个只读 Review Lease。
- Lease 使用 generation/fencing token；每次新租约递增 generation。
- 文件写操作/Runtime Command 必须携带 generation；旧持有者的迟到操作应被拒绝（若执行节点可校验）。
- Lease 过期进入 RecoveryRequired，先核验进程、Agent、Git 状态，再决定续租、隔离或释放。
- Git Worktree 解决源码目录并行隔离；Sandbox/Container/VM 解决进程/系统资源隔离，两者独立配置。
- 对不支持 fencing 的本地文件系统写入，需通过唯一 owner 进程、文件锁/守护进程和回收前核验补足；不得仅靠数据库 TTL 声称已 fencing。

## 9. Saga / Process Manager

需要 Process Manager 的长流程：
- Workspace provisioning：Requested → Runtime allocate → checkout → environment setup → Doctor → Ready。
- Run dispatch：Grant validate/consume → ExecutionPlan freeze → Provider dispatch → observe → collect artifacts → reconcile.
- Task completion：DoD check → CI/Review evidence → acceptance → Task Completed → Goal progress projection refresh.
- External change writeback：proposal accepted → grant → external apply → read-back → Applied/Unknown.
- Workspace release：stop new writes → stop/confirm processes → inspect Git → archive evidence → release or quarantine.

Process Manager 记录每一步、命令 ID、外部引用、重试次数和恢复点。补偿操作不是删除历史，而是追加新的事实（如 RevokeGrant、QuarantineWorkspace、CreateFollowupTask）。

## 10. 读模型与投影

首期可以在同一 SQLite 数据库内维护只读投影：
- ProjectOverviewProjection；
- GoalTreeProjection；
- GoalProgressProjection；
- TaskBoardProjection；
- RunTimelineProjection；
- InterventionInboxProjection；
- WorkspaceSafetyProjection；
- KnowledgeTraceProjection。

投影必须可从 State + Event + External Observation 重建；可延迟更新并显示 as_of 时间。不要把投影字段作为新的权威状态。

## 11. 备份、恢复与一致性检查

- 使用 SQLite 支持的在线备份机制，不在活跃写入期间简单复制单个数据库文件。
- 数据库备份与 Artifact 文件/对象存储引用需有一致性清单。
- 启动恢复时扫描未完成 Outbox、过期 Lease、DispatchRequested/Unknown Run 和待对账外部操作。
- 对账前禁止重发未知结果的副作用命令。
- 定期检查孤立引用、缺失 Artifact、Hash 不匹配、未完成 Process Manager 和过期 Projection。
- 恢复演练验证数据库可恢复、Artifact 引用可访问、Run 不会被重复派发、Workspace 不会被错误回收。

## 12. 未来 Remote Runtime / 多客户端扩展

- Runtime 通过认证协议接收命令；所有命令带 command_id、correlation_id、idempotency_key、expected_generation。
- Remote Runtime 只执行明确授权的动作，不成为 Project/Goal/Task 权威源。
- 多客户端通过 Core API/命令队列提交，不直接共享写入 SQLite 文件。
- 未来多用户并发可将事务存储替换为服务端数据库，但领域命令、事件、版本和幂等契约保持稳定。
- 不允许把 SQLite 文件放在网络共享盘作为多端并发数据库。

## 13. 验收标准

- 聚合边界小而清晰，Project 不成为巨型聚合。
- 本地事务和跨系统流程边界明确。
- State + Event + Outbox 的原子写入可验证。
- 幂等、乐观并发、Inbox 去重、Outbox 恢复均有规则。
- Workspace Lease 带 generation/fencing 语义，明确 TTL 不能代替进程核验。
- 外部副作用未知时先对账，不盲目重试。
- 读投影不成为权威状态；可从权威状态和事件重建。
