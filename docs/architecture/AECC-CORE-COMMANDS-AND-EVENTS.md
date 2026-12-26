# AECC Core 命令与事件模型

> 版本：Commands & Events Draft 0.1  
> 状态：设计草案；依赖 Domain Model 与 Lifecycle Draft。  
> 本文定义应用用例边界、命令契约、领域事件、外部适配器和失败语义，不定义具体 HTTP/IPC API。

## 1. 命令、事件与查询分离

- **Command**：请求改变 AECC 管理的领域状态，必须通过授权和不变量检查；成功后返回命令结果及对象版本。
- **Domain Event**：已发生的领域事实，追加保存，不允许把请求命令当作成功事件。
- **Query**：读取当前投影、历史版本或外部观察；不产生业务状态变化。
- **External Observation**：来自 Git、GitHub、Codex、Claude Code、Runtime、CI、MAEF 的外部事实，必须带来源和观察时间。
- **Integration Command**：要求 Adapter 对外部权威系统执行动作；需记录幂等键、授权和对账状态。

首期不采用全量 Event Sourcing。权威状态以事务性 State Store 保存；Domain Event Append Log 和 Outbox 提供审计、集成及恢复能力。

## 2. 统一命令信封

每个命令至少包含：

| 字段 | 含义 |
|---|---|
| command_id | 全局唯一命令 ID |
| idempotency_key | 同一业务意图重放时保持稳定的键 |
| project_id | 目标项目 |
| actor / principal | 发起主体及身份来源 |
| correlation_id | 贯穿一个用户意图/业务流程的关联 ID |
| causation_id | 直接触发当前命令的命令/事件 ID |
| expected_version | 预期聚合版本，用于乐观并发控制 |
| requested_at | 请求时间 |
| authorization_context | Grant/Policy 决策引用，不接受客户端自报授权 |
| payload | 业务参数；禁止放入明文 Secret |

命令结果：`Accepted`、`Rejected`、`Duplicate`、`PendingExternal`。返回 command_id、对象 ID、当前版本、事件 ID 和可恢复的操作状态。Accepted 不意味着异步外部动作完成。

## 3. 核心应用用例与命令目录

### 3.1 Project & Source-of-Truth

| Command | 主要输入 | 成功事实/事件 | 外部副作用 |
|---|---|---|---|
| CreateProject | 名称、项目身份、Owner | ProjectCreated | 无 |
| LinkRepository | Repository identity、用途 | RepositoryLinked | 可验证远端身份 |
| ConfigureSourceOfTruth | artifact_type、authority、adapter、policy | SourceOfTruthPolicyChanged | 可探测读写能力 |
| RefreshExternalReference | External Reference、source version | ExternalReferenceObserved | 只读查询 |
| ProposeExternalChange | Change Set、expected source version | ExternalChangeProposed | 无 |
| ApplyExternalChange | proposal、grant、idempotency key | ExternalChangeDispatchRequested / Applied / OutcomeUnknown | 通过权威 Adapter 写回并回读 |

### 3.2 Vision & Planning

