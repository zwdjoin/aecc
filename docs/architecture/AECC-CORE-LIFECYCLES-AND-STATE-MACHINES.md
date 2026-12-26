# AECC Core 生命周期与状态机设计

> 版本：Lifecycle & State Machines Draft 0.1  
> 状态：设计阶段草案；须与 Core Domain Model 一起评审。  
> 范围：定义领域状态维度、合法迁移、触发命令、守卫条件和终态规则。  
> 不构成产品代码、数据库迁移或执行权限变更授权。

## 1. 设计原则

1. 状态只表达一个维度；成熟度、业务生命周期、执行状态、验证状态和资源健康不得塞入同一枚举。
2. 状态迁移必须由领域命令触发，并经过授权、前置条件和并发版本检查。
3. 外部系统状态是观察事实，不等于 AECC 可直接写入的本地业务状态。
4. 请求与结果分离：CancelRequested 不等于 Cancelled；DispatchRequested 不等于 Running；ApprovalGranted 不等于执行成功。
5. Unknown / ReconciliationRequired 是合法状态，不能用 Failed 或 Success 猜测填补。
6. 状态变化产生不可覆盖的 Domain Event 和 Audit Record；事件载荷必须引用对象版本和操作者。
7. 完成状态必须由验收条件及证据支持，不由 Agent 自行将百分比写成 100%。

## 2. 状态维度总览

| 对象 | 主要状态维度 | 不得混用的维度 |
|---|---|---|
| Goal | Maturity、Execution Status | 目标成熟度不等于开发进度 |
| Requirement | Lifecycle、Verification Status | 批准不等于实现/验证完成 |
| Task | Work Status、Acceptance Status | Task 完成不等于 PR 合并或 Goal 达成 |
| Change Proposal | Proposal Status、Decision Outcome | 方案被批准不等于操作获授权 |
| Intervention | Attention Status、Resolution Outcome | 关闭提醒不等于外部动作成功 |
| Approval/Grant | Authorization Status、Validity | 已授权不等于已执行 |
| Workspace | Lifecycle、Health/Lease Status | 目录存在不等于可安全写入 |
| Runtime Node | Registration、Connectivity、Health | 心跳在线不等于能力可用 |
| Run | Execution Status、Reconciliation Status | Provider 断连不等于执行失败 |
| Document | Lifecycle、Version Status | 文档发布不代表事实已验证 |
| Evidence | Verification Status | Artifact 存在不等于证据有效 |

## 3. Goal

Goal 的 goal_kind 可为 Strategic、Stage、Capability、Milestone、Operational。Stage 是 Goal 的一种类型，拥有 entry criteria、exit criteria 和阶段验收条件；多个 Stage Goal 可并行推进，阶段顺序由 GoalDependency 表达，不建立独立且重复的 Stage 状态机。

### 3.1 Maturity

`Unexplored → Exploring → Refining → Defined`

允许 `Defined → Refining`（新信息导致目标重新细化）。成熟度不设置 Achieved；达成属于 Execution Status。

| 命令 | 前置条件 | 结果 |
|---|---|---|
| StartGoalExploration | Goal 为 Unexplored | Exploring |
| RecordGoalFindings | 有可追溯的发现记录 | 保持 Exploring 或进入 Refining |
| RefineGoal | 有变更原因和来源 | Refining |
| DefineGoal | 验收意图、边界和关键假设已记录 | Defined |
| ReopenGoalRefinement | 指明失效假设/新证据 | Defined → Refining |

### 3.2 Execution Status

状态：`Proposed`、`Active`、`Paused`、`Blocked`、`Achieved`、`Cancelled`。

合法迁移：
- Proposed → Active / Cancelled
- Active → Paused / Blocked / Achieved / Cancelled
- Paused → Active / Cancelled
- Blocked → Active / Cancelled
- Achieved、Cancelled 为终态；重新启动必须创建新的 Goal Version 或替代 Goal，并保留历史。

守卫：
- Active 要求 Goal 已达到最低可执行成熟度，或显式批准探索性执行。
- Achieved 要求 Goal Acceptance Criteria 全部满足、所需 Evidence 已验证、未解决阻断为零，并由有权主体确认。
- 父 Goal 的 Achieved 不能只因子 Goal 全部完成而自动发生；还需验证父 Goal 自身验收条件。
- Blocked 必须有 Blocker Reference、责任主体和解除条件。

## 4. Requirement

### 4.1 Lifecycle

`Draft → Proposed → Baselined → Implementing → Superseded`

旁路：
- Draft / Proposed → Rejected 或 Cancelled
- Baselined / Implementing → Superseded（必须指向替代版本/需求）
- Implementing → Baselined（允许退回规划，但需理由）
- 已发布版本不原地覆盖；修订生成新版本。

### 4.2 Verification Status

