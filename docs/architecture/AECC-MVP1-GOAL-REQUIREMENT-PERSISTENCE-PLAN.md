# AECC MVP-1 Goal / Requirement Persistence 设计与迁移方案

> 状态：实施前设计；本文件不修改 AECC-PRB-1.0，也不代表 MVP-G0 已通过。  
> 基线：`codex/feature/mvp1-cloud-foundation`，PR #18，基线提交 `b61539777cc011aa6bf9f8c99646c6ce2cdb14db`。  
> 依据：AECC Core Domain Model §4.2/§6/§8/§10、Lifecycles §3–4、Persistence and SQLite §5.2/§6–9、Aggregates and Transactions §2/§4–5。

## 1. 目标和范围

为 MVP-1 的项目目标基线建立可持久化、可版本追溯、可并发保护的首个领域切片：Vision、Vision Version、Goal Tree、Goal Version、外部 Requirement Reference/Projection 及 Goal-Requirement 关联。

本批不实现 AECC-owned Requirement 正文、Task、Goal Dependency、完整 Goal Tree Revision、Evidence、事件总线或 UI/API。Requirement 默认仍由项目仓库或外部系统拥有；本批保存来源标识和带版本的观察快照，不把缓存变成第二权威源。Source-of-Truth Policy 若指向 AECC，后续需单独设计和验收原生 Requirement Aggregate。

## 2. 聚合与写入边界

- **Vision** 是独立聚合；版本行不可变，Vision 的 `current_version_id` 只指向同一 Vision 的版本。
- **Goal** 是独立聚合；每个 Goal 有一个当前不可变版本。Goal Tree 是查询/规划服务视图，不把整个树做成单聚合。
- **Goal-Requirement** 是规划服务协调的跨聚合关联，复合外键保证 Goal 与 Requirement 属于相同 Project。
- **Requirement Reference** 是外部对象的只读 Projection。每次来源版本/快照更新追加新的快照行，历史观察保留。
- SQL 事务只覆盖本地聚合行和关系；不在事务内访问 GitHub、Provider、MAEF 或文件系统。
- 所有可变聚合更新必须携带 `expected_version`，匹配时版本加一；不匹配返回冲突，不覆盖新状态。

## 3. 概念到关系表映射

| 概念 | 持久化模型 | 不变量 |
|---|---|---|
| Vision | `planning_visions` + `planning_vision_versions` | 一个 Project 可有多条历史/候选 Vision，同一时刻最多一条 `approved_main`；`(vision_id, version_no)` 唯一；版本内容、来源与 hash 不可更新；当前版本必须属于该 Vision |
| Goal | `planning_goals` + `planning_goal_versions` | `goal_kind`、成熟度、执行状态、聚合版本列结构化存储并 CHECK；父 Goal 必须在同一 Project 且不得自指；当前版本必须属于该 Goal |
| Goal Tree | Goal 的 `parent_goal_id`；树读取由规划查询服务构建 | 单行 FK 防悬空/跨 Project；应用服务事务内做祖先检测以阻止多节点环；parent 变更受 expected version 保护 |
| Acceptance Criteria | `planning_goal_versions.acceptance_json` | 与 Goal 内容同版本冻结，JSON 顶层含 `schema_version`；应用层验证结构/条目 ID 唯一/文本非空；不单独复制一份当前验收条件 |
| Stage Entry/Exit Criteria | Goal Version 的 `entry_criteria_json`、`exit_criteria_json`、`planned_window_json` | 仅 Stage Goal 可填写；计划时间窗对 Stage 必填但可明确标为未排期；由 repository/application service 校验；日期窗口不构成完成证据 |
| Requirement Reference | `planning_requirement_references` + `planning_requirement_snapshots` | 外部唯一身份由 Project、source namespace、external ID 确定；观察快照追加写入，含 source version、lifecycle/verification observation、observed time、payload hash、带 schema version 的 JSON；验收条件原样保留为版本化 snapshot 内容，不复制权威正文 |
| Goal ↔ Requirement | `planning_goal_requirements` | 多对多；`(goal_id, requirement_reference_id, relation_type)` 唯一；复合 FK 防跨 Project；关系类型受 CHECK 约束 |

表使用文本 UUID、UTC ISO 时间。外部 ID 不要求全局唯一，唯一键必须包含来源 namespace；删除默认 RESTRICT，历史版本不级联删除。

## 4. Migration 0002 方案