| Command | 主要输入 | 成功事实/事件 | 守卫 |
|---|---|---|---|
| CreateVision | Project、初始愿景 | VisionCreated | Project 可用 |
| ReviseVision | 新版本内容、原因 | VisionVersionCreated | 不覆盖历史版本 |
| CreateGoal | 父 Goal、目标描述、来源 | GoalCreated | 父节点属于同一 Project，无循环 |
| RefineGoal | Goal Version、证据、原因 | GoalRefined | expected_version |
| DefineGoal | 验收意图、边界、假设 | GoalDefined | 最低定义完整度或显式探索授权 |
| ChangeGoalExecutionStatus | 目标状态、原因 | GoalExecutionStatusChanged | 状态机守卫 |
| LinkRequirement | Requirement Reference、Goal | GoalRequirementLinked | Source-of-Truth Policy |
| CreateTask | Goal/Requirement/Backlog refs、DoD | TaskCreated | Task 具备范围和验收标准 |\n| LinkTaskEngineeringRecord | AECC Task、MAEF instance、MAEF Task external ID | TaskEngineeringRecordLinked | 只建立引用，不修改 MAEF Task 状态 |
| ApproveTask | Task Version、批准主体 | TaskApproved | 授权及依赖检查 |
| ChangeTaskStatus | 新状态、原因 | TaskStatusChanged | 合法状态迁移 |
| AddTaskDependency | source、target、type | TaskDependencyAdded | 不形成禁止的环 |
| ProposeChange | change set、影响分析 | ChangeProposalSubmitted | 有版本基线 |
| RecordDecision | proposal、outcome、reason | DecisionRecorded | 决策主体有权 |
| ReopenTask | 完成 Task、原因、新版本 | TaskReopened | 保留原验收历史 |

### 3.3 Organization & Workforce

| Command | 主要输入 | 成功事实/事件 |
|---|---|---|
| CreateRole / ReviseRole | 职责、输入输出契约 | RoleCreated / RoleVersionCreated |
| CreateBot / ReviseBot | Role、Skills、能力偏好、权限上限 | BotCreated / BotVersionCreated |
| CreateTeamTemplate / ReviseTeamTemplate | Bot/Role 组合、Review 和 handoff 契约 | TeamTemplateCreated / TeamTemplateVersionCreated |
| InstantiateTeam | Template Version、Task、成员快照 | TeamInstanceCreated |
| AssignWorker | Team Instance、职责、Task | WorkerAssigned |
| BindWorkerAgent | Worker、Agent、参与角色 | WorkerAgentBound |
| LinkSessionToRun | Session、Run、参与角色、时间范围 | SessionRunLinked |
| ReleaseWorker | Worker、结果/原因 | WorkerReleased |

Team Template/ Bot 的变更不能回写已实例化 Team 的历史快照。

### 3.4 Runtime & Workspace

| Command | 主要输入 | 成功事实/事件 | 守卫 |
|---|---|---|---|
| RegisterRuntimeNode | Node identity、protocol、auth | RuntimeNodeRegistered | 身份验证 |
| ReportRuntimeObservation | health、capabilities、observed_at | RuntimeObservationRecorded | 节点身份有效 |
| RequestWorkspace | Runtime、Repository、用途、隔离策略 | WorkspaceRequested | 资源/授权检查 |
| ProvisionWorkspace | Workspace、Environment Profile | WorkspaceProvisioningRequested / Ready / Failed | 运行节点可用 |
| AcquireWorkspaceLease | Workspace、owner、TTL | WorkspaceLeaseAcquired | 无冲突写租约 |
| RenewWorkspaceLease | lease ID、expected version | WorkspaceLeaseRenewed | Lease 有效 |
| QuiesceWorkspace | Workspace、reason | WorkspaceQuiescingRequested | 不接受新写入 |
| ReleaseWorkspace | Workspace、evidence | WorkspaceReleased | 进程停止、Git 状态已检查 |
| QuarantineWorkspace | Workspace、reason | WorkspaceQuarantined | 异常/未知状态 |

### 3.5 Execution Control

| Command | 主要输入 | 成功事实/事件 | 守卫 |
|---|---|---|---|
| CreateExecutionPlan | Task/Goal versions、Workspace、Provider、Agent Profile、Grant snapshot、budget、DoD | ExecutionPlanCreated | 快照完整 |
| RequestRun | ExecutionPlan、idempotency key | RunCreated | Task/Workspace/Grant 可用 |
| PrepareRun | Run、resolved context | RunPrepared | Context hash、基线 SHA、能力快照固定 |
| DispatchRun | Run、command ID | RunDispatchRequested | Grant 再校验、Provider capability 可用 |
| RequestRunCancellation | Run、reason | RunCancelRequested | 当前 Run 可取消 |
| RecordRunObservation | Provider event / poll result | RunObservationRecorded | 来源身份与去重校验 |
| ReconcileRun | Run、external identifiers | RunReconciliationStarted / RunReconciled | 不重复执行副作用 |
| CompleteTaskAcceptance | Task、Evidence set、review result | TaskAcceptanceRecorded / TaskCompleted | DoD 与验收证据完整 |

