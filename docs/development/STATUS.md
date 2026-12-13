# AECC 研发恢复入口

## 当前状态（2026-12-13，PR #9 最终核对）

- **主线与 V0.3 基线**：main `f185978f55db5c87806ceaeb2699604b2b23f5af`，PR #8 功能集成提交 `5aaafa3bd805daaa8f0a6a78330093230fb2f65b` 与后续文档提交 `f185978` 的 CI 均成功。PR #8 已完成独立评审；V0.3 限定产品验收通过范围为可信本地、公开 GitHub 只读及实际验证的 MAEF 0.3.28 v1/v3 查询能力。私有仓库、v2、真实非空 GitHub 里程碑、Ubuntu/systemd、多用户部署仍未验证。
- **PR #9 当前状态**：`feature/v0.4-agent-monitoring-mvp` 最新 Head `c9533abb2b7cc6c426e2caf8ad6fb77da0217f1f`，PR #9 OPEN 且可合并；两项 CI `49076050179`、`49076046848` 均成功。独立评审针对该精确 Head 未发现可操作阻断问题。用户授权下，质量门禁已满足，PR #9 可按 merge commit 合并以保留测试提交祖先关系；合并后仍需核对主线 CI 与 MAEF recover，不据此标记正式验收。
- **MAEF 0.3.28 原生账本**：`progress check` 为 `VALID_WITH_HISTORICAL_WARNINGS`，没有当前结构问题，三条历史摘要警告保留。原 V0.3 合并快照中的五项测试曾为 `REQUIRED_CURRENT`；V0.4 修改命中任务验证输入后，这五项已被原生安全周期取代。当前 `TASK-PROJECT-TASK-VIEW`（revision 13，`VERIFYING`）与 `TASK-AGENT-RUN-MONITORING`（revision 5，`IN_PROGRESS`）各有四项 `BUILD/CHECK/E2E/REAL-WORKSPACES-AF076D3`，均 `REQUIRED_CURRENT`，绑定实现提交 `af076d3794585395d362790d53a1899b5a98d982`。旧 `BUILD-V0-3`、`CHECK-V0-3`、`E2E-V0-3` 记录及原摘要未改写；保留证明见 `evidence/maef-task-query-0.3.28/OLD-TEST-RECORD-PRESERVATION.json`。
- **MAEF 完整 recover**：最新原生远程 recover 已查询 PR #9 当前 Head，状态仍为 `NEEDS_REVALIDATION`：两项任务均有 `LOCAL_EVIDENCE_CLEAR`，四项所需测试当前、无本地 blocker；两项任务分别仍是 `VERIFYING`/`IN_PROGRESS`，PR #9 仍 OPEN，测试与合并主线的关系为 `UNKNOWN_NEEDS_REVIEW`。三个历史摘要警告继续存在，正式验收为 `UNKNOWN_NOT_INFERRED`。原生输出见 `evidence/v0.4-agent-monitoring-20261213/PROGRESS-RECOVER-FINAL-PR9.json`、`PROGRESS-CHECK-FINAL.json` 与 `PROGRESS-TASKS-FINAL.json`。
- **V0.4 Agent MVP**：已提供本地 Agent 注册、能力配置、显式项目/MAEF task/session 关联，以及全局和项目视图；不存储凭据、prompt、日志或会话正文。没有获得适用于 AECC 服务端的真实运行状态接口，所以运行状态/活动时间、会话详情、日志与 Token 用量明确显示不可用或未知；注册信息不冒充真实运行。平台接口调查与隐私边界见 `V0.4-AGENT-INTERFACES.md`。
- **实现与实际验证**：代码提交 `af076d3` 的 `npm run check`（29 项及安全扫描）、`npm run build` 和 Playwright（15 项）通过。loopback AECC 实际读取四个 MAEF 0.3.28 工作区任务数为 MAEF 4、IMU Analyzer 31、UIM 0、AECC 2；AECC task ID 查询及详情可用，Agent 视图明确呈现遥测不可用，页面错误为 0。四个 `.maef` 文件树查询前后摘要一致。证据保存在 `evidence/v0.4-agent-monitoring-20261213/`。

恢复时复核 main、PR #9 Head/CI/评审、MAEF 0.3.28 原生 check/recover/tasks 及工作区身份。即使 PR 合并或 CI 成功，也不把任务阶段、Agent 注册、MAEF recover 状态解释为真实运行数据或正式产品验收。

## 历史恢复记录

以下内容为历史快照；其授权和“当前状态/下一步”只适用于当时，不覆盖本节。历史失败及后续修复保留供审计。

### PR #6 合并前检查点（2026-12-13）

