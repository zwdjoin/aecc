# AECC Core 持久化与 SQLite 设计

> 版本：Persistence & SQLite Draft 0.1  
> 状态：逻辑持久化设计，不是可直接执行的最终迁移脚本。  
> 前提：单机 macOS 桌面优先、单 AECC Core 写入服务；Remote Runtime 不直接连接数据库。  
> 本文不授权实施数据库迁移。

## 1. 存储决策

**首期推荐 SQLite。** 理由：
- AECC 第一目标是单机桌面应用，数据库随应用本地运行；
- 需要事务、外键、唯一约束、条件更新、索引和成熟备份能力；
- 无需首期部署独立数据库服务；
- 未来远端控制平面可通过 Repository/Unit of Work 接口和命令模型迁移至 PostgreSQL 等服务端数据库。

边界：
- SQLite 文件只由本机 AECC Core 持有，不由多个 Runtime/客户端直接共享写入。
- Remote Runtime 通过认证的 Runtime Protocol/AECC Core API 通信。
- 不将 SQLite 文件放到 SMB/NFS/云同步目录作为并发数据库。
- 首期模块化单体，不提前拆微服务。
- 不使用全量 Event Sourcing；采用 State + Append-only Domain Event + Outbox。

## 2. SQLite 运行配置建议

具体参数需通过目标 macOS/SQLite 版本和实际负载测试确认，建议初始基线：
- WAL journal mode；
- foreign_keys=ON；
- busy_timeout 有界；
- synchronous=NORMAL 起步；对授权、审计、状态等关键事务评估 FULL 的耐久性要求；
- 单写入协调器，读查询可并发；
- 每个事务尽量短，禁止持有事务等待 Agent/Provider/CI；
- 使用 SQLite Online Backup API 或等价一致性备份，不直接复制正在写入的主 DB 文件。

WAL 不是多主写入机制。所有写命令应由 Core 内部统一排队/短事务协调。

## 3. Schema 分层与命名

建议按逻辑模块使用表名前缀，不要求 SQLite Schema Namespace：

- `core_*`：Project、Repository、配置、外部引用；
- `planning_*`：Vision、Goal、Requirement Reference、Task、Dependency、Decision；
- `org_*`：Role、Bot、Team Template/Instance、Worker；
- `runtime_*`：Runtime Node、Workspace、Lease、Environment；
- `exec_*`：ExecutionPlan、Run、Session Link、Process Manager；
- `policy_*`：Policy、Grant、Approval、Audit；
- `knowledge_*`：Document、Knowledge、Artifact、Evidence；
- `integration_*`：Inbox、Outbox、Idempotency、External Observation；
- `projection_*`：可重建查询投影；
- `meta_*`：Schema Migration、应用版本、feature flag。

表和列使用 snake_case；主键内部使用 TEXT UUID/ULID 风格 ID（具体生成库后定）；时间使用 UTC Unix milliseconds 或 RFC3339 UTC，整个系统统一一种。推荐 UTC integer milliseconds 便于排序/范围查询，同时外部原始时间可保留原文。

## 4. 关系存储原则

- AECC 自有实体使用内部 FK。
- 外部系统实体使用 `source_system + external_id` 复合唯一键，不把外部 ID 当作全局唯一。
- 多对多关系显式建关联表。
- 不用 JSON 字段替代核心关系、状态或需要索引/约束的字段。
- JSON 仅用于版本化配置快照、Provider 原始载荷、灵活的非关键元数据；必须带 schema_version。
- 外部 Projection 同时保留外部 ID、source_version、observed_at、freshness 和 payload hash。
- 版本化正文保存不可变版本行；current_version_id 只是指针。
- 不物理删除执行、授权、审计和证据历史。

## 5. 核心逻辑表清单

### 5.1 Project & Source of Truth

| 表 | 关键字段 | 约束/索引 |
|---|---|---|
| core_projects | id、name、status、created_at、updated_at、version | 主键；status 索引 |
| core_project_settings | project_id、settings_version、settings_json、created_at | project_id + version 唯一 |
| core_repositories | id、provider、canonical_url、platform_repo_id、created_at | canonical identity 唯一（按 Provider 规范化） |
| core_project_repositories | id、project_id、repository_id、purpose、default_branch、policy_json | project/repository/purpose 唯一 |
| core_source_of_truth_policies | id、project_id、artifact_type、authority_kind、authority_ref、adapter_id、policy_version、enabled | project + artifact_type + policy_version 唯一；一个类型仅一个 current policy |
| core_external_references | id、project_id、source_system、object_type、external_id、url、source_version、observed_at、freshness、payload_hash | source_system + object_type + external_id 唯一；project 索引 |
| core_external_observations | id、external_reference_id、observed_at、source_version、status、payload_ref、payload_hash | 按 ref + observed_at 索引 |