DispatchRun 的接受与实际开始必须分开记录。Provider 超时但无法确认是否接受时，Run 进入 Unknown/ReconciliationRequired，不得直接再次 dispatch。

### 3.6 Policy, Intervention & Knowledge

| Command | 主要输入 | 成功事实/事件 |
|---|---|---|
| EvaluatePolicy | principal、action、resource、purpose | PolicyDecisionRecorded |
| RequestApproval | action、scope、duration、risk | ApprovalRequested |
| GrantApproval / DenyApproval | approval、reason | GrantIssued / ApprovalDenied |
| RevokeGrant | grant、reason | GrantRevoked |
| CreateIntervention | reason、evidence、affected objects | InterventionOpened |
| ResolveIntervention | resolution、Decision/Grant/Run refs | InterventionResolved |
| RegisterArtifact | locator、hash、source | ArtifactRegistered |
| CreateEvidence | claim、artifact refs、subject version | EvidenceCreated |
| VerifyEvidence | verifier、method、result | EvidenceVerified / EvidenceRejected |
| PublishDocumentVersion | document、version、review result | DocumentVersionPublished |
| CreateKnowledgeArticle | source evidence、scope | KnowledgeArticleCreated |

## 4. 领域事件目录

事件使用过去式并描述已确认事实。事件信封至少包括：
`event_id`、`event_type`、`schema_version`、`aggregate_type`、`aggregate_id`、`aggregate_version`、`project_id`、`occurred_at`、`recorded_at`、`actor`、`correlation_id`、`causation_id`、`source`、`payload`。

建议事件族：

- Project：ProjectCreated、RepositoryLinked、SourceOfTruthPolicyChanged。
- Vision/Goal：VisionCreated、VisionVersionCreated、GoalCreated、GoalRefined、GoalDefined、GoalExecutionStatusChanged、GoalAchieved。
- Requirement/Task：RequirementObserved、RequirementBaselined、TaskCreated、TaskApproved、TaskStatusChanged、TaskBlocked、TaskCompleted、TaskReopened、TaskDependencyAdded、TaskEngineeringRecordLinked。
- Organization：BotVersionCreated、TeamTemplateVersionCreated、TeamInstanceCreated、WorkerAssigned、WorkerAgentBound、WorkerReleased。
- Workspace/Runtime：RuntimeNodeRegistered、RuntimeObservationRecorded、WorkspaceRequested、WorkspaceReady、WorkspaceLeaseAcquired、WorkspaceQuarantined、WorkspaceReleased。
- Execution：ExecutionPlanCreated、RunCreated、RunPrepared、RunDispatchRequested、RunDispatched、RunStarted、RunAwaitingInput、RunCancelRequested、RunCancelled、RunSucceeded、RunFailed、RunOutcomeUnknown、RunReconciled、SessionRunLinked。
- Policy/Intervention：ApprovalRequested、GrantIssued、ApprovalDenied、GrantRevoked、InterventionOpened、InterventionResolved。
- Knowledge/Evidence：ArtifactRegistered、EvidenceCreated、EvidenceVerified、EvidenceRejected、DocumentVersionPublished、KnowledgeArticleCreated。

不得发布“RunSucceeded”来表示“请求已发送”；请求阶段使用 RunDispatchRequested，Provider 接受使用 RunDispatched，实际执行开始使用 RunStarted。

## 5. 外部 Adapter 契约

所有外部适配器遵循统一能力模型：