- **main 与 PR #4/#5**：PR #4 合并至 main `4f436c51473374e9f202f60e72a80d9424550724`；PR #5（跨项目 MAEF 原生任务总览）合并至 main `6234c4513c715e673e996c17b08427f251064042`。PR #5 Head `be6a80ad0d00e2825ae24337e5596b7270fd4d0f` 的两个 CI 检查通过，main 集成 CI run `49057173821` 成功。本地 main 已同步；当前分支 `docs/v03-main-checkpoint` 只整理恢复状态快照。
- **已交付的 V0.3 总览**：首页分别展示 GitHub 与 MAEF 原生统计，不通过名称合并任务；从绑定身份匹配的 MAEF `task_stages` 统计总任务、阶段分布和原生 `BLOCKED` 阶段任务；项目重新验证状态只在 MAEF 明确提供布尔 `revalidation_required` 时显示，否则未知。空 `task_stages` 表示当前账本未记录阶段项，不等于项目没有其他任务。无完成百分比，也不推断正式验收。
- **MAEF 接口跟踪**：MAEF main `5d1192fa91f4fbe69661601bd3f2165f85122c7c`，版本 `0.3.25`；Issue #112 仍 OPEN，尚无结构化只读任务详情契约。AECC 不解析账本、不猜测标题、描述、依赖、需求关联或里程碑。待框架提供稳定只读接口及安全历史证据恢复/重新验证路径后，再更新自身任务绑定并接入详情字段。
- **AECC 自身 v3 账本**：`TASK-PROJECT-TASK-VIEW` 原生阶段 `VERIFYING`，账本实现提交仍绑定 `0020c0b85dab9a4ef2228bcc866c5f64daf528ba`；`progress check` 当前 `INVALID`，三项不可变旧证据的 `STATUS.md` artifact 摘要与现文件不一致。原生 `task-record` 拒绝更新；未修改/删除旧证据或绕过 MAEF。`progress recover` 为 `NEEDS_REVALIDATION`，正式验收 `NOT_ASSESSED`。这项账本问题不代表 PR5 验收或开发完成。
- **实际工作区浏览器验证**：隔离 loopback AECC 绑定 MAEF、IMU Analyzer、UIM、AECC 四个真实本地工作区（配置在 `/tmp`，无 GitHub Token）。浏览器展示 36 项有阶段任务、1 项原生 `BLOCKED`、4 个项目 `revalidation_required=true`，逐项目有来源、版本、更新时间和异常状态，页面脚本错误为 0。UIM 空摘要按原生空阶段记录显示；数据是该次只读快照，不是完成度或正式验收。
- **自动化与构建证据**：`npm run build` 成功；`npm run check` 成功（22 项服务端/安全检查）；Playwright 13 项通过，其中含跨项目总览聚合、未知字段和原生阻塞任务回归；PR5 双 CI 与 main 集成 CI 均通过。正式验收仍未进行。
- **Ubuntu 部署边界**：当前执行容器是 Debian 13 且无 systemd manager，未验证真实 Ubuntu 的安装、启停、重启、权限、升级、回滚或访问控制。复用现有 systemd unit 和 [Ubuntu 运维说明](UBUNTU.md)；等待真实 Ubuntu 环境及部署授权。不开放公网，不使用真实私有凭据。
- **其他未验收场景**：真实私有仓库、真实非空里程碑、多用户远程部署仍未验证。任务 DONE、CI 成功、PR 合并不表示正式验收。

恢复时先核对 main、当前分支、MAEF 版本、Issue #112、PR/CI 和原生账本；`progress check` 当前会报告历史 artifact digest mismatch。不要覆盖不可变测试记录，或把阶段、CI、合并与正式验收混为一谈。

**当前授权**：继续普通 V0.3 产品研发和只读 MAEF 集成。不得修改 MAEF 产品代码、绕过 MAEF 历史证据保护、公网开放或使用真实私有凭据；真实 Ubuntu 部署和正式验收需要相应环境与明确授权。


### PR #5 合并前检查点（2026-12-13）