新增不可变文件 `server/migrations/0002_goal_requirement_persistence.sql`。不改写 `0001_core.sql`，无旧数据回填或用户数据改写。迁移在现有 `CoreDatabase.applyMigrations()` 的 `BEGIN IMMEDIATE` 事务中应用并登记 SHA-256 checksum。

预计关系（精确 DDL 在实现和约束测试中固定）：

1. `planning_visions`: `id`, `project_id`, `current_version_id`, `status`, `aggregate_version`, timestamps；status 为 `candidate`, `approved_main`, `archived`；正版本 CHECK；`UNIQUE(project_id, id)`；`UNIQUE INDEX(project_id) WHERE status = 'approved_main'` 固定单一当前主 Vision。
2. `planning_vision_versions`: `id`, `vision_id`, `version_no`, `content_json`, `source_ref`, `content_hash`, `created_at`；`UNIQUE(vision_id, version_no)` 及复合唯一键供当前版本复合 FK。
3. `planning_goals`: `id`, `project_id`, nullable `vision_id`, nullable `parent_goal_id`, `goal_kind`, `maturity`, `execution_status`, `current_version_id`, `aggregate_version`, timestamps；项目/Goal 复合唯一键；复合 FK 限定父项/vision 同项目；`parent_goal_id != id`。
4. `planning_goal_versions`: `id`, `goal_id`, `version_no`, `title`, `description`, `acceptance_json`, `assumptions_json`, `entry_criteria_json`, `exit_criteria_json`, `planned_window_json`, `content_hash`, `created_at`；`UNIQUE(goal_id, version_no)` 和 `(goal_id,id)` 唯一键。
5. `planning_requirement_references`: 稳定本地 ID、项目 ID、`source_system`, `external_id`, `created_at`；`UNIQUE(project_id, source_system, external_id)`。
6. `planning_requirement_snapshots`: `id`, `requirement_reference_id`, `source_version`, `lifecycle_observed`, `verification_status_observed`, `acceptance_snapshot_json`, `snapshot_json`, `payload_hash`, `observed_at`；只追加；按 reference/time 索引，并对非空 `(reference, source_version)` 建部分唯一索引。`acceptance_snapshot_json` 带 schema version，保留来源的验收条目 ID/原文/适用版本；不得据此宣称 AECC 验证完成。
7. `planning_goal_requirements`: `id`, `project_id`, `goal_id`, `requirement_reference_id`, `relation_type`, `created_at`；复合外键确保三者同项目；唯一关系键。

引用当前版本的复合外键在 SQLite 中使用 `(aggregate_id, current_version_id)` 对应版本表的唯一键，以保证指针归属。复合 FK 声明为 `DEFERRABLE INITIALLY DEFERRED`；`current_version_id` 本身 NOT NULL。创建时应用先分配 Vision/Goal 和版本 ID，在一个 immediate 事务内插入聚合（预置指针）及首个版本，延迟 FK 在提交时统一验证。聚合与版本必须一起提交；任何中途失败全部回滚。迁移测试必须验证成功创建及故意缺失版本时提交失败。

### 4.1 状态与校验

- Goal kind：`strategic`, `stage`, `capability`, `milestone`, `operational`。
- Vision status：`candidate`, `approved_main`, `archived`；部分唯一索引确保每项目至多一个 `approved_main`。批准/切换主愿景在一个 immediate 事务内更新旧、新 Vision 状态，CHECK/索引作为并发最后防线。
- Maturity：`unexplored`, `exploring`, `refining`, `defined`。
- Execution status：`proposed`, `active`, `paused`, `blocked`, `achieved`, `cancelled`。
- Requirement observed lifecycle：`draft`, `proposed`, `baselined`, `implementing`, `superseded`, `rejected`, `cancelled`。
- Verification observation：`unverified`, `partially_verified`, `verified`, `disputed`, `not_applicable`。
- DB CHECK 固定枚举、非空字段、正版本和禁止自父；应用服务负责合法状态迁移、版本归属、JSON schema 和 Goal Tree 多节点环。
- 新 Requirement 快照默认 `unverified`；`verified` 观察只描述来源系统的状态，不声称 AECC 已验证，除非后续 Evidence 能支撑。

## 5. Repository/API 设计边界

新增 `server/planning-repository.ts`，遵循当前 `CoreDatabase` 接口；暂不暴露 HTTP/IPC。

