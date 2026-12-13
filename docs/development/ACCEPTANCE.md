# V0.1 限定验收报告

结论：**限定验收通过**，依据用户 2026-12-12 授权，范围为可信本地环境及公开 GitHub 仓库只读访问。PR #1 已按授权合并，集成提交 `9021e808163bddac54d97914420bae52f342f210`。本结论不涵盖未验证场景，PR 合并本身也不是验收依据。

| MVP 条件 | 实现与当前证据 |
|---|---|
| 项目注册 | 新增/编辑本地 JSON；大小写重复仓库拒绝；并发写入测试通过 |
| 独立工作空间 | /projects/:id；响应身份检查、请求代次与详情身份绑定；三项目乱序与路由切换 E2E 通过 |
| 任务列表及看板 | Issue 原生状态、显式标签研发状态/优先级、里程碑和搜索筛选；详情、纯文本描述与来源链接；筛选/看板/空状态 E2E 通过 |
| 研发活动 | PR、Actions workflow runs、Milestones 原生状态、时间与来源；真实四仓库读取成功 |
| 全局总览 | 开放 Issue、明确标签阻塞、非草稿开放 PR 汇总；失败项目单独显示未知，已知计数与未知项目数并列 |
| 进度可信性 | Issue 关闭数口径仅原生状态；正式验收始终未知，不从合并或 CI 推断 |
| 数据刷新 | 手动刷新、60 秒缓存、过期、权限/限流/网络/超时/分页截断与部分失败；独立资源成功时间与读取尝试时间 |
| 安全与隔离 | 固定 GitHub HTTPS GET；token 仅服务端环境；不复用 Git 凭据；同来源限制；配置和缓存按项目隔离；秘密与运行文件排除 Git |

首批历史验证命令：npm run check；PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm run test:e2e。7 项服务端测试与 4 项浏览器测试通过；生产静态路由 /projects/maef 和 /api/projects HTTP 烟雾成功。真实读取摘要见 real-smoke.json；匿名访问公开仓库，私有 token 实际授权场景尚未实测，权限失败语义由自动化模拟验证。

局限：远程执行结果以 PR Actions 实时记录为准。CI 显示 workflow runs，未逐一读取 PR check-runs。GitHub 分页安全上限每资源 50 页（5000 条），超限明确报不完整。无登录系统，部署须使用可信本地或有访问控制的环境；不提供外部 Agent 操作、写回或正式验收自动判定。默认标签映射为空，由用户按源仓库明确语义配置。Milestones 四仓库真实读取仍为空；非空功能已完成以下隔离 fixture 验证，不宣称真实非空数据验证。

## 验收边界

- **通过**：本地可信环境、公开 GitHub 仓库只读访问；项目隔离、任务/看板/筛选/详情、PR/CI/里程碑呈现、异常与来源时间、项目总览；非空里程碑仅以隔离 fixture 验证。实现和回归证据如上。
- **未验证且不计入通过**：私有仓库的真实 Token 授权读取；真实项目的非空里程碑；多用户远程部署及用户间权限隔离。
- **保留的限制**：没有登录系统；没有 GitHub 写操作；正式验收状态不由 GitHub Issue、PR 或 CI 推断。

PR #1 核对结果：合并前 Head `f19b5b95e08ff2698ef819b843e8cf8144bd2aed`，CI run `48992010991` 成功；独立评审对应同一完整 Head，未报告阻断项。合并后 main 集成提交为上列 SHA。V0.2 改动不属于本次 V0.1 验收。


## 本轮收尾验证

沿用 PR #1 和原技术栈，未扩展 V0.1 范围。默认监听改为 127.0.0.1，开发服务同样仅本机；新增精确 Host 白名单以阻止无 Origin 的 DNS rebinding。显式 Cloud 预览使用 0.0.0.0 与精确 Host/HTTPS Origin 配置，访问控制由已认证 Cloud 预览承担。实际启动默认配置于 3001，ss 确认为 127.0.0.1；临时测试实例随后关闭。3000 为显式 Cloud 配置，攻击 Host 返回 403，批准的预览 Host/Origin 返回 200。