1. `capabilities()`：返回带版本/时间的能力快照。
2. `observe(reference)`：只读获取外部状态和来源版本。
3. `dispatch(command)`：执行外部动作，要求 idempotency key 或明确标记不支持幂等。
4. `cancel(external_id)`：请求取消，返回 Requested / Confirmed / Rejected / Unknown。
5. `reconcile(external_id, idempotency_key)`：查询动作是否已接受/执行，避免重复副作用。
6. `collectArtifacts(external_id)`：收集日志、结果、文件或引用。
7. `health()`：报告 Adapter/连接状态，不替代远端 Runtime 的健康状态。

Provider Adapter、Runtime Adapter、Git/GitHub Adapter、MAEF Adapter 分开实现。Adapter 失败不能直接篡改权威业务对象；先记录观察和集成结果，再由应用服务执行合法迁移。

## 6. 事务与外部调用时序

外部副作用不得放在数据库长事务中。推荐：

1. 本地事务：校验命令、写入状态/Run、Grant 消费记录（若消费型）、Domain Event、Outbox、Idempotency Record。
2. 提交事务。
3. Outbox Dispatcher 领取消息，按幂等键调用 Adapter。
4. 记录外部响应/Unknown 观察。
5. 新本地事务：按 expected version 更新状态、追加 Domain Event/Audit，并关闭 Outbox。
6. 如果进程在步骤 3-5 崩溃，恢复时按 Outbox 和 Idempotency Record 对账，不盲目重发。

## 7. 错误与重试契约

错误类别建议：
- ValidationError：输入或对象定义不合法；
- InvalidTransition：状态迁移不允许；
- NotAuthorized / GrantExpired / GrantRevoked；
- StaleVersion：expected_version 冲突；
- DependencyNotSatisfied；
- IdempotencyConflict：同一键不同载荷；
- AdapterUnavailable；
- ExternalOutcomeUnknown；
- ReconciliationRequired；
- ResourceLimitExceeded；
- EvidenceInsufficient。

重试策略：
- 纯只读查询可退避重试。
- 本地事务冲突可在重新读取状态后由上层重新评估。
- 外部写操作只有在 Adapter/Provider 明确支持幂等或对账证明未执行时才可重试。
- 不可重试错误必须返回可操作原因和需要用户介入的上下文。

## 8. 查询模型（首期）

首期只定义应用查询，不引入独立 CQRS 数据库：

- GetProjectOverview：项目、当前 Vision、Goal 摘要、阻塞和最近事件。
- GetGoalTree：目标层级、成熟度、执行状态、需求/Task 关联、依赖边。
- GetGoalProgress：进度计算规则、证据覆盖、未知项和阻塞项。
- GetTaskDetail：Task Version、依赖、Work Assignment、Run、Workspace、证据。
- GetRunTimeline：ExecutionPlan 摘要、Agent/Session 参与、Provider 观察、Artifacts、Reconciliation。
- GetInterventions：待用户决策/授权事项和影响范围。
- GetWorkspaceSafetyStatus：Lease、进程观察、Git dirty/unpushed、Run 关联和回收建议。
- GetKnowledgeTrace：文档版本、知识来源、关系和 Evidence。
- GetResourceUsage：用量来源、时间窗口、可信度和预算状态。

所有查询必须显示数据新鲜度；外部同步数据不得伪装实时。

## 9. 验收标准

- 命令、事件、查询和外部观察边界清楚。
- 命令有统一身份、幂等、授权和并发控制契约。
- 外部写操作采用 Outbox + Adapter + Reconciliation，不在长事务中调用 Provider。
- Worker/Agent、Session/Run、Task/MAEF、Project/Repository 关联有显式契约。
- 事件表示事实而不是意图；外部未知状态不会被误报成功。
- 首期查询能支撑 Goal Tree、阶段进度、用户介入、Run Timeline 和知识追溯。