### 5.2 Vision & Planning

| 表 | 关键字段 | 约束/索引 |
|---|---|---|
| planning_visions | id、project_id、current_version_id、status、version | project/status 索引 |
| planning_vision_versions | id、vision_id、version_no、content、source、created_by、created_at、content_hash | vision + version_no 唯一 |
| planning_goals | id、project_id、vision_id、parent_goal_id、goal_kind、current_version_id、maturity、execution_status、version | parent/project 索引；禁止自父节点 |
| planning_goal_versions | id、goal_id、version_no、title、description、acceptance_json、assumptions_json、entry_criteria_json、exit_criteria_json、planned_window_json、created_at、content_hash | goal + version_no 唯一 |\n| planning_goal_tree_revisions | id、project_id、revision_no、change_set_json、reason、created_by、created_at | project + revision_no 唯一；仅结构变更递增 |
| planning_goal_relations | id、from_goal_id、to_goal_id、relation_type、condition_json | 唯一关系键；服务层防环 |
| planning_goal_requirements | id、goal_id、requirement_reference_id、relation_type | goal + requirement + type 唯一 |
| planning_requirement_references | id、project_id、source_system、external_id、source_version、lifecycle_observed、verification_status、snapshot_json、observed_at | source + external ID 唯一 |
| planning_tasks | id、project_id、current_version_id、work_status、acceptance_status、priority、version | project/status/priority 索引 |
| planning_task_versions | id、task_id、version_no、title、scope、definition_of_done_json、acceptance_json、source_ref、created_at、content_hash | task + version_no 唯一 |
| planning_task_goal_links | task_id、goal_id、relation_type | task + goal + type 唯一 |
| planning_task_requirement_links | task_id、requirement_reference_id、relation_type | task + requirement + type 唯一 |
| planning_task_backlog_links | task_id、backlog_reference_id、relation_type | task + backlog + type 唯一 |
| planning_task_engineering_links | task_id、maef_instance_ref、maef_task_external_id、link_type、observed_at | task + MAEF instance + external task ID 唯一；仅保存关联，不复制 MAEF 状态机 |
| planning_task_dependencies | id、predecessor_task_id、successor_task_id、dependency_type、condition_json | predecessor + successor + type 唯一；服务层防环 |
| planning_change_proposals | id、project_id、target_refs_json、change_set_ref、status、created_by、version | project/status 索引 |
| planning_decisions | id、project_id、subject_ref、outcome、rationale、decided_by、decided_at、supersedes_id | 追加记录；不可覆盖 |

若项目明确将 Requirement/Backlog 权威源配置为 AECC，可增加原生 aggregate 表；首期不必为默认外部权威源同时创建一套可写 Requirement/Backlog 表。

### 5.3 AI Organization

| 表 | 关键字段 | 约束/索引 |
|---|---|---|
| org_roles / org_role_versions | id、project_id/global_scope、version_no、contract_json | scope + name 唯一；版本不可变 |
| org_bots / org_bot_versions | id、role_id、version_no、skills_json、capability_preferences_json、permission_ceiling_json | bot + version 唯一 |
| org_team_templates / org_team_template_versions | id、version_no、members_json、handoff_contract_json、review_policy_json | template + version 唯一 |
| org_team_instances | id、project_id、task_id、template_version_id、status、snapshot_json | task/status 索引 |
| org_workers | id、team_instance_id、role_id、bot_version_id、responsibility_json、status | team/status 索引 |
| org_work_assignments | id、worker_id、task_id、scope_json、assigned_at、released_at | active assignment 索引 |
| org_worker_agent_assignments | id、worker_id、agent_id、participation_role、bound_at、released_at | worker/agent 时间范围索引 |

### 5.4 Provider / Runtime / Workspace

| 表 | 关键字段 | 约束/索引 |
|---|---|---|
| runtime_nodes | id、runtime_kind、identity_ref、protocol_version、registration_status、version | identity_ref 唯一 |
| runtime_capability_snapshots | id、runtime_node_id、observed_at、expires_at、capabilities_json、source_version | node + observed_at 索引 |
| runtime_providers | id、provider_kind、adapter_version、runtime_node_id、config_ref、status | provider/runtime 索引 |
| runtime_agents | id、provider_id、runtime_node_id、agent_profile_version_id、external_agent_id、status | external ID 在 Provider namespace 内唯一 |
| runtime_sessions | id、agent_id、external_session_id、status、created_at、last_observed_at | provider/agent/external ID 唯一 |
| runtime_session_run_links | id、session_id、run_id、participation_role、started_at、ended_at | session/run/role 唯一或部分唯一 |
| runtime_workspaces | id、runtime_node_id、workspace_kind、root_ref、lifecycle_status、health_status、generation、version | runtime/status 索引 |
| runtime_workspace_repositories | id、workspace_id、repository_id、path_ref、branch、base_sha、head_sha、worktree_ref、status | workspace/path 唯一 |
| runtime_workspace_leases | id、workspace_id、owner_type、owner_id、mode、generation、expires_at、heartbeat_at、released_at | active write lease 唯一性通过部分索引/事务约束 |
| runtime_environment_profiles / versions | id、version_no、manifest_ref、setup_contract_json、doctor_contract_json | profile + version 唯一 |