模拟认证验证使用运行时随机 canary（没有真实私有凭据）：验证 HTTP 与适配器成功读取中的 Bearer 发送、成功负载意外回显脱敏、401/403 权限错误脱敏，项目拒绝不继承其他仓库缓存。构建 canary 检查覆盖 stdout/stderr、前端产物和 Git tracked/history；常见 GitHub 凭据格式扫描通过。以上为精确值及模式检查，不能证明未知格式秘密不存在。源码仅监听启动日志，无请求/Token 日志；不向前端提供凭据输入或构建变量。

12 项服务端测试与 6 项 fixture 浏览器测试通过（npm run check；PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm run test:e2e）。隔离数据覆盖四项目请求乱序、筛选/详情重置、真实切换配置后的新仓库数据、身份不匹配拒绝；非空里程碑 open/closed、任务关联、过滤、截止时间、计数和源链接，PR open/merged 及 CI success 均显示而不推断验收。

真实验证与模拟验证分开：通过真实运行的应用重新打开四个项目空间，验证任务列表、看板、搜索空结果与详情原始链接（有 Issue 的项目），并逐一核对 PR/CI/里程碑页签数量。空数据项目验证其空状态。pageerror=[]；真实四仓库里程碑仍为空。独立适配器真实匿名烟雾累计 27 GET，逐项目第二次缓存读取均新增 0 GET；MAEF 12、IMU 5、UIM 6、AECC 4。结果与实现文件摘要保存在 closeout-verification.json，不替换原 real-smoke.json 历史记录。

缓存最多 100 个配置快照，单资源最多 50 页，四资源每个冷读取最多 200 GET；并发合并、配置修改隔离和淘汰有测试。失败至少退避 30 秒并遵循更晚 Retry-After/配额重置，手动刷新不能绕过；界面标记退避时间，缓存过期提示会随时间更新。

真实私有仓库读取仍待用户安全配置权限后的验证，本轮未索取或使用真实 Token。正式验收仍待用户确认。最新提交的独立评审和 CI 以 PR #1 中精确 Head 评论与 Actions 为准；旧 feb3d3a 评审仅覆盖历史版本。


# V0.2 限定验收记录

结论：**限定范围通过**，范围为可信本地环境和实际验证的 MAEF 0.3.25 `progress recover --summary` 只读恢复能力。它确认适配层能保留原生恢复摘要、诊断退出码及未知状态；不因进度账本或 CI 状态推断执行授权或正式验收。

证据：PR #2 最终 Head `ec6481a7d356fd73aba7c6d14e948427c59e327c`，PR CI run `48997822315` 成功；独立评审绑定该最终 PR Head，结论通过。PR #2 合并提交 `f524212035ad25b8cc2fe65721ae82e5852bcd53`。后续 PR #3 文档提交 `da6568d1eaaa590bb0a433cff229fa33bf096bf2` 合并至 main `8eb57e432ace4f3b3e16857d34c6c45cc918c84c`，PR CI `48998247859`、main CI `48998348247` 均成功。自动化与真实工作区摘要见 [V0.2-VERIFICATION.json](V0.2-VERIFICATION.json)。合并/CI/独立评审是证据，不单独构成验收。

真实读取 MAEF、IMU Analyzer、UIM 三个本地工作区的 MAEF v1 账本产生原生 `NEEDS_REVALIDATION` 诊断及非零退出，AECC 隔离副本无账本返回 `RECOVERY_INFO_ONLY`。这些结果被保留为诊断，不作为任务失败、完成或验收。四个工作区的正式验收均保持未知。自动化 fixture 验证 v1/v2/v3 形状透传；实际工作区只验证 v1/无账本。

