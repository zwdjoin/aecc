# AECC — AI Engineering Control Center

AI 协同研发控制中心

## 产品定位

**AECC（AI Engineering Control Center）是一个以产品愿景为中心的自主研发控制平台（An Autonomous Platform for Building Products）。** 用户定义方向、提出需求并掌握关键决策；AECC 理解项目、逐步细化目标、组织 AI 研发团队、协调 Codex / Claude 等执行 Provider，在本地或远端 Workspace 中持续完成设计、开发、测试、独立 Review、修复与交付，并把研发过程中的文档、证据和技术经验沉淀为可追溯的项目知识资产。

AECC 不只是项目管理看板、Agent 管理器或多 Agent 终端。它面向真实产品的完整研发生命周期：

**产品愿景 → 目标探索与细化 → 阶段规划 → 需求与架构设计 → Bot Team 协作 → 开发 / 测试 / Review / 修复 → 集成与交付 → 知识沉淀 → 下一轮目标规划。**

AI 研发从不完整的长期愿景开始，需求会随着探索和交付逐步清晰；多个阶段目标可以并行细化和推进，用户也可以随时增加需求。AECC 持续展示目标成熟度、真实进度、依赖、风险、阻塞、交付证据和需要用户介入的事项。每轮研发结束后，系统重新评估项目状态与下一步，而不是依赖用户不断手工拆分任务。

### 核心能力

- **Project Intelligence：** 综合理解产品愿景、目标、需求、架构、研发状态、技术约束和历史知识，支持目标细化、影响分析与下一步规划；它是跨模块认知能力，不是一个替代领域服务的超级 Agent。
- **目标驱动的持续研发：** 管理 Vision、Goal、Requirement、Stage 和 Task，支持多目标并行、依赖调度、进度证据和动态需求演进。
- **AI 研发组织：** 通过 Organization、Team、Bot、Role 和 Worker 组织可复用的 AI 工作单元；按任务动态组队，不要求所有 Bot 常驻运行。
- **多 Provider / 双 Runtime：** 首批目标 Provider 为 Codex 与 Claude Code；支持 Local / Remote Runtime，执行能力通过 Adapter 接入并保留原生差异。
- **完整工程闭环：** 管理隔离 Workspace / Git Worktree，连接规划、开发、构建、测试、独立 Review、修复、PR、CI、合并和验收。
- **项目知识资产：** 保存需求、架构、ADR、流程图、实现说明、测试报告、故障分析和验收资料；支持版本、审批、追溯、检索和 AI Context 组装。
- **分级自主与用户控制：** 低风险工作在授权范围内持续推进；重大需求、架构、权限扩大和不可逆操作交由用户决策或授权。

AECC 负责跨项目 / 跨 Task 的目标管理、编排、Runtime / Workspace 与 Provider 协调及用户决策；MAEF 负责单个 Task 的工程协作规范、进度和恢复证据；Git / GitHub、CI 与项目仓库继续作为代码和权威研发记录来源。AECC 不替代这些系统，也不把 AI 建议或派生索引冒充权威事实。

产品目标、领域模型、架构边界和建设路线见 [产品愿景与总体目标](docs/PRODUCT_VISION.md)、[总体架构设计](docs/architecture/AECC-OVERALL-ARCHITECTURE.md) 和 [总体架构图](docs/architecture/AECC-OVERALL-ARCHITECTURE.mmd)。

## 核心原则

- 每个项目拥有独立工作空间、任务列表、看板、需求、里程碑、权限与知识索引；全局视图只做跨项目汇总。
- Git 仓库及其权威研发记录是项目事实来源；AECC 不维护与原项目竞争的事实副本。
- MAEF 等工程框架负责工程协作契约、状态恢复及证据校验；AECC 负责可视化、跨项目协调与受控操作入口；执行 Agent 负责具体研发工作。
- 区分需求批准、实施授权、代码实现、代码合并、测试通过与正式验收。
- 优先复用成熟工具和平台原生接口；功能增量交付，不提前建设复杂治理、调度或分布式基础设施。
- 普通技术问题在授权内自主处理；重大需求、架构、权限及不可逆操作提交用户决策。
- 简单任务使用单 Agent；协作任务默认总计不超过四个 Agent。
- 数据缺失、过期、冲突和权限失败必须明确展示，不虚构任务状态、资源用量或验收结论。