- Vision：创建并在一个 immediate 事务写入 Vision + 首个 Vision Version + current pointer；`get`、`listForProject`、`listVisionVersions`、版本化更新（旧版本不可变）。当前主愿景只能通过原子 `approveMainVision` 切换；直接取消当前主愿景会被拒绝。
- Goal：创建 Goal + 首个 Goal Version；读取当前/历史版本；更新内容时校验 `expectedVersion` 并追加版本，旧版本不可变。验收条目必须具备唯一非空 ID 和非空文本；JSON 只允许可序列化值并带 schema version。
- Parent move：在事务内检查同 Project、目标/候选父版本与祖先链；发现自身或重复祖先即拒绝。
- Requirement Reference：首次或重复观察处理幂等；同一稳定外部 ID 追加快照，旧快照不更新；提供最新观察和历史读取。
- Link：校验同 Project、关系类型和目标 ID；唯一约束冲突返回稳定领域冲突。
- 任何 API 不能接收未验证任意 JSON 并直接写库；JSON 需带 schema version，并通过本模块类型和验证器。

## 6. 测试矩阵与证据

| 验证项 | 方法/预期 |
|---|---|
| 0001 → 0002 升级 | 从只有 0001 的临时数据库构造历史 Project/repository/policy；升级后行内容不变，新表存在且 migration checksum 正确 |
| 幂等启动 | 多次打开同一 DB 不重复执行迁移；checksum 不变 |
| 外键与 CHECK | 缺失 Project、跨 Project parent/vision/link、非法枚举、空标题、版本 ≤0、自父、错误 current-version 归属均失败；第二条 approved_main Vision 插入失败 |
| Goal 树无环 | 尝试 A→B→A 的 parent move 在事务中拒绝；失败后原结构与版本保持不变 |
| 事务一致性 | 在创建 aggregate/version/link 中途注入失败，所有相关行回滚；迁移失败不会登记半成品版本 |
| 并发写入 | 多独立连接/进程并发插入唯一外部引用、版本变更和关系；无重复身份/损坏，锁等待有界 |
| 乐观冲突 | 两个调用持同 expected version，最多一个成功；另一个收到冲突，内容不丢失 |
| 历史版本 | 更新产生新不可变 Goal/Vision 版本；旧版本 hash/JSON 完全一致；Stage 计划时间窗与准入/退出条件随版本保留 |
| Requirement 验收快照 | 两个 source_version 的验收条件分别完整保存；后续观察不得更改旧快照；读取返回 source version、原验收条目与观察时间 |
| 快照兼容 | 重复/新 source_version、无 source_version 的观察按幂等键策略处理；快照 schema version 无法识别时拒写 |
| 备份恢复 | 对含 v1/v2 和规划记录的 DB 备份至新路径，从备份打开并核验版本、关系、`integrity_check` 与 `foreign_key_check` |
| 回滚策略 | 不承诺通用 down migration；恢复演练在单独目标文件验证备份。生产数据失败时使用向前修复或经验证备份恢复，不覆盖来源文件 |

只复用 PR18 已有 migration runner、CHECK/foreign-key/backup 基础测试作为基线，不重复无关 Core 测试；Goal/Requirement 新增测试必须覆盖上表对应不变量。最后执行受影响的 `npm run check` 与 `npm run build`，保存原始日志及 SHA-256。

## 7. 实施顺序与完成门槛

1. 设计独立 Review：核对需求映射、跨 Project FK、不可变版本、迁移与测试覆盖；先解决阻塞意见。
2. 只添加 Migration 0002 和 migration-focused tests；验证迁移、约束、历史兼容。
3. 加 Planning repository 与其单元/并发/事务测试；执行 full check/build。
4. 独立代码 Review，修复并回归；保存测试日志/哈希。
5. 提交并创建依赖 PR #18 的 stacked PR；持续 CI。遵循合并授权，不自动合并。

本切片的 Implemented/Tested/Verified/Merged/Accepted 分别报告；PR 开启或 CI 通过不等于合并或用户验收。MVP-G0 保持 OPEN，macOS Native/Tauri 专项仍单独验证。

## 8. 未覆盖项与后续决策

- AECC-owned Requirement Aggregate 和 source-of-truth policy 写入行为。
- GoalDependency、GoalTreeRevision 历史、领域事件/审计/outbox。
- Evidence-backed Requirement verification 和 Goal Achieved 命令。
- API/IPC 和 UI。
- macOS Native SQLite/better-sqlite3 兼容性由 Mac 专项会话验证。