**仍未验证且不计入通过范围**：GitHub 私有仓库及真实 Token 认证；真实非空 GitHub 里程碑（本地 fixture 的非空功能验证不等于真实数据）；真实 MAEF v2/v3 工作区；多用户远程部署及其用户间权限隔离。AECC 已接入 MAEF 0.3.28 的 `progress tasks` 契约版本 1。实际 MAEF/IMU v1 与 AECC v3 工作区有真实任务记录；UIM 当前原生返回 EMPTY。MAEF/IMU/UIM 返回的验证问题按诊断保留；AECC v3 历史警告保留。0.3.28 投影不提供的描述/负责人/独立 requirement refs 保持缺失/未知，尚无权威研发里程碑对象。真实私有仓库、非空 GitHub milestone、Ubuntu 多用户部署和正式产品验收不属于验证范围。


# V0.3 MAEF 完整任务查询交付记录（2026-12-13）

## 实现与验证状态

MAEF 0.3.28 `progress tasks` 只读契约接入 AECC 独立任务视图；恢复面板仍单独使用 `progress recover`。实现支持版本/账本兼容性检查、分页、原生 task ID 查询、证据与输出限制、结构化诊断和原生非零退出语义，并保留缺失字段的未知状态。真实里程碑对象在契约中缺失，未构造。GitHub Issues 与 MAEF 任务继续独立展示。

在实现提交 `ae1c8ddd5d5a6cdfd2c7e1223da5c933ac6fe179` 上，`npm run check` 27 项通过、生产构建成功、Playwright 14 项通过。MAEF、IMU Analyzer、UIM、AECC 四个实际工作区分别返回 4、31、0、1 条任务；前三者的原生无效/历史问题以诊断显示，UIM 为空结果；AECC v3 任务标题、阶段、ID 查询及新证据展示均已验证。查询前后工作区内容摘要未变，真实浏览器 smoke 错误为 0。测试日志、原生输出、工作区快照和查询前后摘要见 `docs/development/evidence/maef-task-query-0.3.28/`。

AECC 当前任务 `TASK-PROJECT-TASK-VIEW` 由 MAEF 0.3.28 原生安全接口更新至 revision 10，阶段仍为 `VERIFYING`，实现提交与五项必需测试证据均绑定 SHA `ae1c8dd`。三条旧记录 `BUILD-V0-3`、`CHECK-V0-3`、`E2E-V0-3` 原始文件逐字节保留，原摘要和提交引用未改写；保留证明及 SHA-256 见 `OLD-TEST-RECORD-PRESERVATION.json` 与 `maef-v3-pre-cycle-20261213/`。

最新原生结果：`progress check` 为 `VALID_WITH_HISTORICAL_WARNINGS`，3 条历史警告仍存在；`progress recover --summary` 为 `NEEDS_REVALIDATION`；`progress tasks --task-id TASK-PROJECT-TASK-VIEW` 返回完整当前任务及五项当前必需测试。该状态不等同正式验收，原生正式验收语义保持未评估。MAEF/IMU/UIM 账本未被 AECC 查询改动；AECC 自身账本仅通过授权的 MAEF 原生 `task-record`/`test-record` 写入。

PR #8 最终 Head `b8fd40a` 经独立评审无可操作问题，两个 CI `verify` 检查通过；于 2026-12-13 合并至 main `5aaafa3bd805daaa8f0a6a78330093230fb2f65b`，合并后 main CI run `49069008079` 成功。合并后 MAEF check/recover/tasks 再次运行：五项新证据仍为 `REQUIRED_CURRENT`，recover 仍为 `NEEDS_REVALIDATION`，mainline integration 事实已由 Git/CI 实际核验。该报告仅记录交付及验证事实，不构成正式产品验收。

## 未验证及边界

真实私有仓库/凭据、真实非空 GitHub 里程碑、真实 Ubuntu/systemd 生命周期、公网访问、多用户生产部署和正式产品验收均未验证。Fixture 测试只验证模拟数据行为，不能替代真实数据或正式验收。


# V0.3 限定验收补充（2026-12-13）

## 验收范围与结论

按用户本轮明确授权，可信本地环境、公开 GitHub 只读访问及 MAEF 0.3.28 的真实 v1/v3 查询能力完成限定验收：**该范围内的 V0.3 产品功能通过**。PR #8 最终 Head `b8fd40a` 有独立技术评审（无可操作发现）和两项通过的 CI；功能 squash 合并为 `5aaafa3`，合并 CI `49069008079` 成功，后续恢复文档提交 `f185978` 的 CI `49069182030` 成功。