## 研发规划

- [全产品研发计划（Frozen Baseline 1.0）](docs/PRODUCT-DEVELOPMENT-PLAN.md)
- [桌面端 MVP 详细实施计划（Frozen Baseline 1.0）](docs/MVP-DETAILED-PLAN.md)
- [产品需求基线（AECC-PRB-1.0）](docs/PRODUCT-REQUIREMENTS-BASELINE.md)
- [长期产品能力版图](docs/PRODUCT_ROADMAP.md)
- [历史 Web V0.1 范围与验收记录](docs/MVP.md)

## 当前状态

V0.1、V0.2 及 V0.3 已在各自限定范围交付。V0.3 结构化 MAEF 任务查询通过 PR #8 合入 main（merge commit `5aaafa3bd805daaa8f0a6a78330093230fb2f65b`），恢复状态与验收边界见 [验收记录](docs/development/ACCEPTANCE.md)。MAEF 0.3.28 完整恢复仍报告 `NEEDS_REVALIDATION`：历史证据警告保留，且 MAEF 对 squash 合并后的测试内容关系保持 `UNKNOWN_NEEDS_REVIEW`；不将其伪装为 READY 或正式验收。

V0.4 正在实现 Agent 注册与运行监控最小版。当前可注册平台/能力、项目和明确的 MAEF task/session 引用；Codex Scheduled Tasks Connector 已在助手会话进行只读元数据实测，但该 Connector 未开放给 AECC 服务端，Codex App Server 守护进程也未运行。产品如实显示运行状态、活动时间、日志和 Token 用量不可用/未知，不展示模拟活动。调查结论见 [Agent 接口调查](docs/development/V0.4-AGENT-INTERFACES.md)。

## CLI-first 本地 Core（已接通的首个切片）

Node.js 24+，在仓库执行 `npm ci` 后，无需启动 HTTP 服务或安装 MAEF：

```sh
node bin/aecc.js doctor --json
node bin/aecc.js project create "My Project" owner/repository --json
node bin/aecc.js project list --json
node bin/aecc.js task list --project <project-id> --json
node bin/aecc.js run list --project <project-id> --json
```

默认数据目录是 `~/.local/share/aecc`，可用 `AECC_DATA_DIR=/absolute/private/path` 选择独立目录。目录必须为当前 POSIX 用户所有、权限 0700，数据库文件为 0600；目录或祖先符号链接、其他用户可写/所有的祖先、数据库硬链接及危险 sidecar 会被拒绝。CLI 从实际 OS uid/home 取得主体；同一 OS 用户可直接修改自己的数据，因此此边界不防御该用户自己的恶意代码。拒绝 setuid/setgid 启动；不接受用户名、角色或 Principal 参数。

首次调用自动初始化 SQLite。没有真实项目时 `coreReady=true`、`initialized=false`，项目列表为空；第一次 `project create` 使用真实仓库身份，原子建立 Project、内部 Membership、Grant 和安装记录，之后自动复用。没有注册、登录或 Owner 向导，也不会生成虚构仓库。已有但无授权归属的旧项目或其他主体的安装记录不会被静默接管。重启不会恢复已撤销的 Grant。此次不增加数据库迁移。

已接通 project list/create/show、repository add，以及已有 Goal Tree、Task/Run/Evidence/Intervention 查询。CLI 不监听端口、不签发本地 bearer credential；HTTP 服务的认证默认拒绝行为保留。显式设置 `AECC_API_URL` 时选择原有 API 模式，其保护操作仍需可信凭证提供器，不会因为 loopback 而获得身份。

本切片尚不启动 Agent。后续同 uid 的 Codex 子进程必须被物理隔离于 AECC 数据目录及可信 CLI 调用入口之外，不能把本地操作者身份传给 Agent 作为委派授权。本切片不表示真实 Codex 执行、规划写入、Worktree 物理隔离或 Acceptance Golden Path 已验收；这些继续按[首发计划](docs/AECC-FIRST-USABLE-VERSION-PLAN.md)增量接通。

## 本地运行

