# AECC 研发恢复入口

## 当前状态（2026-12-13）

- **研发基线**：本轮从 main `152fab67f74fb7ac42af8761f61f51cc6e5474a3` 创建 `feature/maef-task-query-0-3-28`；PR #4/#5/#6/#7 已合并，main 基线 CI run `49057719713` 成功。V0.3 完整任务查询实现已完成本地研发和验证；PR、独立评审、CI 与合并仍待执行。
- **MAEF 版本及接口**：已从 GitHub 核实 MAEF main `993d2adfc8bbc650abe25eb4f0358242bd8ffc6c`、版本 0.3.28；在 `/tmp/maef-0.3.28-venv` 从该精确源码提交 editable 安装，`maef --version` 为 0.3.28。`progress tasks` 查询契约版本 1 支持 v1/v2/v3、分页、原生 task ID 查询、证据限制、输出预算及非零退出诊断 JSON。MAEF Issue #112/#113 需求已分别通过 PR #115/#116 与 #114 合并；AECC 不解析原始账本。
- **产品功能**：MAEF 任务页以 `progress tasks` 查询结构化列表、当前页标题搜索、原生 task ID 精确查询、分页、阶段筛选、看板与详情；显示字段缺失状态、任务依赖、变更/需求关联（原生未提供的需求引用保持未知）、实现提交、PR、验证输入、验证/恢复评估、测试证据适用性、来源版本、诊断及历史警告。恢复面板独立使用 `progress recover --summary`。MAEF 当前接口未提供权威研发里程碑对象，页面保留未知，不构造里程碑。
- **本地质量门禁**：`npm run check` 通过（27 项自动化服务端/适配器测试及安全扫描）；`npm run build` 成功；`PLAYWRIGHT_BROWSERS_PATH=/tmp/aecc-playwright npm run test:e2e` 通过（14 项）。Playwright Chromium 安装在 `/tmp`，没有改动仓库依赖。以上属于本地证据，PR CI 仍待执行。
- **真实四项目工作区消费**：MAEF 0.3.28 原生 CLI 查询和运行中的 AECC 页面均验证 MAEF、IMU Analyzer、UIM、AECC：分别返回 4、31、0、1 项任务；v1/v3 与空结果兼容。MAEF/IMU/UIM 都带有原生 `INVALID`/验证问题，退出码 1；结构化任务仍按原生状态显示为诊断。AECC v3 返回 `TASK-PROJECT-TASK-VIEW`，标题、`VERIFYING`、来源修订及三条历史证据警告在详情/页面可见；用任务 ID 精确查询成功。浏览器脚本错误 0。四个工作区 `.maef` 查询前后摘要分别为 MAEF `1d166b83d974a37297fac3b049f47b14bde8e9d96ae5cee6787fb065b8eb7824`、IMU `12cf19abd2a168713c1a367b05a486b1393bc1a0745adce7749783673d718013`、UIM `6d068675b26efdd4580b34232a2d1db8a72ba3380e020c1af23add34948da186`、AECC `d12c1a3ab09b9ae584e682c8a15b67fe67117f480efc283e3d53077993cfc318`；CLI 与浏览器展示期间均未变化。
- **AECC 自身原生 v3 任务**：`TASK-PROJECT-TASK-VIEW` 仍为 `VERIFYING`。MAEF 原生 `task-record` 已安全创建新验证周期（任务 revision 6），将旧必需测试暂置空、绑定输入并设置本轮 run id；中间状态不是验证通过。三条旧 BUILD/CHECK/E2E 不可变记录原始内容逐字节归档于 `docs/development/evidence/maef-v3-pre-cycle-20261213/`，原 SHA 分别为 `574323aa1beafd7105508007a028a26d4368d373a29070229da5971e067c708e`、`5cce942eefc11c36798e64da42e873ff09bba9bf3d64e170e0ac85eb8a2f7783`、`2710fe07e50a074fe329f70898962ea119be0fd26db24405724a42a2b7baaf68`。执行最终代码提交后，继续通过 MAEF 原生 `task-record` 更新实现 SHA，再追加唯一新测试记录并关联 required tests；不改写旧记录及历史警告。
- **部署及验收边界**：运行容器是 Debian 13，无 systemd manager；未验证真实 Ubuntu 安装/启停/升级/回滚/访问控制。真实私有仓库/私有 Token、真实非空 GitHub 里程碑、多用户远程部署、公网访问及正式产品验收均未进行。真实工作区 CLI/浏览器验证与 fixture E2E 分开报告。

恢复步骤：先实时核对 main/分支/工作树、PR Head/CI/独立评审及 MAEF 版本；再运行本地门禁和 MAEF 0.3.28 `progress check`、`progress recover --summary`、`progress tasks`。不得改写旧测试记录、通过空 `required_tests` 宣称通过、根据 DONE/CI/合并推断正式验收，或修改 MAEF 与其他消费项目账本。

**当前授权**：用户授权升级 AECC 使用 MAEF 到 0.3.28，按 MAEF Issue #113 安全更新 AECC 自身任务记录并追加真实测试证据；授权本功能研发、验证、普通 PR、独立评审及门禁通过后的合并。不授权修改其他项目账本、绕过历史证据保护、真实私有仓库访问、公网开放、多用户生产部署或正式产品验收。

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
