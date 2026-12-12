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

项目初始化阶段。当前文档描述产品方向与建议开发基线，不代表功能已实现或正式验收。第一版以独立项目任务视图与真实 GitHub 只读集成为核心。外部 Agent 控制、模型用量及 ChatGPT 插件接口需要独立验证后再接入。

## 本地运行（V0.1）

需要 Node.js 24+（CI 使用 24）。启动脚本启用 Node 原生环境代理支持，遵循受控环境的 HTTPS_PROXY/NO_PROXY 配置。

```sh
npm ci
npm run build
npm start
```

访问 `http://localhost:3000`。生产模式由同一服务提供静态页面与 API，直接打开 `/projects/maef` 等路由也可运行。开发时先 `npm run dev` 启动 API，另一个终端运行 `npx vite` 并访问 5173 端口。

默认注册 MAEF、IMU Analyzer、UIM、AECC 四个公开仓库，运行时只读请求 GitHub API。首次配置写入 `.data/projects.json`（不入 Git）；可通过 `AECC_DATA_DIR` 指定存放目录。注册及编辑仅修改本地配置，不写回 GitHub。请将服务用于可信的本地或有访问控制的环境；V0.1 不提供多用户登录。

私有仓库及更高 API 配额可在服务端设置 `GITHUB_TOKEN`，推荐仅授予目标仓库 Issues、Pull requests、Actions、Metadata 读取权限的 fine-grained token。不要把 token 写入代码、前端环境变量、URL 或提交。未设置 token 时匿名读取公开仓库；API 限流、拒绝及部分失败会展示在界面中。托管的 Git 连接不自动等同于应用 API 凭据。

```sh
npm run check
npm exec playwright install chromium
npm run test:e2e
```

测试使用显式 fixture，不代表真实项目验收。实现及验证进展见 [研发恢复入口](docs/development/STATUS.md)。