- **main 与 PR #4**：PR #4 已于 2026-12-12 squash 合并，main 集成提交 `4f436c51473374e9f202f60e72a80d9424550724`；合并后 CI run `49006016024` 成功。PR #4 Head `1d9eac74854c6d975ecdc33632e5f2ab103a825c`，集成提交 `4f436c5`。本地 main 与 origin/main 一致，工作树已切至新开发分支 `feature/maef-global-overview`。
- **MAEF 接口跟踪**：MAEF 当前 main `5d1192fa91f4fbe69661601bd3f2165f85122c7c`，版本 `0.3.25`；Issue #112 仍 OPEN，尚无结构化只读任务详情契约。AECC 继续仅用 `progress recover --summary` 原生字段，不解析账本、不猜测标题、描述、依赖、需求关联或里程碑。
- **AECC v3 自身账本**：任务 `TASK-PROJECT-TASK-VIEW` 原生阶段 `VERIFYING`，实现提交字段仍是 `0020c0b85dab9a4ef2228bcc866c5f64daf528ba`。`progress check` 当前 `INVALID`，原因是三项不可变旧测试证据均引用更新前的 `docs/development/STATUS.md` 摘要。MAEF `task-record` 拒绝更新；未改写历史测试/摘要或绕过原生接口。`progress recover` 返回 `NEEDS_REVALIDATION`，正式验收 `NOT_ASSESSED`。等待 MAEF 提供安全的证据保留及重新验证路径后再更新任务记录。
- **本阶段产品工作**：当前分支正在加入项目总览中的独立 MAEF 原生任务统计、阶段分布、`BLOCKED` 阶段任务和 `revalidation_required` 原生标记展示。GitHub 与 MAEF 分区显示，不按名称关联；缺失字段保持未知，不计算完成百分比，不推断验收。
- **实际工作区浏览器检查**：隔离 AECC 实例只绑定 `/workspace` 下 MAEF、IMU Analyzer、UIM、AECC 四个本地工作区，运行于 `127.0.0.1:3211`，配置位于 `/tmp`，没有 GitHub Token。浏览器读到四项目的真实 MAEF 0.3.25 摘要：36 项有阶段任务、1 项原生 `BLOCKED`、4 个项目原生 `revalidation_required=true`，且逐项目显示阶段与更新时间；页面脚本错误为 0。UIM 返回空 `task_stages`，展示为原生账本未记录任务阶段（0 项），不等于整个项目无任务。该烟测是本地工作区的原生摘要消费，不是正式验收。
- **Ubuntu 部署边界**：当前环境是 Debian 13 容器，不是 Ubuntu，且没有 systemd manager。没有执行或声称完成 Ubuntu 安装、启停、重启、权限、升级、回滚、代理访问控制验证；复用已提交的 `deploy/ubuntu/aecc.service` 与 [运维说明](UBUNTU.md)，等待用户提供真实 Ubuntu 环境和部署授权。没有开放公网端口或使用私有凭据。
- **验证与验收**：PR #4 的 build、22 项服务端/安全检查、12 项 Playwright 和合并 CI 证据保留。本轮跨项目总览通过 `npm run build`、`npm run check`（22 项服务端/安全检查）、Playwright（13 项，含未知项目/原生阻塞聚合回归）及四个真实本地 MAEF 工作区的浏览器烟测。四个本地摘要合计 36 项有阶段任务、1 项 BLOCKED、4 个项目要求重新验证；这些值是该次只读快照，不是完成度。真实私有仓库、真实非空里程碑、多用户远程部署和正式验收仍未验证/授权。

恢复时先核对 main、当前分支、PR/CI、MAEF 版本及原生 `progress check`/`recover`。历史账本当前 INVALID，不得据此覆盖旧证据；CI、合并、任务阶段或 `ready_to_resume` 均不代表正式验收。

**当前授权**：用户授权继续 AECC V0.3 普通产品开发和只读 MAEF 集成。MAEF 产品代码修改、MAEF 原生历史证据修复、公网开放、真实私有凭据、真实 Ubuntu 服务器部署和正式验收均不在授权内；只有在框架提供安全接口后再更新 MAEF 任务证据。


### PR #4 合并前检查点（2026-12-12）