需要 Node.js 24+（CI 使用 24）。启动脚本启用 Node 原生环境代理支持，遵循受控环境的 HTTPS_PROXY/NO_PROXY 配置。

```sh
npm ci
npm run build
npm start
```

访问 `http://localhost:3000`。生产模式由同一服务提供静态页面与 API，直接打开 `/projects/maef` 等路由也可运行。开发时先 `npm run dev` 启动 API，另一个终端运行 `npx vite` 并访问 5173 端口。

默认注册 MAEF、IMU Analyzer、UIM、AECC 四个公开仓库，运行时只读请求 GitHub API。首次新增或编辑配置时写入 `.data/projects.json`（不入 Git）；可通过 `AECC_DATA_DIR` 指定存放目录。注册及编辑仅修改本地配置，不写回 GitHub。请将服务用于可信的本地或有访问控制的环境；V0.1 不提供多用户登录。

私有仓库及更高 API 配额可在服务端设置 `GITHUB_TOKEN`，推荐仅授予目标仓库 Issues、Pull requests、Actions、Metadata 读取权限的 fine-grained token。不要把 token 写入代码、前端环境变量、URL 或提交。未设置 token 时匿名读取公开仓库；API 限流、拒绝及部分失败会展示在界面中。托管的 Git 连接不自动等同于应用 API 凭据。

```sh
npm run check
npm exec playwright install chromium
npm run test:e2e
```

测试使用显式 fixture，不代表真实项目验收。实现及验证进展见 [研发恢复入口](docs/development/STATUS.md)。

### 本地访问边界

默认服务仅监听 `127.0.0.1`，Vite 开发服务也仅监听本机。API 默认只接受 `localhost`、`127.0.0.1`、`[::1]` Host，并拒绝跨来源请求；这用于防止网页跨站访问及 DNS rebinding，不是多用户认证。服务端 Token 可读取的仓库对受信任的本地调用者可见；项目隔离指配置与数据不混淆，不代表不同本地用户之间的权限分区。

需要 Cloud 预览或已有认证反向代理时，显式设置 `HOST=0.0.0.0`，并用 `AECC_ALLOWED_HOSTS` 指定精确主机名（逗号分隔，无协议、端口或通配符）。代理须保留批准的 Host；不要将服务直接暴露公网。原始服务不信任任意 forwarded headers。外部访问控制由 Cloud 账号预览或已有代理承担。

`npm run check` 还会生成一次性模拟凭据执行构建，检查其未进入日志、前端产物或 Git，并扫描常见 GitHub 凭据格式。测试只使用运行时模拟凭据；真实 Token 通过服务进程的秘密环境绑定配置，不应粘贴到对话。该检查不能证明所有未知格式秘密均不存在。

TLS 终止代理如需保留浏览器的 `https` Origin，可用 `AECC_ALLOWED_ORIGINS` 显式列出完整来源（如 `https://preview.example`）；该配置不跳过 Host 白名单，也不启用通配符或任意 forwarded headers 信任。设置 `AECC_ALLOWED_HOSTS` 会替换默认列表，需要本地访问时请同时列入本机主机名。

每个冷快照读取四类资源，每页最多 100 条、每资源最多 50 页（最坏 200 个 GET）；并发同项目请求合并，成功缓存 60 秒，最多保留 100 个配置快照。失败后至少退避 30 秒，并尊重更晚的 GitHub Retry-After/配额重置时间；手动刷新也不能绕过退避。超限显示不完整，不自动无限重试。可用 `NODE_USE_ENV_PROXY=1 npx tsx scripts/live-smoke.ts` 复现四项目只读烟雾与请求计数（会消耗 GitHub 配额）。

### MAEF 恢复面板（V0.2）

通过服务端 `AECC_MAEF_BIN` 指定可信、固定版本的 MAEF CLI 绝对路径；`AECC_WORKSPACE_ROOTS` 配置允许的本地项目根目录（逗号分隔）。每个 AECC 项目的绑定写在 `.data/workspaces.json`，格式为 `{ "maef": { "repository": "zwdjoin/maef", "root": "/trusted/projects/maef" } }`。仓库身份必须与 AECC 当前项目配置匹配；仓库配置变更后旧绑定会被拒绝，需由管理员重新绑定。绑定文件由管理员在可信机器配置，不通过浏览器提交任意路径。面板只运行 `maef --version` 与固定参数 `maef progress recover --project ROOT --summary`，子进程从 CLI 所在可信目录运行并使用最小环境变量，不继承 GitHub 凭据或模块注入设置；不启用远程查询或任何写入命令。没有 MAEF 安装、允许根或匹配的项目绑定时明确显示未配置或身份不匹配。