实测工作区 MAEF、IMU Analyzer、UIM、AECC 分别返回 4、31、0、1 条任务；覆盖 v1/v3 及空工作区。前三个工作区按 MAEF 原生异常诊断显示；AECC 真实 v3 任务详情和 task ID 查询成功。五项测试在合并快照当时均为 `REQUIRED_CURRENT`。三条历史记录内容及摘要保留证明见 `evidence/maef-task-query-0.3.28/OLD-TEST-RECORD-PRESERVATION.json`，各自摘要未被更新。

## MAEF 完整 recover 的剩余原因

MAEF 0.3.28 `progress recover --remote --pr 8 --evidence-path docs/development/evidence/maef-task-query-0.3.28` 返回 `NEEDS_REVALIDATION`。当时五项记录本地均为 `REQUIRED_CURRENT`、任务输入 `CURRENT`、没有本地任务 blocker；恢复不是因测试缺失。PR #8 已合并且 mainline ancestry 被验证，implementation SHA `ae1c8dd` 属于该 PR。MAEF 将任务维持在 `VERIFYING` 时的 PR 诊断标为 `PR_MERGED_TASK_NOT_DONE`。Squash merge tree 含测试后追加的记录与证据文件，和测试实际提交 tree 不同，因此五项 test-to-PR 集成关系为 `UNKNOWN_NEEDS_REVIEW`，没有被 MAEF 声明为内容完全集成。历史 BUILD/CHECK/E2E 三条摘要差异仍是三项历史警告。完整 recover 原文及筛选后的查询输出见 `evidence/v0.4-agent-monitoring-20261213/` 和 V0.3 证据目录。 当前 V0.4 分支的完整远程 recover 关联 PR #9，PR 处于 OPEN 时返回 `PR_OPEN`，新测试集成关系保持 `UNKNOWN_NEEDS_REVIEW`；见 `PROGRESS-RECOVER-REMOTE-PR9-AF076D3.json`。

MAEF 恢复状态、任务阶段及正式验收是不同字段。本限定产品验收不篡改 MAEF 对测试内容关系的保守诊断，也不把任务阶段改成 DONE；MAEF 正式验收仍 `UNKNOWN_NOT_INFERRED`。V0.4 代码开始时，旧 task verification inputs 命中 `server/**` 与 `src/main.tsx` 的真实更改，原五项证据按 MAEF 标记为 `REQUIRED_STALE`。随后按原生安全流程重新绑定当前实现 `af076d3`，旧五条记录及三条更老历史记录均未改写；新 `BUILD/CHECK/E2E/REAL-WORKSPACES-AF076D3` 四项记录现在均 `REQUIRED_CURRENT`。任务仍为 `VERIFYING`，这不自动转为 DONE 或正式验收。

真实私有仓库/凭据、v2 工作区、非空 GitHub 里程碑、Ubuntu/systemd 及多用户部署未验证。此限定结论不构成超出上述范围的产品验收。

# V0.4 Agent 运行监控 MVP 状态

Agent 平台字段调查、真实接口探测和数据隐私结论见 [V0.4 接口调查](V0.4-AGENT-INTERFACES.md)。本轮实现本地 Agent 注册、能力/模型/环境标签、显式项目/MAEF task/session 关联，以及全局和项目视图；不存储凭据、prompt、日志或会话正文。可访问的 Codex Scheduled Tasks Connector 只在当前助手会话，不可供 AECC 服务端调用；Codex CLI App Server schema 显示可能的 thread read/status/usage 接口，但当前无本地 daemon，且本轮未读取任何其他会话。Claude Code 当前环境无 CLI/已验证接口。