路径可包含敏感本地信息；日志和跨 Runtime 事件默认使用 workspace opaque ID，不广播绝对路径。

### 5.5 Execution / Policy / Knowledge

| 表 | 关键字段 | 约束/索引 |
|---|---|---|
| exec_agent_profiles / versions | id、version_no、provider_kind、tools_json、skills_json、context_policy_json、permission_ceiling_json | profile + version 唯一 |
| exec_execution_plans | id、task_id、plan_version、snapshot_json、snapshot_hash、created_at | 不可变；task/time 索引 |
| exec_runs | id、task_id、execution_plan_id、status、reconciliation_status、started_at、ended_at、external_run_ref、version | task/status/time 索引 |
| exec_resource_budgets | id、scope_type、scope_id、budget_kind、limit_value、unit、enforcement_mode、policy_version_id、status | scope/type/status 索引；enforcement_mode 必须区分 advisory 与 enforced |
| exec_usage_records | id、project_id、task_id、run_id、provider_ref、usage_scope、observed_at、source_at、data_kind、usage_json、attribution_status | project/task/run/time 索引；usage_scope 区分 cumulative snapshot 与 delta |
| exec_run_observations | id、run_id、source、external_event_id、sequence_no、observed_at、payload_ref、payload_hash | source + external event 唯一 |
| exec_process_managers | id、process_type、subject_ref、state、checkpoint_json、next_action_at、version | state/next_action 索引 |
| policy_policies / versions | id、project_id/global_scope、version_no、rules_json | version 唯一 |
| policy_grants | id、principal_ref、action、resource_scope_json、purpose_ref、constraints_json、status、valid_from、expires_at、policy_version_id、version | subject/status/expiry 索引 |
| policy_approvals | id、grant_id、request_ref、approver_ref、decision、decided_at、rationale | 追加审计 |
| policy_grant_usages | id、grant_id、command_id、run_id、used_at、usage_result | 记录一次授权使用；单次 Grant 可通过最大使用次数/次数约束耗尽，不把所有 Grant 都标成 Consumed |
| exec_interventions | id、project_id、subject_ref、attention_status、severity、resolution_ref、version | project/status/severity 索引 |
| policy_audit_records | id、actor_ref、action、resource_ref、outcome、reason、occurred_at、correlation_id、payload_hash | 时间/项目索引；append-only |
| knowledge_documents / versions | id、project_id、document_type、authority_ref、current_version_id、lifecycle、version | project/type 索引 |
| knowledge_artifacts | id、storage_kind、locator_ref、content_hash、size_bytes、media_type、availability | hash 索引 |
| knowledge_evidence | id、claim_ref、subject_ref、subject_version、verification_status、verifier_ref、verified_at、method_ref | subject/status 索引 |
| knowledge_evidence_artifacts | evidence_id、artifact_id、relation_type | 复合主键 |
| knowledge_articles / versions | id、project_id、current_version_id、scope、verification_status、content_ref、version | project/status 索引 |
| knowledge_relations | id、from_ref、to_ref、relation_type、source_evidence_id | from/to/type 索引 |

### 5.6 Integration & Projection

| 表 | 关键字段 | 约束/索引 |
|---|---|---|
| integration_domain_events | event_id、aggregate_type、aggregate_id、aggregate_version、event_type、schema_version、occurred_at、recorded_at、payload_json、correlation_id、causation_id | aggregate + version 唯一；project/time 索引 |
| integration_outbox | outbox_id、event_id、destination、idempotency_key、status、attempts、next_attempt_at、lease_owner、lease_until、last_error | status/next_attempt 索引 |
| integration_inbox | source_system、external_event_id、sequence_no、received_at、payload_ref、processing_status | source + external event 唯一 |
| integration_idempotency | idempotency_key、command_type、payload_hash、project_id、status、result_ref、created_at、expires_at | key 唯一 |
| projection_goal_tree / task_board / run_timeline | projection_key、project_id、as_of、source_version、payload_json | 可删除重建；不得作为权威源 |
| meta_schema_migrations | version、name、checksum、applied_at、app_version | version 唯一 |

上述是逻辑表目录。具体列类型、索引表达式、外键 on-delete 规则、partial index、JSON 结构和约束须在实施前以 migration SQL 和自动化测试固定。

## 6. 关键约束与索引