MAEF 恢复面板固定调用 `maef progress recover --project ROOT --summary`；任务页独立调用 `maef progress tasks --project ROOT --format json`，携带有界的 `--limit`、`--offset`、`--evidence-limit`、`--max-bytes` 参数，可选精确 `--task-id`。适配器当前只接受已核实的 MAEF 0.3.28 和查询契约 1，校验工作目录绑定及可选原生仓库身份，采用固定 CLI 路径、无 shell、最小子进程环境、20 秒超时和 4 MiB 输出上限。MAEF 有效的诊断 JSON 即使退出码非零也会保留并展示，不当作空任务；分页、历史证据警告、字段缺失状态、证据截断及异常状态均显示。标题搜索作用于当前返回页；任务 ID 支持调用 MAEF 原生 `--task-id` 精确查找，列表可前后翻页。AECC 不读取 MAEF 原始账本、不写入消费项目账本；用户授权下 AECC 自身账本另按 MAEF 原生 task-record/test-record 流程维护。正式验收状态仍不得由任务阶段、测试、PR 或 CI 推断。安装 MAEF 前端无需安装 Python 包；CLI 由管理员在受控系统环境预先安装。


### 升级与运行维护

从 Git 工作树升级时，先备份 `.data/`（项目配置、工作区绑定及运行数据）和本地秘密配置，再获取目标提交，执行 `npm ci && npm run build`，最后重启同一 `npm start` 进程。MAEF CLI 版本固定为经核实的 0.3.28；更新 MAEF 前先在隔离工作区验证 `--version`、只读恢复与任务查询输出。AECC 当前无数据库迁移；仍需保留 `.data/` 备份以恢复项目注册和绑定。升级失败可回退到上一个应用提交并恢复对应 Node 依赖与配置备份。不要把 `.data/`、Token 或绑定文件提交。

### Ubuntu 长期运行方案（未部署）

最小方案为 Ubuntu LTS 专用非特权系统用户、loopback 监听的单实例 Node 服务、systemd 管理及日志轮转；TLS 反向代理通过 VPN 或已有身份认证网关提供访问，防火墙只允许代理/VPN入口。`GITHUB_TOKEN` 通过 root/服务用户权限保护的 EnvironmentFile 或秘密管理器注入，权限限于目标仓库只读；工作区绑定与 `.data/` 限制为服务账户可读写（建议目录 0700、秘密文件 0600），备份加密并限制保留期。MAEF 工作区仅显式允许根目录，CLI 路径固定且版本受控。运行时健康检查、磁盘空间、日志轮转、备份恢复和安全更新需由运维配置。当前应用没有登录与用户角色模型，所以仅有网络代理还不能证明多用户项目授权隔离；需先确定可信单用户/VPN场景或设计正式认证/授权方案。此方案未部署，不开放公网，也不将临时 Cloud 预览作为服务地址。

### Codex 只读运行监控（0.166.0 基线）

由本机运维启动并管理 App Server，AECC 不启动 Agent 或控制任务。仅允许 loopback WebSocket 地址；请将连接配置指向隔离且可信的服务，不使用公网服务或带凭据的 URL。

```sh
AECC_CODEX_URL=ws://127.0.0.1:4500 \
AECC_CODEX_SESSION_IDS=<explicit-session-id> npm run dev
```

在 Agent 注册页选择 Codex，登记相同 Session ID 并绑定项目；只查询服务端白名单与登记记录的交集。仅初始化、`thread/read includeTurns=false`、`thread/turns/list limit=1 itemsView=notLoaded`，不枚举会话、不保存正文/preview/原始协议/凭据。App Server 的 metadata 响应自带 preview/path，适配器立即丢弃这些字段，不交付给页面或写盘。页面 5 秒刷新；原生会话状态和 Turn 结果独立显示。观测超过 15 秒变为 stale；断线保留最近快照并显示不可用。未知 Token 不显示零。