- **基线与 PR #4**：开发分支 `feature/project-task-views` 基于 main `8eb57e432ace4f3b3e16857d34c6c45cc918c84c`。本轮代码评审目标 Head `497bb1a4061b65ee982bc45d3062ba8ac54a229d` 已通过独立复审和两个 CI `verify` 检查（run `49005610180`、`49005605494`）；PR #4 在该检查点为 OPEN，是否有后续状态须以 GitHub 实时查询为准。独立复审发现的列表状态串项已按 task ID 修复并测试。
- **当前开发与 MAEF 依赖**：项目工作空间现分别呈现 GitHub Issues 和 MAEF 原生任务摘要、阶段筛选/看板/详情及显式证据关联。Issue #112 跟踪的完整 MAEF 只读任务查询契约尚未交付；MAEF 0.3.25 `progress recover` 不提供真实标题/描述、依赖、需求关联及研发里程碑对象，AECC 不自行解析账本或猜测关联。未从权威 MAEF 来源取得的字段不声称已接入。
- **本轮本地验证**：最新工作树 `npm run build` 成功；`npm run check` 成功（22 项服务端/安全检查）；Playwright 成功（12 项）。独立修复覆盖旧仓库状态清理、异步加载隔离、空/异常返回、原生测试对象结构、诊断可见性及 `task_ids` 精确关联。该结果是本地工作树证据，不等同 PR CI 或正式验收。
- **AECC 自身真实 v3 消费**：MAEF 0.3.25 原生账本包含 1 项任务、3 项历史测试；任务阶段是 `VERIFYING`，验收仍 `NOT_ASSESSED`。本轮最初在更新状态文档前 `progress check` 返回 `VALID`；由于三项旧不可变测试工件都指向 `docs/development/STATUS.md` 的旧 SHA，更新该状态文件后，当前 `progress check` 现为 `INVALID`（三个 artifact digest mismatch）。MAEF 原生 `task-record` 拒绝更新实现提交/验证输入；没有绕过 CLI 或修改旧证据。真实 CLI recover 返回 `NEEDS_REVALIDATION`，旧测试适用性 `REQUIRED_UNKNOWN`、实现差异未匹配、远端 PR 身份核对在此 CLI 环境未知。本地隔离 AECC 实例（配置在 `/tmp`、只监听 `127.0.0.1:3210`、无 GitHub Token）经真实 adapter API 读取 v3 账本；Playwright 浏览器打开 AECC 空间的 MAEF 任务列表与详情，显示 `TASK-PROJECT-TASK-VIEW`、`VERIFYING` 和 `NEEDS_REVALIDATION`，页面脚本错误为 0。以上依次证明原生账本结构、CLI 查询、AECC adapter 消费和浏览器呈现；不证明该任务完成、测试当前适用或正式验收。
- **MAEF 当前记录**：原生 v3 task 阶段已核对为 `VERIFYING`；任务记录仍绑定旧实现提交 `0020c0b85dab9a4ef2228bcc866c5f64daf528ba`。尝试通过 MAEF 原生 `task-record` 更新实现提交与验证输入时，MAEF 拒绝操作：关联的三个不可变旧测试记录仍引用已更新前的 `STATUS.md` SHA，报告 `artifact digest mismatch`。未绕过原生写入接口或改写历史证据；需 MAEF 侧提供保留旧证据的更新路径后再绑定最终提交。本轮继续保留阶段，不提前改成 DONE。授权引用只说明用户授权开发，账本不认证授权主体，也不表示正式验收。
- **Ubuntu 与长期使用**：新增 `deploy/ubuntu/aecc.service` 和 [Ubuntu 运维说明](UBUNTU.md)，覆盖安装、loopback 启动、停止、升级/回滚、权限及故障恢复。`systemd-analyze verify` 在此受限容器无法创建 `/run/systemd` 而未能完成；容器也没有 systemd manager，因此 unit 校验和真实 systemd 生命周期验证均未完成。隔离 Node 服务和真实 MAEF adapter 在 loopback 工作正常。Ubuntu 主机部署、代理认证、私有仓库读取及公网开放均未执行。
- **正式验收范围**：V0.2 既有的限定验收不扩大。真实私有仓库、真实非空 GitHub 里程碑、真实 MAEF v2/v3 项目群以及多用户远程部署仍未做正式验证。PR 合并与 CI 成功都不代表正式验收。

恢复时先核对分支、工作树、PR 最新 Head/CI/评审，再执行 MAEF `progress check` 与 `recover`；不得把 `VERIFYING`、`ready_to_resume`、CI 或合并推断为授权或验收。

**当前授权**：用户授权 V0.3 范围内的 PR #4 整改、独立复审、必要验证与普通 PR 合并，以及 MAEF 只读消费和 Ubuntu 隔离部署准备。公网开放、真实私有凭据读取、真实服务器部署、多用户正式部署、重大权限/架构变化及正式验收超出范围。PR #4 只有在最新 Head 的独立评审及质量门禁通过后才可按授权合并。


## 路线和需求追踪

以 docs/MVP.md 八项验收条件为唯一功能基线：项目注册 → 独立空间 → 任务与研发活动 → 跨项目总览与可信刷新 → 安全隔离及真实数据验证。实现和验证证据随本文件更新，正式验收仍由用户决定。

技术决定：React/TypeScript + Express 同进程轻量代理；本地 JSON 项目配置，无数据库。GitHub 只读 GET；服务端可选 GITHUB_TOKEN，不读取/转发宿主 Git 凭据。公开仓库可匿名访问，私有仓库需要用户为运行实例提供只读 token。MAEF 不作为前端或任务引擎依赖。

## MAEF

已读取本会话 MAEF Skill；克隆 zwdjoin/maef main 核实当前版本 0.3.25（pyproject.toml），采用宿主原生 Skill + Git + 项目原有需求及本恢复入口；不复制 MAEF 状态机、授权或验收机制。MAEF README 支持按需 editable Python 安装及只读 progress recover，不要求部署完整框架。本版无深度 MAEF 接口要求，暂不引入 Python 运行依赖。

## 当前状态

已实现 V0.1 候选版并提交 PR #1，尚未合并或正式验收。本轮在原分支完成安全整改和验证补齐；V0.2 仅调查及设计，不实施产品功能。恢复基点 feb3d3a 的 CI 已成功，独立 Agent 评审及测试证据见 PR 评论；新提交须重新验证和评审。

## 恢复

先读本文件、docs/MVP.md，再核对 Git 分支/脏树/远程 PR 与 CI；保留未提交修改。运行 npm ci、npm run check、npm run test:e2e。不得将 Issue closed、PR merged 或 CI success 推断为正式验收。

## 历史中间验证尝试（下列“正在”仅描述当时状态）