- 所有 Project-owned 行带 project_id，服务层检查跨 Project 关联；必要时使用复合 FK 防止跨项目引用。
- FK 默认 RESTRICT/NO ACTION；只有明确的纯派生投影允许级联删除。
- 状态值采用受约束 TEXT 或 lookup table；不允许无验证的任意字符串。
- `aggregate_version` 用 CHECK(version > 0)。
- 一个 Workspace 同时最多一个有效 Write Lease；SQLite partial unique index 可作为最后防线，应用服务仍需 generation/fencing 检查。
- Goal parent、Task Dependency 通过服务层递归 CTE/图算法防环；不能只依赖简单 FK。
- Outbox 未完成任务按 status + next_attempt_at 索引；Inbox 和 Idempotency 必须有唯一约束。
- 外部 ID 唯一键必须包含 source/provider namespace。
- Artifact content hash 可索引去重，但相同内容不意味着相同业务 Artifact 引用。

## 7. JSON 与规范化边界

适合 JSON：
- ExecutionPlan 不可变快照；
- Provider 原始事件载荷（加密/脱敏后）；
- Capability Snapshot；
- 非关键 Adapter 扩展元数据；
- 已版本化的复杂验收条件。

不适合 JSON：
- Project/Task/Goal 身份；
- 状态、时间、版本、授权范围中需要查询/约束的字段；
- 多对多关系；
- Grant 主体和资源身份；
- Run 与 Session 的关联；
- 外部引用唯一键；
- Evidence 与 Artifact 的关系。

JSON 载荷必须带 schema_version，并由应用层做兼容校验；不允许把任意模型输出直接作为无约束 JSON 写入权威表。

## 8. 数据库迁移策略

- 采用有序、不可变 migration 文件：`NNNN_description.sql`。
- `meta_schema_migrations` 记录 version、checksum、应用版本和时间。
- 启动时只执行已批准且 checksum 匹配的 migration；已应用文件被修改必须失败。
- 每次迁移先备份，执行事务性 DDL/DML（SQLite 支持范围内），运行 foreign_key_check、integrity_check 和应用级数据验证。
- 大型数据变更采用 expand → migrate/backfill → verify → contract；不得一次删除旧列/旧表。
- 保留 rollback plan；SQLite DDL 回滚能力有限时采用向前修复或备份恢复，不能承诺通用 down migration。
- 用户数据迁移必须幂等、可恢复、有进度和审计记录。

## 9. 备份与数据保护

- 数据库备份需与 Artifact 存储建立 manifest，记录文件 hash、时间、版本和引用集合。
- 备份恢复后检查引用可达性、Artifact hash、Outbox、Inbox、Grant、Run 和 Workspace 状态。
- 本地凭据存储在 macOS Keychain/系统 Secret Store；数据库只保存 Secret Reference。
- 敏感 Prompt、环境变量、绝对路径、Token 和个人数据按最小必要原则存储、脱敏和设置保留期。
- Audit、Grant、Run、Evidence 的保留策略需明确；普通缓存和投影可清理重建。

## 10. 性能与容量验证

首期建立可重复基准，不预先编造性能数字：
- 项目规模：Goal、Task、Run、Event、Artifact Reference 的目标数据量；
- 写入负载：并发命令、Provider event burst、Outbox backlog；
- 查询负载：Goal Tree、进度聚合、Task Board、Run Timeline；
- WAL 增长、checkpoint、备份时间、恢复时间；
- 数据库损坏/磁盘空间不足/进程强退场景；
- 目标 macOS 设备的磁盘、CPU、内存与电量影响。

当实际测试表明单机 SQLite 无法满足远端多用户并发、在线可用性或规模目标时，再设计服务端数据库；不是仅因未来可能 Remote Runtime 就提前切换。

## 11. 实施前门禁

开始编写 SQL/ORM 之前必须：
1. Domain Model、Lifecycle、Commands/Events、Aggregates 文档评审通过；
2. 明确当前 AECC 数据字段到新模型的映射和数据所有权；
3. 定义 migration、backup、restore 和 rollback/recovery 流程；
4. 选定 SQLite 版本/驱动和应用内单写入协调方式；
5. 将核心不变量转换为 repository integration tests；
6. 建立旧数据备份和 dry-run 数据质量报告；
7. 用户另行授权实施。

## 12. 验收标准

- 逻辑表覆盖领域模型且没有重复权威源。
- 核心关系规范化，JSON 只承载版本化快照/非核心扩展。
- 唯一键、外键、索引、版本和状态约束有明确设计。
- Outbox/Inbox/Idempotency 和 Workspace Lease 可持久化。
- 迁移可审计、可恢复，备份与 Artifact 一致性可验证。
- SQLite 单机边界清晰，不把本地 DB 暴露给 Remote Runtime 直接并发访问。