0.166.0 为实测基线；其他版本（包括 0.172.0-alpha.2）记录实际握手版本并阻止继续查询，等待单独兼容验证。App Server 没有独立协议 semver，页面展示 CLI 握手版本与本适配器兼容性。最近事件来源时间来自通知 emittedAtMs 或最新 Turn 的原生 startedAt/completedAt，不从本地时间推算。

显式本机端到端测试（需要本机 CLI 和 Chrome；与产品控制接口无关）：`npx tsx scripts/codex-local-smoke.ts`。它只创建一个临时测试会话，以独立测试客户端产生 active/interrupted，随后关闭测试服务并删除临时数据。无需登录或购买额度验证该状态路径；模型正常完成与 Token 计量仍待验证。

### 日常 CLI 研发运行与资源快照

V0.4 已完成可信本地、CLI 0.166.0、指定 Session 的**限定验收**；完整 V0.4、其他版本和跨设备未验收。官方 CLI 支持 `codex --remote <endpoint>`、`app-server proxy`；本机当前日常 daemon 实际为 0.177.4，不能把 CLI 0.166.0 的兼容结论套用到它。没有扫描或接入任何未授权的现有私人会话。

对新发起的真实 CLI 研发任务，可由操作者在终端自行执行（CLI 和过滤器均不由 AECC HTTP 调用）：

```sh
set -o pipefail
codex exec --json -C /path/to/project '你的研发任务' \
  | npx tsx scripts/collect-codex-events.ts .data/my-run.json 0.166.0
```

仅在 `codex --version` 确认 0.166.0 时使用该契约。原始 stdout 不经过文件，不使用 tee；过滤器只写 Session、事件、时间及用量字段，丢弃 item 正文和错误文本。stdin 断开而没有原生完成/失败事件时，仅标流已关闭。管道右侧首次安全快照保存后立即输出 Session ID 和安全快照路径，结束时再次输出摘要，注册 Agent 后填入 Session ID，选择项目及明确 MAEF task ID；再由服务端配置同一 ID 与文件：

```sh
AECC_CODEX_SESSION_IDS=<session-id> \
AECC_CODEX_CLI_FILES='{"<session-id>":"/absolute/path/to/.data/my-run.json"}' npm run dev
```

不扫描任何会话或文件目录。不传入原始 rollout、认证文件或敏感日志作为快照。CLI 事件没有 App Server 原生 idle/active、原生时间或 provider model ID，这些字段保持未知；它的“运行/停止”是 CLI 流状态。缓存字段缺失为未知，存在的真实 0 正常显示。Session 累计用量快照覆盖读取，不随页面刷新累加。已结束快照作为历史结果展示，不能证明 Session 当前仍存活。本地观测耗时不代表 CPU 时间。没有费用估计。

