# AECC — AI Engineering Control Center

AI 协同研发控制中心

## 产品愿景

AECC 是面向未来 AI 软件研发的统一管理与控制入口。它让研发负责人集中管理多个独立项目、任务、模型、Agent、开发环境、工程质量、资源消耗和重要决策，并直接查看可运行、可测试、可验收的产品成果。

AECC 不绑定单一模型、Agent 框架或执行平台。长期支持人类开发者与多个 AI 模型、Agent 和研发环境协同工作。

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

- [长期产品规划](docs/PRODUCT_ROADMAP.md)
- [V0.1 首版范围与验收标准](docs/MVP.md)

## 当前状态

V0.1、V0.2 及 V0.3 已在各自限定范围交付。V0.3 结构化 MAEF 任务查询通过 PR #8 合入 main（merge commit `5aaafa3bd805daaa8f0a6a78330093230fb2f65b`），恢复状态与验收边界见 [验收记录](docs/development/ACCEPTANCE.md)。MAEF 0.3.28 完整恢复仍报告 `NEEDS_REVALIDATION`：历史证据警告保留，且 MAEF 对 squash 合并后的测试内容关系保持 `UNKNOWN_NEEDS_REVIEW`；不将其伪装为 READY 或正式验收。

V0.4 正在实现 Agent 注册与运行监控最小版。当前可注册平台/能力、项目和明确的 MAEF task/session 引用；Codex Scheduled Tasks Connector 已在助手会话进行只读元数据实测，但该 Connector 未开放给 AECC 服务端，Codex App Server 守护进程也未运行。产品如实显示运行状态、活动时间、日志和 Token 用量不可用/未知，不展示模拟活动。调查结论见 [Agent 接口调查](docs/development/V0.4-AGENT-INTERFACES.md)。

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