因此，注册/配置与项目隔离有可运行的最小产品能力；真实 Agent 运行列表、状态/活动时间、会话详情、日志和 Token 用量仍标记不可用/未知。连接该数据需要后续具备明确的用户授权、单一会话 allowlist 和安全凭据边界的服务端接口；当前不扩展到外部会话读取或任何任务控制。V0.4 功能 PR #9 当前 Head `c9533abb2b7cc6c426e2caf8ad6fb77da0217f1f` 保持 OPEN；两项 CI 均通过，独立评审针对该 Head 未发现可操作阻断问题。本轮不以 Connector 读权限替代应用服务端的接口能力。V0.4 实现提交 `af076d3` 的 29 项单测/适配器测试及安全扫描、构建、15 项 Playwright 均通过。四个真实工作区由 loopback AECC 应用读取 MAEF 0.3.28，分别显示 4、31、0、2 条任务；AECC 真实 ID 查询与详情、Agent 页不可用状态展示通过，页面错误为 0，四个 `.maef` 文件树查询前后摘要相同。完整应用 smoke 输出与 MAEF test records 保存在 `evidence/v0.4-agent-monitoring-20261213/`。

MAEF 当前 check 为 `VALID_WITH_HISTORICAL_WARNINGS`（3 条旧摘要警告）。最新完整 `progress recover --remote --pr 9` 对精确 Head `c9533abb2b7cc6c426e2caf8ad6fb77da0217f1f` 返回 `NEEDS_REVALIDATION`：两项任务各有四项 `REQUIRED_CURRENT` 证据、输入适用、无本地 blocker；PR #9 仍 OPEN，因此测试与主线集成关系仍未知。任务阶段分别为 `VERIFYING` 与 `IN_PROGRESS`，正式验收为 `UNKNOWN_NOT_INFERRED`。原生完整输出见 `evidence/v0.4-agent-monitoring-20261213/PROGRESS-RECOVER-FINAL-PR9.json`。

# V0.4 限定验收（2026-12-13，用户明确授权）

验收基线：PR #10 集成 `d4f2cded748248ba0b428cd6c666b096998fbc26`，main CI `49088475045` 成功；沿用已记录的真实 Mac + CLI 0.166.0 + 浏览器证据，不重复基础协议测试。

**限定范围通过**：可信本地环境、明确 Session 白名单与登记身份、项目/MAEF task 显式关联、只读监控、原生 idle/active、interrupted、返回 idle、原生来源时间和本地观测时间、已验证的字段/项目隔离、断线与过期语义。用户本轮授权是限定验收来源，不将本段写成完整 V0.4 验收；任务保持 IN_PROGRESS。

本次新验证取得一份真实 CLI JSON 正常完成与资源样本，详见 `evidence/codex-cli-resources-20261213/real-usage.json`。它是独立新增证据，**不追溯扩大上述限定验收范围**。App Server 通知中的真实 Token、提供者返回的模型 ID、其他版本、日常私人 Desktop 会话、云端运行、跨设备接入均未验证。CLI 资源样本没有原生事件时间或模型 ID，保留 null；不能由默认模型或手工配置补造。订阅额度不是 Token 计量或费用。

# V0.5 限定验收（用户明确授权，2026-12-13）

基线 PR #12 / cd94e755da213fea23a42a844250bbaaefc1b175，main CI 49123496049 成功。核对既有 CHECK/E2E/REAL-RESOURCES-A104A7A 的 PASS、实际实现 SHA 与 artifact SHA-256 一致，未重复模型验证。可信本机、CLI 0.166.0、已明确授权的两个真实 Session、安全元数据文件、单进程存储范围的资源统计、累计去重、历史保留、重启恢复与项目隔离限定验收通过。

TASK-MODEL-RESOURCE-CENTER 按原生契约更新为 DONE，含义仅为该既有实施任务在上述限定范围完成；不代表所有 V0.5 产品场景验收。模型 ID、费用/订阅额度、CPU/准确推理时间、跨设备、多进程写入仍未知。历史测试、R2 FAIL、V0.3/V0.4 及未知云端工作树均不改写。新 V0.6 改动命中旧测试输入后的当前适用性诊断，与该历史基线限定验收是不同事实。