- MAEF main 5d1192fa91f4fbe69661601bd3f2165f85122c7c，0.3.25，在隔离 venv editable 安装并执行 progress recover --summary，退出 0，RECOVERY_INFO_ONLY；无既存进度账本。
- 依赖首次安装因默认 npm cache 不可写失败；改为工作目录 cache 后安装成功。
- 初次 build 和 E2E 在界面文件尚未生成完时启动，分别因缺少 index.html/style.css 失败；不是最终验证，保留此失败记录，待完整代码重跑。
- 后端测试 7 项通过（工作树阶段）：配置持久化/并发重复、分页、仓库隔离、只读请求、权限/限流/网络/格式/截断、正文超时、部分失败资源时间与旧缓存。
- 独立检查发现正文读取超时覆盖不足，已修复并加入测试；发现项目配置编辑旧详情残留，正在修复。匿名真实 API 原生 Node fetch 网络失败，调查 Cloud 代理适配中，尚不记成功。

## 本批完成情况

MVP 八项均已有实现，详见 ACCEPTANCE.md，待正式验收。项目注册、独立工作空间、任务/看板/筛选/详情、PR/CI/里程碑、跨项目汇总与错误来源时间已集成在当前开发分支。独立检查发现的问题已修复。

最终工作树阶段 npm run build 通过，7 项服务端测试通过；4 项 Playwright 测试通过。E2E 中间一次失败原因是测试尝试穿过模态框点击侧栏，改为模拟浏览器路由变更并验证旧详情消失后通过；不是隐藏产品失败。

Node 原生 fetch 初始未采用 Cloud 环境代理导致四项目网络失败，使用 Node 24 NODE_USE_ENV_PROXY=1 修复，启动脚本已启用。应用适配器真实只读四项目成功摘要见 real-smoke.json；公开匿名数据，不代表私有凭据场景已验证。运行服务端口 3000。下次恢复先检查 PR/CI 和本分支，而非重新实现。

首个完整实现提交 e0d15d9（含真实 smoke 摘要）。后续可视检查将所有项目未知时全局计数从 0 改为“未知”，避免误读。干净依赖安装 npm ci 成功；后续测试提交精确绑定见 Git 提交与 PR 检查。本报告不复制 GitHub 实时 CI 状态。


## 本轮收尾与下一步

授权：用户“V0.1 收尾及 V0.2 研发准备”请求，允许原分支安全整改、测试、文档、PR 更新；明确保持 OPEN，不合并、不正式验收。V0.2 仅调查设计，后续实现须等 V0.1 合并及实施授权明确。

恢复核对：PR #1 原 Head feb3d3a，CI run 48989860520 success；独立评审评论 #issuecomment-7653996305 绑定相同完整 SHA，验证评论 #issuecomment-7654007513。本地干净、无重复实现。上述评审不自动覆盖此次新提交。

实际整改：loopback 默认与 Host/Origin 访问边界；随机模拟认证/权限失败及配置竞态隔离测试；非空里程碑完整 fixture；凭据 canary 构建检查；有界缓存、失败退避及请求预算。修复任务详情缺少里程碑关联，缓存过期提示随时间更新。Vite 保持原工具仅改本机监听。详见 ACCEPTANCE.md 与 closeout-verification.json。

本轮历史失败保留：默认 E2E 命令因机器没有 Playwright 随附浏览器而未启动测试，改用现有系统 Chromium 后 6 项通过；真实 UI 烟雾第一版从 CDP response listener 取大响应时遭 inspector cache eviction，属于验证脚本读取限制，改用 APIRequestContext 获取并缓存真实快照后四项目 UI 验证通过；未修改或虚构真实项目数据。

MAEF 最新 main 5d1192f / 0.3.25 已实际核对。V0.2-MAEF-ADAPTER.md 记录原生只读恢复能力及真实命令结果：无账本不是无成果，非零退出的诊断 JSON 仍需展示，授权引用不等于授权，正式验收未知不能升级。recover 不提供完整任务标题/描述，不能用可能写 SQLite 的 task show 冒充只读补足。未开发 Adapter 产品代码。

下一步：核对本 PR 最新 Head 的 CI、独立评审及验收报告；用户决定正式验收与后续合并。真实私有仓库凭据仅安全绑定于服务进程，未配置不阻塞公开/模拟验证，保留缺口。V0.2 本地受控工作空间只读恢复方案待独立实施授权。运行 3000 的实例为显式 Cloud 预览配置，代码默认仍仅本机。

## V0.4 Codex Adapter 实施与本机验证（2026-12-13）

本批授权来源为用户“AECC V0.4 Codex Adapter 实施任务”及指定仓库 `git@github.com:zwdjoin/aecc.git`。基线 main `9ee1649`（注册 MVP 已合并）。新增 `server/codex-adapter.ts`、契约测试、显式本机 smoke 驱动属于本次用户明确授权的 Adapter/测试范围；未改 MAEF 框架和历史证据，也未直接修改原生账本。V0.4 继续 **IN_PROGRESS**。本机是全新检出，云端尚未提交的 V0.3 DONE 记录未带入，未触碰或回退该现场；旧 STATUS/验收段落保留为历史，不当作当前云端账本事实。