`Unverified`、`PartiallyVerified`、`Verified`、`Disputed`、`NotApplicable`。

- Verified 必须引用满足验收条件的 Evidence。
- 新版本产生后，旧版本验证结果保留在旧版本；新版本默认 Unverified。
- Evidence 被撤销、失效或与当前基线不匹配时，验证状态需重新计算或转为 Disputed。
- NotApplicable 必须记录批准理由，不得作为规避测试的快捷方式。

## 5. Task

### 5.1 Work Status

状态：
`Proposed`、`Approved`、`Ready`、`Queued`、`InProgress`、`AwaitingDecision`、`Blocked`、`Reviewing`、`Completed`、`Failed`、`Cancelled`、`ReconciliationRequired`。

主要迁移：
- Proposed → Approved / Cancelled
- Approved → Ready / AwaitingDecision / Cancelled
- Ready → Queued / Blocked / Cancelled
- Queued → InProgress / Blocked / Cancelled
- InProgress → AwaitingDecision / Blocked / Reviewing / Failed / ReconciliationRequired / Cancelled
- AwaitingDecision → InProgress / Blocked / Cancelled
- Blocked → Ready / InProgress / Cancelled
- Reviewing → InProgress（需修复）/ Completed / Blocked
- ReconciliationRequired → InProgress / Reviewing / Failed / Cancelled（仅在对账后）
- Failed → Ready（显式重开，保留失败历史）/ Cancelled
- Completed、Cancelled 为终态；Completed 如需变更必须创建新 Task 或显式 ReopenTask 产生新 Task Version，并撤销旧验收声明，不可静默复活。

### 5.2 Task Completion Contract

Task 完成至少需要：
1. Definition of Done 全部满足；
2. 要求的测试、Review、CI、文档和安全检查有结果；
3. Evidence 与 Task 当前 Version、Repository SHA、Run 关联；
4. 没有未处理的高优先级阻断；
5. Review/验收策略要求的主体完成确认。

PR Merge、CI Pass、Task Completed、Requirement Verified、Goal Achieved、User Accepted 是不同事实，必须分别记录。

## 6. Change Proposal、Decision 与 Intervention

### 6.1 Change Proposal

状态：`Draft`、`Submitted`、`UnderReview`、`Accepted`、`Rejected`、`NeedsRevision`、`Withdrawn`、`Applied`、`ApplicationFailed`。

- Accepted 表示业务变更被选择，不自动赋予写入权限。
- Applied 必须由权威源回读确认。
- 写回结果不明时进入 ReconciliationRequired（作为应用结果维度），不得报告 Applied。

### 6.2 Decision

Decision 是不可变决策记录，Outcome 为 `Accepted`、`Rejected`、`Deferred`、`NeedsRevision`。更改选择应追加新 Decision 并 supersede 旧决策，不覆盖历史。

### 6.3 Intervention

状态：`Open`、`Acknowledged`、`WaitingForUser`、`WaitingForExternal`、`Resolved`、`Dismissed`。

Resolved 需要 resolution summary 和关联 Decision/Approval/Run/Evidence。Dismissed 需要理由。Intervention 状态不能替代被介入对象的真实状态。

## 7. Approval / Grant

状态：`Draft`、`Pending`、`Granted`、`Denied`、`Expired`、`Revoked`、`Exhausted`。每次授权使用通过 GrantUsage 记录；只有单次/限次授权达到使用上限后才进入 Exhausted。

授权至少绑定：
- principal / subject；
- action / operation；
- resource scope；
- purpose / task / run；
- constraints（路径、网络、命令、预算等）；
- valid_from / expires_at；
- policy version；
- approver 和审计证据。

规则：
- Granted 仅表示在约束和有效期内允许操作。
- 单次/限次 Grant 在执行命令受理时追加 GrantUsage；达到使用上限后进入 Exhausted。可重复使用的 Grant 不因一次命令而整体失效。不得因网络超时而静默重放。
- Revoked / Expired 后的新命令必须拒绝；正在执行的操作按明确的中止策略处理并记录结果。
- 子 Worker、Agent 和 Runtime 只能获得父授权的子集。

## 8. Workspace 与 Runtime

### 8.1 Workspace Lifecycle

`Requested → Provisioning → Ready → InUse → Quiescing → Releasing → Released`

旁路：`ProvisioningFailed`、`Degraded`、`RecoveryRequired`、`Quarantined`。

- Ready 要求路径、仓库检出、权限隔离、环境检查和基线 SHA 已验证。
- InUse 要求有效 Lease；Lease 过期触发 RecoveryRequired，而不是自动释放。
- Quiescing 前停止接受新写入；Releasing 前确认 Agent/进程退出、Git 工作树状态已检查。
- 存在未提交变更、未推送提交、运行进程或不明 Run 时必须 Quarantined/RecoveryRequired，不得删除。
- Released 是生命周期终态；重新使用应创建新 Workspace 实例或新 generation。

