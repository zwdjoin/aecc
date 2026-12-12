# V0.1 实施与恢复

授权来源：2026-12-12 用户在本会话明确要求持续实施 docs/MVP.md 第一版范围；允许普通设计、代码、测试、修复、独立分支及 PR。未授权主线合并、外部业务写入或正式验收。产品愿景和长期规划沿用现有文件。

基线 main：644703637122ee534e076a6fe4f2bacde4fb34fd；开发分支 feature/v0.1。初始仓库只有三份产品文档，无待恢复实现或其他远程开发分支。

## 路线和需求追踪

以 docs/MVP.md 八项验收条件为唯一功能基线：项目注册 → 独立空间 → 任务与研发活动 → 跨项目总览与可信刷新 → 安全隔离及真实数据验证。实现和验证证据随本文件更新，正式验收仍由用户决定。

技术决定：React/TypeScript + Express 同进程轻量代理；本地 JSON 项目配置，无数据库。GitHub 只读 GET；服务端可选 GITHUB_TOKEN，不读取/转发宿主 Git 凭据。公开仓库可匿名访问，私有仓库需要用户为运行实例提供只读 token。MAEF 不作为前端或任务引擎依赖。

## MAEF

已读取本会话 MAEF Skill；克隆 zwdjoin/maef main 核实当前版本 0.3.25（pyproject.toml），采用宿主原生 Skill + Git + 项目原有需求及本恢复入口；不复制 MAEF 状态机、授权或验收机制。MAEF README 支持按需 editable Python 安装及只读 progress recover，不要求部署完整框架。本版无深度 MAEF 接口要求，暂不引入 Python 运行依赖。

## 当前状态

正在实现应用。测试、CI、真实数据验证及验收尚未完成。

## 恢复

先读本文件、docs/MVP.md，再核对 Git 分支/脏树/远程 PR 与 CI；保留未提交修改。运行 npm ci、npm run check、npm run test:e2e。不得将 Issue closed、PR merged 或 CI success 推断为正式验收。

## 中间验证尝试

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