已实现：本机运维配置的 WebSocket 只读连接、服务端 Session allowlist 与 Agent 登记/项目绑定交集、0.166.0 版本门控、原生会话状态、最新 Turn 状态、来源/本地观测时间、断线/过期/未知诊断。没有任意 Agent 控制 HTTP 接口。注册模型配置与观测模型独立；Token 缺失为 null。原生状态与研发验收不互相推断。

实测发现第二个只读连接没有接收到执行客户端的 Turn 结束通知，故补充 `thread/turns/list` 最新一条元数据轮询，`itemsView=notLoaded` 不获取 items；0.166.0 需要在 initialize 声明 experimentalApi。调用源和原生时间明确展示，未将轮询结果标成通知。原始 thread/read 自带的 preview 等立即投影丢弃，不保存或输出。0.172.0-alpha.2 只做契约级版本拒绝测试，未在当前 Mac 安装/运行该版本。

验证：39 项服务端/契约测试、构建、安全扫描通过；16 项本机 Chrome Playwright 回归通过（含明确标注模拟的状态测试）。旧 MAEF 测试在 Mac 的临时目录别名及 120ms Node 启动时限导致失败，已仅修测试夹具为 canonical 路径及 1500ms 时限，再全部通过。真实 smoke 前两次分别暴露跨连接事件不可见、缺 experimentalApi；已按错误最小修复，保留失败说明。

真实 CLI 0.166.0 + AECC HTTP + Chrome 页面 smoke 成功：新测试 Session 的 id/sessionId 相同，idle → active → idle，Turn interrupted；来源时间 `2026-12-13T08:36:54.000Z`，本地观测 `2026-12-13T08:36:54.051Z`，Token null，控制路由返回 404。未进行模型正常完成或真实 Token 验证，也不宣称支持。独立审查发现并修复了跨项目绑定保存、断线/TTL/连接初始化门控、无观测来源标记问题；后续复审与 CI 以功能 PR 为权威。云端现场浏览器验证仍待实际环境，当前仅有本机验证，不能冒称云端通过。

## 当前：V0.4 限定验收与日常 CLI 来源（2026-12-13）

用户明确授权对 `d4f2cde` / CI `49088475045` 的可信本地 0.166.0 指定 Session 只读监控进行限定验收，范围和排除项已追加到 ACCEPTANCE.md；不升级为完整 V0.4，仍 IN_PROGRESS。新增 CLI stdout 白名单过滤器及只读快照适配器，复用注册/Session/项目/MAEF task；没有新任务控制接口。设计与用量去重口径见 PRODUCT_ROADMAP.md 的 V0.5 最小设计。

首次不带代理的只读 ephemeral 模型任务在 90 秒截止后停止，未取得用量；发现系统已有 127.0.0.1:10808 代理、CLI 没有代理环境变量后，无认证 HEAD 经代理收到 405（端点可达），仅重试一次：官方 CLI 0.166.0 新 Session 正常 turn.completed / exit 0，真实输入 18873、输出 7、缓存读/写 0、推理输出 0。没有追加模型调用。保留必要元数据于 real-usage.json，未保存 prompt、回复、认证、raw JSONL 或 stderr。提供者模型 ID、真实运行时长未提供，保持未知。0.166.0 精确源码确认 CLI usage 来自 session total，按覆盖快照处理，不能做 turn 增量求和。

日常 CLI daemon 的官方只读 version 返回 CLI 0.166.0 / appServerVersion 0.177.4；未启动/停止/重启该 daemon，未查询其会话。官方支持 proxy/remote，但这个实际版本仍未验证，不能按 0.166.0 放行。用户提供 `chatgpt.com/local/6b1d6281-1794-83ea-bb29-fc292416f17a` 用于云端定位；元数据工具未找到该 ID，可访问云端配置仍无 AECC。因此未读取云端文件或未提交差异，未覆盖 V0.3 DONE 更新。没有用户指定的既有私人 Session，日常私人会话接入仍待准确 ID 与该版本授权验证。

本机原 MAEF 检出只有 0.3.4，不用于写现行账本；临时检出官方仓库确认 0.3.28，后续只通过其原生 task/test-record 更新 V0.4，V0.3 任务及历史证据保持不动。新功能验证与精确实现提交、复审及 CI 以本功能 PR 和追加原生记录为准。

本轮功能验证：44 项服务端/契约/采集器测试、构建和安全扫描通过，17 项本机 Chrome 浏览器测试通过。独立复审发现并修复无界读取竞态、持久化错误吞掉和不合法时间/事件组合；专项独立复测 5 项通过。采集器首个安全快照即输出 Session ID，支持运行中登记。真实新 CLI 样本与功能的模拟回归证据明确分开。