### 8.2 Runtime Node

Registration：`Pending`、`Registered`、`Disabled`、`Revoked`。
Connectivity：`Unknown`、`Online`、`Offline`。
Health：`Unknown`、`Healthy`、`Degraded`、`Unhealthy`。

三个维度独立。在线心跳不能证明 Provider 或工具链健康；能力快照必须有 observed_at 和 expiry。

## 9. Run

### 9.1 Execution Status

`Created`、`Prepared`、`DispatchRequested`、`Dispatched`、`Running`、`AwaitingInput`、`CancelRequested`、`Succeeded`、`Failed`、`Cancelled`、`Unknown`、`ReconciliationRequired`。

主要规则：
- Created → Prepared → DispatchRequested → Dispatched → Running。
- Provider 确认接受命令才进入 Dispatched；收到真实运行事件才进入 Running。
- CancelRequested 只有 Runtime/Provider 确认终止才进入 Cancelled。
- 断连/超时且无法判断执行是否发生时进入 Unknown / ReconciliationRequired。
- Succeeded 必须有符合 Result Contract 的结果；仅有进程退出码不足以证明 Task 完成。
- Failed 需明确失败来源及是否可重试；重试创建新 Run，不复用旧 Run ID。
- Unknown 不允许直接重试有副作用的命令；先按 Idempotency Key 和 Provider 状态对账。

### 9.2 Reconciliation

Reconciliation Status：`NotRequired`、`Pending`、`InProgress`、`ResolvedSucceeded`、`ResolvedFailed`、`StillUnknown`。

对账记录包括查询来源、查询时间、外部 ID、证据、结论和操作者。StillUnknown 时保持阻断并请求用户介入，不自动重发可能重复产生副作用的操作。

## 10. Document、Artifact 与 Evidence

- Document lifecycle：Draft、InReview、Approved、Published、Superseded、Archived。
- Document version：不可变；编辑产生新版本。
- Artifact availability：Available、Missing、Corrupt、Expired、ExternalUnavailable。
- Evidence verification：Unverified、Verified、Rejected、Disputed、Expired。
- Evidence Verified 需要验证者/验证策略、来源身份、采集时间、关联对象版本、内容哈希（适用时）和结论。
- Artifact Missing 不应删除 Evidence 历史；Evidence 转为 Disputed/Expired 并保留审计。

## 11. 命令守卫与并发

每个状态迁移命令至少检查：
1. 主体身份与项目成员/本地信任边界；
2. 操作授权和 Grant 有效性；
3. 目标对象当前状态及允许迁移；
4. expected_version / ETag，防止并发覆盖；
5. 前置对象、依赖和验收条件；
6. 幂等键和是否已有相同命令结果；
7. 是否需要外部调用，以及外部结果未知时的对账策略。

拒绝迁移时返回稳定的领域错误类别（如 InvalidTransition、NotAuthorized、StaleVersion、PreconditionFailed、IdempotencyConflict、ExternalOutcomeUnknown），同时记录安全审计。错误类别不是状态，不应写回业务对象 status。

## 12. 进度计算原则

- Goal 进度由子 Goal、关联 Task、验收条件和 Evidence 按明确权重/规则计算；没有权重规则时显示状态分布，不编造百分比。
- Task 进度优先显示状态、完成条件和证据覆盖，不由 Agent 自报百分比作为唯一来源。
- 阶段可同时有多个 Goal 处于 Exploring/Refining/Active；树视图表达父子结构，依赖视图表达跨目标阻塞。
- 未开始、未知、阻塞、部分完成、已验证完成应可区分。
- 所有汇总进度应可 drill-down 到 Task、Run、Evidence 和最近一次状态事件。

## 13. 事件命名建议

事件使用过去式业务事实：`GoalDefined`、`GoalBlocked`、`RequirementBaselined`、`TaskApproved`、`TaskBlocked`、`TaskCompleted`、`GrantRevoked`、`WorkspaceQuarantined`、`RunDispatchRequested`、`RunStarted`、`RunOutcomeUnknown`、`RunReconciled`、`EvidenceVerified`。

不得把意图命令（如 CancelRun）命名为成功事件（RunCancelled）；只有确认结果后才发布结果事件。

## 14. 验收标准

- 每个核心状态维度有清晰定义、合法迁移、终态和守卫条件。
- 请求与确认结果分离，Unknown/对账流程完整。
- Goal、Requirement、Task、Run、Workspace、Grant 的生命周期彼此独立。
- 进度可追溯到状态和 Evidence，不依赖模型自由填写百分比。
- 并发版本、幂等、授权和外部状态对账有明确约束。
- 状态机可直接转化为后续领域命令、测试用例和 API 契约。
