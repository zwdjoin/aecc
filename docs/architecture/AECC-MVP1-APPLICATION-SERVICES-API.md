# AECC MVP-1 Application Services 与 HTTP API

状态：本批实施设计；需求基线仍为冻结的 AECC-PRB-1.0，MVP-G0 仍为 OPEN / NOT YET PASSED。

关联：PRD-001（愿景驱动）、MVP-FR-003（Core 分层）、MVP-FR-007（Vision/Goal Tree/Acceptance Criteria）、MVP-FR-010（Requirement Reference）、MVP-FR-019（状态分离）、MVP-FR-024（Evidence）。

## 1. 范围和现状

本批在已合入的 Core/SQLite 与 Goal/Requirement persistence 之上增加应用用例和可注入 HTTP adapter。`PlanningRepository` 继续是已有规划表的唯一持久化入口；应用服务承载项目隔离、用例校验、并发前置条件和事务协调。Express handler 只负责解析 DTO、获得受信上下文、调用 service、映射响应/错误。

本批不重复建立数据库模型，不把外部 Requirement 正文复制为 AECC 权威内容，不增加运行时用户认证或授权管理系统。Goal Tree 是一次一致读取的查询视图，父子关系仍由单父节点字段表达。Acceptance Engine 使用独立 migration 0007 与 `AcceptanceEngineRepository`，依赖已有 Goal Version、Evidence Version 和 Domain Event；其完整领域约束见 `AECC-MVP1-ACCEPTANCE-ENGINE-DESIGN.md`。

## 2. 分层和依赖

```mermaid
flowchart LR
  Client --> Http[可注入 HTTP Adapter]
  Http --> Context[可信 Principal / Project Context]
  Http --> App[Vision / Goal / Tree / Requirement / Evidence / Acceptance Services]
  App --> ProjectRepo[Project Repository]
  App --> PlanningRepo[Planning Repository]
  App --> EvidenceRepo[Evidence Registry Repository]
  App --> AcceptanceRepo[Acceptance Engine Repository]
  PlanningRepo --> CoreDB[CoreDatabase / SQLite]
```

依赖只向下。Handler 不导入 SQLite 或直接调用 repository。HTTP adapter 和 application services 可在测试中显式注入；`createApp()` 的默认生产路径不创建测试身份、不绑定静态 principal，也不启用未经验证的身份解析器。正式运行时身份认证仍未接通，需在后续已授权集成中提供可信 resolver。

## 3. 身份、授权与项目边界

可信 principal 由 server-side 注入的 resolver 产生，不接受 request body、query 或 header 中的 `subjectId`、role、permission 或授权声明。用例上下文至少包含 `principalId`、`projectId` 和由策略计算的 permissions。每次操作先执行对应 permission 检查，再确认 Project 存在；读取/修改 Goal、Vision、Requirement Reference 前还要在同一 project scope 验证资源归属。缺失身份返回 401；无权限返回 403；Project 或其 scoped resource 不存在返回统一 404；不向未授权调用方泄露跨项目资源是否存在。

Requirement 的 `lifecycle` / `verification` 只表示来源观察。观察写入另需 server-side `RequirementObservationAuthority` 解析出的可信来源身份及有效 Source-of-Truth policy；请求正文中的来源名或状态不能自行建立信任。未配置该 authority/policy 时拒绝观察写入。该行为与 AECC 的正式 Requirement 验收完全分离。

## 4. 应用服务契约

服务按 `VisionService`、`GoalService`、`GoalTreeService`、`RequirementService`、`EvidenceRegistryService`、`AcceptanceEngineService` 划分。所有公开方法都显式接收可信 `ProjectContext`，所有资源均按 context 项目限定。