MAEF 原生更新已落地：仅 TASK-AGENT-RUN-MONITORING revision 8（IN_PROGRESS）绑定实现 `891afb05bd7716b371f0e27bc5417f885f9bc46e`，追加 CHECK-CLI-891AFB0 与 E2E-CLI-891AFB0；recover 对两项均返回 REQUIRED_CURRENT，任务 LOCAL_EVIDENCE_CLEAR。全项目 recover 仍 NEEDS_REVALIDATION，涉及旧 V0.3 记录及历史证据，未伪造为全项目恢复通过。V0.3 任务文件和历史测试原文未改写，云端 DONE 尚未同步核对。

当前功能 PR #11 已建立；V0.4 通过原生 task-record 追加该 PR 关联至 revision 9，原 PR #9 关联保留。代码实现仍为 891afb0，证据输入基准与测试适用性未变。集成/CI 实时状态以 PR #11 为准，不预填合并结论。

## 当前恢复入口：V0.5 模型与资源中心（2026-12-13）

用户完整授权为本轮“AECC V0.5 模型与资源管理中心研发”，基线 `4204b305e9ed156967a4fc466cd541d936915cd4` / main CI `49090437621`。使用 MAEF 0.3.28 原生 project-record 追加 CHG-MODEL-RESOURCE-CENTER（project revision 4），原生 task-record 新建 TASK-MODEL-RESOURCE-CENTER。V0.3 和 V0.4 任务原文及全部历史测试保留；不可读云端现场仍未覆盖。

已实现全局 `/resources` 与项目“资源统计”、Session/Agent 详情、六个用量组件及已知合计、来源/接口版本/时间/口径、筛选和独立持久历史。后台仅采集明确注册+白名单 Codex Session。资源历史使用 AECC_DATA_DIR/resources.json，累计量去重、独立最新观测、乱序/回退/冲突/重关联诊断、模拟隔离、冻结历史归属。达到容量上限保留旧历史可读，不自动丢弃记录。首次默认误将重复测试中“移除共享 Agent”当普通刷新导致历史数断言失败，已修正夹具使重复读取使用同样关联集合；真实关联变化仍保留诊断。

独立审查修复：新鲜度/终态被去重吞掉、accepted 用量与其他观测来源混合、模拟回退影响真实计数、写出超过读上限的文件、其他平台同 Session 遮蔽 Codex、采集失败导致历史接口不可读。分别补存储和 HTTP 回归。真实/模拟诊断也按来源隔离。

两个新真实 CLI Session 用于 AECC 工程任务，分别产出 counter/reset 测试向量和 coverage 测试向量（已核对并用于自动化测试），没有重复无意义模型问答。仅使用既有 Mac 系统代理和官方登录，未购额度或配置 API Key；采集器未保存 prompt、回复、raw JSONL、认证或 stderr。真实安全快照在 evidence/v0.5-resources-20261213/session-a.json、session-b.json。两者均 turn.completed；输入 153661、输出 978、缓存读取 111872、缓存写入 0、推理输出 0，输入+输出算术合计 154639。模型 ID、原生时间、费用/额度保持未知；本地观测耗时与 CPU/推理时间严格区分。

真实 smoke 已通过全局/项目页面、详情、两个独立 Session 与 Agent/MAEF 归属、重复读取合计不变、移除采集源后的应用重启恢复、其他项目隔离；保存历史数 2。模型未再次调用。当前 53 项服务端测试、18 项浏览器测试、构建、安全扫描通过，后续精确实现 SHA、原生测试记录和 CI 以本功能 PR 及追加记录为准。V0.5 交付后建议限定范围验收，不宣称完整资源覆盖、成本核算、所有事件历史或多进程写入支持。V0.4 继续 IN_PROGRESS，剩余接入事项不阻塞本批。

V0.5 精确实现提交 `57a7f5272cce2a36cc87ad7f1554d30780bb26b3`；MAEF 原生 task-record 更新至 revision 3 / VERIFYING（待验收），三条 CHECK/E2E/REAL-RESOURCES-57A7F52 为 REQUIRED_CURRENT，LOCAL_EVIDENCE_CLEAR。全项目仍 NEEDS_REVALIDATION，不以新任务证据覆盖其他任务。独立复评针对该实现无集成阻断，资源/HTTP 专项 9 项独立测试通过。原生记录与测试日志随同一功能 PR 保存，CI/合并事实以 PR 实时状态为准。

补录核对将 session-a/b 两份真实样本显式加入 verification_inputs，并关联实际 PR #12，任务 revision 4。旧 PASS 记录保留，按新基准重跑。REAL-RESOURCES-R2-57A7F52 在项目页面导航超时，已原生登记 FAIL，未覆盖为成功。后续定位发现验证静态副本置于 .data 点目录导致 SPA sendFile 返回500；改用独立非点临时目录固定静态构建，并在验证结束清理。资源页也不再触发无关 GitHub/MAEF 查询。修复后两个真实历史 Session 的全局/项目页面、去重及无来源重启均已重新通过，未重跑模型；下一组精确实现证据替代旧要求，历史失败继续保留。