同一 Session 同时配置两种来源时，显式 CLI 文件优先展示，不跨来源合计。用量口径依据 [0.166.0 精确源码](https://github.com/openai/codex/blob/rust-v0.166.0/codex-rs/exec/src/event_processor_with_jsonl_output.rs#L108)。

### V0.5 模型与资源中心

访问 `/resources` 查看全局资源，项目空间的“资源统计”提供独立视图。可按 Agent、Session、来源、真实/模拟类型和快照观测时间筛选，展开查看项目/MAEF 任务、原生用量组件、接口版本及观测耗时。时间范围选择的是累计快照，不代表该期间新增消耗。模型 ID、费用和额度没有真实依据时保持未知。

服务复用 `AECC_DATA_DIR`，将资源历史独立保存在 `resources.json`（0600），不会写进 MAEF 工程账本。正式启动的 AECC 服务每 5 秒只采集登记且位于 `AECC_CODEX_SESSION_IDS` 白名单中的来源；页面读取也触发采集。关闭页面后仍采集；重启后可恢复已保存历史。应用未运行时，只能在重启后补读每个配置 CLI 文件的最新安全快照，不宣称完整捕获离线期间所有事件。

用量按 Codex Session 去重：同一 Session 首个已接受的真实来源固定为计数来源，其他来源只留证据和冲突提示，不加总。模拟与真实分开，模拟不进入真实合计。相同累计值的刷新不新增用量，最新观测状态单独持久化；乱序/同时间冲突/计数回退保留诊断，回退后冻结该来源的已知高水位，不猜测新的计数周期。缺失值保留未知，已知用量合计只覆盖确实取得的字段；缓存和推理子项不再次计入总数。增量事件和单次任务消耗目前不做未经验证的转换。

首次资源观测冻结 Agent、单一项目与 MAEF task 归属；重新关联不会把过去累计消耗转移。多项目归属有歧义时列为未分配，不复制到多个项目求和。若要划分后续消耗，需新的明确 Session 或后续经验证的增量分配机制。共享 Agent/Session 的详情可按历史 ID 查找，全局合计仍只计一次。

资源文件为单 AECC 进程写入，原子替换、进程内串行。首批上限 10,000 条语义历史／16 MiB；达到上限不删除旧证据，采集受限但已有历史仍可读并显示部分覆盖。查询最多展示最近 500 条筛选历史，并显式提示截断；合计使用完整已保存范围。此规模不需要 SQLite，暂不支持多进程共写。

本轮两个真实 AECC 研发 Session 的安全快照及测试向量见 `docs/development/evidence/v0.5-resources-20261213/`、`tests/fixtures/resource-*.json`。可运行既有采集命令后，使用 `npx tsx scripts/resource-center-smoke.ts SAFE_A SAFE_B DATA_DIR [SCREENSHOT]` 验证只读页面、重复读取和重启恢复（需要本机 Chrome，不调用模型）。

### V0.6 受控委派（独立于只读监控）

`/delegations` 或项目“受控委派”提供选择项目、已注册 Codex Agent、原生 MAEF task 或明确新目标、编辑目标/提示词、计划预算、预览及显式确认。默认没有执行器/工作区配置，不能启动；浏览器不能提交命令、参数、路径或环境变量。执行只在确认原始预览后进行一次，服务重启后不自动重跑未知任务。执行目标/提示词仅在内存保留最多10分钟，不持久保存正文；记录保存摘要、授权时间、绑定身份、状态与安全 Session 元数据。计划预算不是强制上限。

可信操作者配置 `AECC_DELEGATION_EXECUTOR` 为已核实的0.166.0原生二进制绝对路径，`AECC_DELEGATION_WORKSPACES` 为 projectId → `{root,repository}` 的JSON映射；root必须canonical路径与独立普通Git仓库，origin须匹配注册仓库。首批拒绝Git工作树链接、Git include和项目/上级执行配置，不能把有敏感内容的目录作为测试工作区。可用已有本机 `AECC_DELEGATION_PROXY=http://127.0.0.1:10808` 代理；不继承API Key/GitHub凭据环境变量，不复制认证，官方CLI仍使用其支持的登录。`AECC_DELEGATION_CODEX_HOME` 仅供操作者指定已合法登录的官方home，不能通过浏览器设置。

首批仅macOS：固定官方权限profile默认拒绝全盘读取，允许minimal运行路径与工作区只读，显式拒绝其他临时目录、工具禁网。每次启动前，以无敏感canary核实内读允许、外读/符号链接/写入拒绝，并用自建本机HTTP服务做网络正负控制。不使用 --sandbox 覆盖profile，不用 ignore-rules、dangerously 或自动审批；检查失败即不启动。默认120秒后终止自身CLI进程组，2秒后强制回收；不宣称硬Token限制、远程推理取消或CPU配额。没有通用Shell、暂停/终止/恢复HTTP接口。

执行产生的Session通过明确授权记录自动关联项目/Agent；原生MAEF目标才记task ID，新目标不伪造MAEF任务。复用运行/资源页面和累计去重，不保存raw JSONL、stderr、prompt或回复。CLI正常退出、turn.completed、研发成果、测试、PR合并、正式验收分别判断；不自动修改MAEF任务阶段。只支持单实例可信本机服务，非多用户/公网执行平台；重启后的Agent锁及未知任务须由可信操作者核对，不能自动删除锁或重试。

本轮真实隔离测试已在用户单独确认后启动一次，经页面确认、固定CLI、Session关联与资源展示完成；实际35343 Token超过25000计划预算，说明计划值非强制。后续真实项目任务必须取得对应执行授权，不由本轮开发授权自动代办。验证脚本 `delegation-browser-smoke.ts` 通过stdin取得明确授权与任务输入，会真实启动任务，禁止在CI自动运行；普通回归使用模拟执行器。


### CLI 规划写入

规划数据通过 `--input FILE` 输入 JSON 对象（普通文件、最大 128 KiB，拒绝最终符号链接/FIFO）；项目由 `--project` 指定，输入不能声明 Principal、角色或项目覆盖。

```sh
printf '%s\n' '{"content":{"schema_version":1,"statement":"Deliver a tested change"}}' > vision.json
node bin/aecc.js vision create --project <project-id> --input vision.json --json
node bin/aecc.js vision list --project <project-id> --json
node bin/aecc.js task show <task-id> --project <project-id> --json
node bin/aecc.js plan create --project <project-id> --input plan.json --json
```

Vision、Goal、Requirement、Task、plan 均支持 create/list/show。Goal 输入采用现有 `CreateGoalInput`（kind、version 及可选 visionId/parentGoalId）；Requirement 输入为 sourceSystem/externalId/metadata，属于引用登记而非外部来源验证；Task 为 title/description/workType/priority/scope/definitionOfDone/acceptanceCriteria 及可选 goalLinks/requirementLinks，各 JSON 内容对象带 schema_version:1。

`task status <id> --project ID --input FILE` 接受 expectedVersion/status/reason；`task revise` 接受 expectedVersion 加完整 Task 版本字段。均复用已有状态机、乐观版本检查和审计，不将 Task 完成等同 Goal 验收。plan 输入含 taskId/taskVersionId、permissions/budget/context（版本化 JSON 对象）、idempotencyKey，及可选 sourceBaseSha/providerRef/profileRef/runtimeRef/workspaceRef；创建结果固定 Task 版本快照。Plan 中的权限是拟定执行参数，不是执行授权，不会启动 Provider 或产生成功 Run。

Task 处于 reviewing 时，可通过 `task complete ID --project ID --input FILE --confirm` 完成任务。输入包含 expectedVersion、decisionId、reason 和 criterionEvidence 数组，每项包含 criterionId、evidenceId、versionNo。服务检查当前接受决定、Goal 关联和每项 Task 标准对应的有效证据版本。

使用 `activity list --project ID --json` 查询已记录的项目活动。可通过 `--input FILE` 提供 taskId、requirementId、runId、offset、limit 等筛选条件。活动按记录时间倒序分页，包含对象标识、操作者和事件内容。历史导入和未记录的活动不会补造为执行事件。


### Codex 版本预检

`node bin/aecc.js provider codex probe --json` 只调用本地 `codex --version`，不登录、不刷新凭证、不启动任务，也不要求 Core/MAEF 可用。结果分别报告安装、版本、失败原因和当前兼容性快照；`executionAttempted=false`、`authenticationUsed=false`。检测到版本不表示能力已执行验证。0.172.0-alpha.2 尚无真实执行验收，现有物理 sandbox 探针环境阻塞亦未消除。


### 人工证据与明确验收记录

`evidence create --project ID --input FILE` 登记 claim、sources、subjects 等信息，初始状态为 unverified。`evidence show|versions ID --project ID` 查询版本、创建者和认证记录。通用 `evidence verify` 可记录 rejected、disputed 或 expired，不能自行声明 verified。Provider 证据须由本地专用验证器核验原始流及 Run/Attempt。

人工确认使用 `evidence attest ID --project ID --input FILE --confirm`。输入 expectedVersion、contentHash、goalId、goalVersion、basis。CLI 要求交互确认，服务只接受有 evidence:verify 授权且不同于证据创建者的 human_user，并要求版本化的已知来源和精确 Goal Version。确认记录保留身份、时间、范围和依据。人工确认不证明系统已自动读取外部资源。未知 other 来源和 Provider 来源不能通过人工确认获得可信状态。历史 verified 记录没有认证凭据时须重新验证。

`acceptance snapshot GOAL VERSION --project ID` 固定现有 GoalVersion 的 criteria。`acceptance evaluate GOAL VERSION --project ID --input FILE` 输入 criteriaSnapshotId/idempotencyKey/method/summary/evaluatedAt/results，各结果带 criterionId/outcome/rationale/evidence，证据引用必须含 evidenceId/versionNo。缺失、过期、未认证、关联错误或冲突的证据产生 inconclusive。未满足的条件产生 not_satisfied，所有适用条件均有可信证据支持，且不适用项获得有效批准时产生 satisfied。评估保存当时的证据版本和认证依据。

`not_applicable` 是条件结果。评估时须同时拥有 `acceptance:evaluate` 和 `acceptance:decide`，提供理由并由 CLI 使用 `--confirm`。批准绑定本次 Evaluation、Criterion 和 Goal Version。理由缺失或未获批准时为 inconclusive。所有现有条件均须评估，当前模型没有独立的可选条件标记。
使用 `acceptance revoke-applicability GOAL VERSION --project ID --input FILE --confirm` 撤销批准。输入 evaluationId、criterionId 和 reason，要求 `acceptance:decide`。撤销后原评估快照保持不变，新的接受决定须重新评估。

`acceptance decide GOAL VERSION --project ID --input FILE --confirm` 输入 evaluationId/idempotencyKey/expectedDecisionVersion/outcome/reason/decidedAt，显式选择 accepted 或 rejected；`show/history/evaluations` 查询。评估不会创建决定，决定不会自动设置 Goal achieved、Task completed 或 Provider 成功。首次 expectedDecisionVersion 为 0，后续按实际版本 CAS；同一幂等键与相同内容重试复用结果。CLI 不为这些命令虚构执行或测试证据。


### Run 记录（尚不派发执行）

`run create --project ID --input FILE` 输入 planId/idempotencyKey，从固定版本 ExecutionPlan 建立 created 记录，重试复用同一结果；不启动 Provider，不创建 Attempt。`run cancel ID --project ID --input FILE --confirm` 输入 expectedVersion/reason/idempotencyKey，仅允许派发前取消，保留 CAS、历史和审计；未知、已派发或终态记录不可据此覆盖。

`run list|show`、`run transitions ID --project ID`、`run attempts ID --project ID`，以及 `attempt show|events RUN_ID ATTEMPT_ID --project ID` 为只读查询，默认返回现有有界分页结构。当前不开放 prepare/start/observe/resume 或成功状态写入；记录创建、人工取消不构成执行授权、物理隔离或真实 Provider 验证。


### Task 依赖与就绪门禁

`task dependencies TASK --project ID` 查询当前依赖及 prerequisiteStatus/satisfied。`task dependency-add TASK --project ID --input FILE` 输入 prerequisiteTaskId、condition（approved 或 ready）、expectedVersion、idempotencyKey。`task dependency-remove TASK DEPENDENCY --project ID --input FILE --confirm` 输入 expectedVersion/idempotencyKey。复用现有项目权限、DAG、防环、乐观版本及命令幂等，不新增状态模型。

未满足的前置依赖会阻止 Task 进入 approved/ready 等执行准备状态；前置状态变化后重新查询。Task 依赖满足不代表执行授权、Provider 成功或 Goal 验收。删除必须明确确认，失败或撤销权限不会删除关联。


### Workspace 只读检查

配置可信 `AECC_WORKSPACE_ROOTS=/absolute/root[,/other/root]` 后，可运行 `workspace inspect --project ID --input FILE`，输入仅 path 和可选 expectedCommonDirectory（绝对路径）。两者都必须位于已配置允许根内，GitHub origin 必须与项目仓库匹配。先检查 workspace:read，再访问文件系统，并在异步 Git 检查后重新核对授权和项目仓库。结果保留 dirty/untracked/ignored 标志，不持久化绑定、不创建 Worktree/Lease，不宣称物理 fencing 或回收安全。Git 检查禁用 optional locks，避免刷新用户 index。

`workspace list --project ID` 查询现有领域记录（默认前 50 条，返回 nextOffset；本切片尚无 CLI 翻页选项），`workspace show ID --project ID` 与 `workspace leases ID --project ID` 查询记录及租约。租约为存储事实，过期时间不证明进程退出；未知或脏成果继续保留。本地根配置是受信操作者配置，不是输入文件自行声明的权限。当前不开放绑定、创建、Lease 或清理写操作。