| Service | 用例 | 一致性/失败语义 |
|---|---|---|
| Vision | create、get、list、revise、approve-main、archive、versions | revise/status 变更要求 `expectedVersion`；main Vision 切换仍用 repository 原子事务；历史版本只读 |
| Goal | create、get、list、revise、archive、versions | 更新要求 `expectedVersion`；版本内容不可变；重复/冲突映射为领域错误 |
| Goal Tree | full tree、subtree、ancestors、depth、leaves、move、sibling order | 一次 SQLite read snapshot 读取；move 检查同项目、环、父节点及乐观版本；排序变更要求相关版本条件 |
| Requirement | create/observe reference、get/list、metadata update、snapshots、acceptance snapshot、goal link/unlink | source observation 必须通过 trusted authority；同源版本幂等；metadata 更新按 aggregate version CAS；跨项目操作拒绝；来源 `verified` 不提升 AECC 验收 |
| Evidence | Artifact registration/observation、Evidence create/verify/read/list/version history | 精确版本不可变；verification 是可信观察；Acceptance 固定引用 Evidence Version，不自行推导充分性 |
| Acceptance | ensure/read criteria snapshot、evaluate、read/list evaluations、record explicit decision、read current/history | 独立 `acceptance:read/evaluate/decide` 权限；评估逐条覆盖 Goal Version criteria；满意项须链接已验证 Evidence Version；决策用 expected decision version CAS；不修改 Goal execution status |

Acceptance `not_applicable` 结果需要同时具备 `acceptance:evaluate` 和 `acceptance:decide`，并记录可信服务端 principal 为批准者。`accepted` decision 只能引用同一 Goal Version 的 `satisfied` Evaluation。Evaluation 和 Acceptance Record 分开写入，不从 CI、PR merge、MAEF Task 或 Requirement source observation 自动生成。

既有数据库模型没有 Goal archive 字段、同级顺序或 Requirement Reference metadata/version。实施采用新的向前兼容 migration 0003：Goal 增加独立 `archived_at`（不混同 `execution_status=cancelled`）和整数 `sibling_order`，Requirement Reference 增加 `aggregate_version` 与 schema-versioned `metadata_json`。旧 Goal 的 `sibling_order` 用 `created_at, id` 顺序一次性回填为从 0 开始的稳定序号；旧行分别读作未归档及空 metadata，Requirement `aggregate_version` 从 1 开始。历史 Goal Version 与 Requirement Snapshot 不改写。无通用 down migration；数据库恢复沿用 Core 的安全备份机制。

Goal sibling order 是同一 Project/parent 下连续、从 0 开始的整数序号，默认采用迁移回填顺序，新增 Goal 默认置于同级末尾。批量重排在一个 immediate transaction 中先核验目标父级下完整、无重复的 Goal ID 集合及每一行的 `expectedVersion`，再统一更新 `sibling_order` 并递增每个受影响 Goal 的 `aggregate_version`；任一冲突整批回滚。跨父级 move 的命令需同时提交完整 source/target sibling ID 列表和各成员的 `expectedVersion`；事务内核验集合精确匹配，保持 source 剩余顺序、将目标追加到 target 末尾，并对两组受影响行原子更新顺序及版本。缺任一集合成员、版本变化或父级不匹配则整批回滚。目标父级与当前父级相同时 move 是无写入 no-op；同级调序走批量重排用例。读取按 `sibling_order, created_at, id` 稳定排序。

Requirement metadata update 使用 `planning_requirement_references.aggregate_version` CAS：请求必须提供正整数 `expectedVersion`；仅 `WHERE id=? AND project_id=? AND aggregate_version=?` 更新 metadata 并加一。冲突返回 409；metadata 相同且版本匹配时返回当前记录，不额外加版本。快照仍 append-only，metadata 更新不能改写观察历史。

## 5. DTO、并发和错误

HTTP DTO 与 repository record 分离；只显式投影允许字段，忽略/拒绝未知关键字段，不将整个 request body spread 到持久化输入。所有对象 JSON 校验 schema version、有限深度/大小和可序列化值；标题、ID、枚举、时间与版本号按服务契约校验。写请求使用 `expectedVersion`（正安全整数）；缺失/非法为 400，版本冲突为 409。

统一错误体：`{ error: { code, message, requestId } }`。稳定 code 包括 `INVALID_INPUT`、`UNAUTHENTICATED`、`FORBIDDEN`、`NOT_FOUND`、`CONFLICT`、`TRUST_POLICY_REQUIRED`、`INTERNAL_ERROR`。SQLite/堆栈细节不回传。请求追踪 ID 由 server 创建或校验为受限格式后返回 `X-Request-Id` 并写入错误体，不作为身份凭据。

## 6. HTTP 路由草案

API 版本前缀为 `/api/v1/projects/:projectId`。首批包含：