最终修复实现 a104a7af490082eb9334e9e5845047ef0051ac63，三条 CHECK/E2E/REAL-RESOURCES-A104A7A 新记录已原生登记，任务 revision 6 / VERIFYING。补齐两份样本输入和 PR #12 关联后，最终53项服务端、18项浏览器及真实历史页面复验通过；R2 FAIL 保留为历史，不冒充原尝试成功。最新独立复评无代码阻断，9项专项独立通过。仅本机预览3015使用本轮已保存历史，未接入其他会话。CI/集成状态从 PR #12 查询，不另建状态PR。

## 当前恢复入口：V0.5 限定验收与 V0.6 受控委派（2026-12-13）

用户授权基线 cd94e755da213fea23a42a844250bbaaefc1b175 / main CI49123496049。已核对 V0.5 三项 PASS 的 artifact SHA-256，按本轮明确限定验收将 TASK-MODEL-RESOURCE-CENTER 原生更新至 revision7/DONE；仅表示既有实施任务在可信本地0.166、两个授权Session、安全元数据及单进程范围完成，不代表完整产品验收。旧 PASS/FAIL 全部保留；V0.3/V0.4和未知云端工作树没有覆盖。

V0.6 新增 CHG-CONTROLLED-DELEGATION / TASK-CONTROLLED-DELEGATION，通过原生接口记录授权和任务。仅固定原生CLI0.166、canonical普通Git工作区与仓库origin匹配、已注册Codex Agent绑定项目。UI预览不启动；原始预览nonce及用户确认匹配后才持久授权/starting再fork。目标/提示词只在内存10分钟，持久记录仅摘要、绑定/权限指纹及执行事实，CLI stdin传递目标，不放argv。进程异常/超时与正常结束分开；重启未知不自动执行；Agent文件锁保留不确定任务。不存在通用Shell、浏览器路径/argv/env指定或自动MAEF任务推进。

执行权限实测发现，仅root-deny+minimal-read仍可读取临时目录外层canary，故显式拒绝slash_tmp/tmpdir；加入后工作区内读允许、外层/其他项目自建canary及symlink读取拒绝、写入拒绝。网络使用自己HTTPcanary做启用网络正控制和禁网负控制，不把curl任意错误当保护。验证/实际启动共享固定profile；JS包装器在最小PATH不可用，使用已验证官方原生二进制。默认未配置则禁用；首批只macOS。额外固定关闭Web搜索、浏览器/电脑控制和子Agent功能，官方0.166接受并通过无模型canary，不把它们交给prompt约定控制。没有忽略规则、绕过沙箱或自动审批。

用户通过本聊天明确授权一次独立非敏感工作区的读取测试后，经真实页面预览/默认未确认/明确点击，唯一授权run d12b1b4d-080e-48a7-97d9-ed946ec4ec50 正常结束，Session 01a26ffe-af1f-7cc0-a030-dd8e589d4b48，exit0。自动关联测试项目/Agent，展示运行与资源，累计重复读取不增加；数据目录未保存提示词、目标正文或回复。实际35343 Token（输入35270、输出73、缓存29824），超过计划25000，计划非强制。只启动一次模型；早期表单选择框定位、构建类型错误均发生在确认/启动前，模型次数为0，修复后才完成该次授权。浏览器模拟回归另发现路由glob未覆盖preview/confirm子路径、受控textarea标签值影响编辑定位，已修正路由和显式可访问名称。无额外模型重跑。

安全审查修复：有界NOFOLLOW状态读取和逐叶投影、同Agent原子启动锁、SIGTERM后组长退出仍保留SIGKILL、共享权限参数及网络正负控制、来源归属与同源限制。已独立核心/HTTP审查；后续精确实现/测试/CI见同一功能PR。真实验证原生记录仅含元数据见 evidence/v0.6-delegation-20261213/real-delegation.json。模型正常退出不证明研发成果质量或验收；本轮没有自动执行真实AECC项目开发任务，需后续对应执行授权。单实例、纯只读、无MCP/项目执行配置/普通Git目录为首批边界；无CPU/Token硬限额，未知状态锁不自动清理。模型ID、费用、额度继续未知。

最终实现 `93d235e7c717673632d62fe865e4081182f488e8`：63项服务端、19项浏览器、构建及安全检查通过，三项 CHECK/E2E/REAL-AUDIT-DELEGATION-93D235E 原生保存；TASK-CONTROLLED-DELEGATION revision6 / VERIFYING，待限定验收。独立评审先发现隔离harness复用目录在身份核对前写入README，已改为复用时先只读验证且不写工作区；独立错误仓库夹具拒绝并保持哨兵文件不变，最终复评无剩余阻断。修复前d91581e测试保留为历史。自有3016服务重启后，唯一授权run及35343累计Token仍在、重复读取稳定、页面可见且未重启模型。最终能力关闭参数只做无模型权限探针，不冒充新的真实模型验证。PR/CI/合并状态以本功能PR #13实时信息为准；不另建状态PR。未接触未知云端工作区。
