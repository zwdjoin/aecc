# AECC 研发恢复入口

## 当前状态（2026-12-12）

- **基线**：远端 `main` 与本地 `main` 已核对为 `8eb57e432ace4f3b3e16857d34c6c45cc918c84c`。PR #2 (`ec6481a7d356fd73aba7c6d14e948427c59e327c`) 与 PR #3 (`da6568d1eaaa590bb0a433cff229fa33bf096bf2`) 均已合并；对应 CI 成功，main 集成 CI run `48998348247` 成功。历史独立评审绑定 PR #2 最终 Head；见 [V0.2 验证记录](V0.2-VERIFICATION.json)。
- **限定验收**：V0.2 恢复面板在本地可信环境、MAEF 0.3.25 已验证的 `progress recover --summary` 只读能力范围内限定通过；不构成超出该范围的正式验收。真实私有仓库、真实非空 GitHub 里程碑、真实 v2/v3 MAEF 工作区及多用户远程部署仍未验证。
- **当前开发**：`feature/project-task-views` 基于上述 main，正在开发按项目隔离的 GitHub Issues 与 MAEF 任务列表/看板/详情。MAEF 摘要现有字段可显示；标题、描述、依赖、需求关联及 MAEF 研发里程碑对象等待 Issue #112 所跟踪的 MAEF 只读契约。不会猜测 GitHub 与 MAEF 任务关联。MAEF Issue #112 仍 OPEN（最新核对 2026-12-12），当前 main 版本 0.3.25、SHA `5d1192fa91f4fbe69661601bd3f2165f85122c7c`。
- **AECC 自身 MAEF 记录**：依据本轮明确实施授权，使用 MAEF 0.3.25 原生 v3 `progress` 建立 `.maef/` 协调账本，只记录当前任务和授权引用；`progress check` 结构有效，任务为 `IN_PROGRESS`。既有需求、验收及历史研发文档仍是原记录，不迁移、不重建。账本不是授权认证或正式验收。
- **验证基线**：最新实现改动通过 `npm run build`、`npm run check`（22 项服务端测试及凭据检查）和 Playwright（9 项，含 MAEF 任务隔离/显式证据关联）。另在实际 MAEF 工作区通过运行应用打开 MAEF 任务列表/详情，读取到原生 `NEEDS_REVALIDATION` 与 task IDs，浏览器无 page error；这验证了摘要视图路径，不证明缺失的任务标题/描述契约已经接入。最终提交仍须重跑 CI 并绑定对应 PR Head。
- **访问与部署**：本地默认监听 `127.0.0.1`。Ubuntu 只形成最小方案，尚未部署：Ubuntu + 非特权专用账户 + loopback AECC 服务 + systemd + TLS 反向代理（VPN/身份认证）+ 文件权限保护的 `.data` 与秘密注入。禁止直接公网绑定、裸露 GitHub Token、把临时 Cloud 预览作为长期环境；用户隔离需认证代理或正式登录能力，单纯反向代理网络边界不足以证明多用户授权。

恢复时先核对 branch/HEAD/工作树、GitHub PR/CI 与 MAEF 版本；检查本节与 `progress recover --summary`。不得把 CI、合并、MAEF `ready_to_resume` 或账本状态推断成正式验收。

**当前授权**：用户在 2026-12-12 明确授权完成 V0.2 限定验收及持续研发独立项目任务管理、AECC 自身 MAEF 最小账本接入和本地/Ubuntu 部署准备。普通功能可继续开发、测试、修复、提交独立分支及 PR。公网开放、多用户远程正式部署、真实凭据读取、重大架构/权限变更与正式验收超出本次授权边界。合并授权须以质量门禁、当前 PR Head 证据及会话内用户授权为准。

## 历史恢复记录

以下内容为历史快照；其授权和“当前状态/下一步”只适用于当时，不覆盖本节。历史失败及后续修复保留供审计。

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