- `GET/POST /visions`、`GET /visions/:visionId`、`PATCH /visions/:visionId`、`POST /visions/:visionId/approve-main`、`POST /visions/:visionId/archive`、`GET /visions/:visionId/versions`。
- `GET/POST /goals`、`GET /goals/:goalId`、`PATCH /goals/:goalId`、`POST /goals/:goalId/archive`、`GET /goals/:goalId/versions`。
- `GET /goal-tree`（支持 root/depth 过滤）、`GET /goals/:goalId/ancestors`、`GET /goals/:goalId/children`、`GET /goals/:goalId/leaves`、`POST /goals/:goalId/move`（body 包含 parentGoalId、完整 sourceGoalIds/sourceExpectedVersions 与 targetGoalIds/targetExpectedVersions）、`PUT /goal-tree/order`（body 包含 parentGoalId、完整 orderedGoalIds 和对应 expectedVersions）。
- `GET/POST /requirements`、`GET/PATCH /requirements/:requirementId`、`GET /requirements/:requirementId/snapshots`、`POST /requirements/:requirementId/observe`（仅 trusted source adapter 可调用）、`PUT/DELETE /goals/:goalId/requirements/:requirementId`。

每个创建返回 201，读取/更新返回 200，archive/move/link/unlink 响应包含当前资源或明确的状态结果。Vision archive 必须带 `expectedVersion`；当前 `approved_main` Vision 不能直接归档（409 `CONFLICT`，先原子切换主 Vision）。Archive 是单调操作：首次归档要求 expectedVersion 匹配并递增 aggregateVersion；之后任何已授权的重复 archive 请求均返回现有 archived 记录（不再递增版本），即使请求携带首次调用的旧 expectedVersion，从而支持安全网络重试。Goal archive 同样遵循该重试语义。没有配置可信 API dependencies 时默认 app 不挂载该 adapter；这不是生产身份集成完成的声明。

Acceptance 路由（Goal Version 为唯一已支持对象；Task acceptance 等待 Task domain model）：

- `GET/POST /goals/:goalId/versions/:goalVersionNo/acceptance/snapshot`：读取或幂等创建 criteria snapshot。
- `GET/POST /goals/:goalId/versions/:goalVersionNo/acceptance/evaluations`、`GET .../evaluations/:evaluationId`：分页查询、提交或读取 Evaluation。提交中每条 criterion 显式给 outcome、rationale 和固定 Evidence Version links。
- `GET /goals/:goalId/versions/:goalVersionNo/acceptance`：读取当前 Acceptance Record/head。
- `GET/POST /goals/:goalId/versions/:goalVersionNo/acceptance/records`：分页历史或提交显式 decision，提交需提供 `expectedDecisionVersion`、`idempotencyKey` 和 reason。

Exact retry 返回最初的 command/result，复用同 key 但语义内容不同返回 409。`accepted` decision 需要 satisfied Evaluation；并发 decision 使用 expected version，冲突返回 409。API 不提供 Goal `Achieved` 快捷路径。

## 7. 请求流

```mermaid
sequenceDiagram
  actor Caller
  participant HTTP as HTTP Adapter
  participant Auth as Injected Identity / Policy
  participant App as Application Service
  participant Repo as PlanningRepository
  participant DB as SQLite transaction
  Caller->>HTTP: scoped DTO + expectedVersion
  HTTP->>Auth: resolve trusted context
  Auth-->>HTTP: principal + project permissions
  HTTP->>App: command(context, DTO)
  App->>Repo: scoped read / write
  Repo->>DB: immediate transaction or read snapshot
  DB-->>Repo: result / conflict
  Repo-->>App: record / typed result
  App-->>HTTP: DTO / domain error
  HTTP-->>Caller: response + requestId
```

## 8. 验收与证据边界

集成测试使用真实 `better-sqlite3`、`CoreDatabase`、迁移和 repository；HTTP 测试通过明确标注的 test-only principal resolver 注入身份。Mock 只允许用于纯错误映射/失败注入，不能替代持久化测试。测试通过证明注入 adapter 的行为，不证明未接通的正式身份认证、Tauri/macOS 或完整 MVP-G0。MVP-G0、正式验收和 PR 合并状态均不由本批实现推导。
