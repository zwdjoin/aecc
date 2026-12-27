# AECC macOS 平台独立验收

日期：2026-12-27

仓库：`zwdjoin/aecc`

基线：GitHub `main`，SHA `e842525b3b51dec74085235c2f5ee7d28d1ad1be`

产品需求：AECC-PRB-1.0（保持冻结）

验收类型：MVP-0 平台技术验证；不构成 MVP-G0 或产品功能验收。

## 结论摘要

当前 main 的 Node/React Web 服务在 macOS 26.6.2 arm64 上可安装依赖、通过单元与安全检查、构建、绑定 loopback 并响应页面/API 请求。JSON 项目配置在隔离数据目录中以 `0600` 写入，服务进程重启后可读回。

当前 main 没有 Tauri 项目、Rust manifest、Sidecar 管理实现、IPC、应用 Bundle 或安装器。Tauri CLI 已安装，但没有可构建的应用。完整 Xcode 未安装。Playwright E2E 未进入测试断言：默认 Chromium 缺失，Playwright 下载超时，系统 Chrome headless 在此宿主 SIGABRT。故不能证明 AECC 桌面端可构建、安装、启动、使用或恢复。

**macOS 桌面平台结论：BLOCKED。MVP-G0 不通过。** 已通过的 Web/Node 检查只证明当前 Web 服务和现有自动化检查在本机的结果。

## 1. 测试环境

| 项目 | 实测结果 |
|---|---|
| macOS | 26.6.2，Build 25G83 |
| CPU | arm64 |
| Xcode Command Line Tools | 已安装，`/Library/Developer/CommandLineTools` |
| 完整 Xcode / `xcodebuild` | 未安装；`xcodebuild -version` exit 1 |
| macOS SDK | 26.5 |
| Apple Clang | 21.0.1 |
| Rust / Cargo | 1.100.1 / 1.100.1；rustup 未安装 |
| Tauri CLI | `cargo tauri` 2.9.5；`cargo tauri info` 报告 `@tauri-apps/api` 未安装，CLI 所报最新版本为 2.13.1 |
| Node.js / npm | v26.15.1 / 11.21.3；项目要求 Node `>=24`，满足 |
| WebKit | 系统 WebKit 21624.5.1.11.3；Safari 26.6.2。AECC/Tauri 未运行在该 WebKit 中 |
| Python | 3.9.6 |
| Git | 2.50.1 (Apple Git-155) |
| Google Chrome | 159.0.8154.113；headless 启动 exit 134 / SIGABRT |

测试在基于最新 `main` 的隔离 checkout 和临时数据目录运行。报告分支为 `verification/macos-platform-acceptance-2026-12-27`。未修改产品源代码、需求、领域模型、Core 设计、SQLite 实现或 MAEF 账本。

## 2. 依赖、前端检查与构建

| 检查 | 状态 | 结果 |
|---|---|---|
| `npm ci` | PASS | 安装 148 个包；npm audit 0 vulnerabilities。npm 提示 `esbuild` 与 `fsevents` install scripts 未获允许；后续 TS/Vite 构建实际通过。 |
| `npm run check` | PASS | 63/63 Node 测试通过，安全扫描 PASS。测试含 mock/fixture，不能视为真实 Provider 或桌面验收。 |
| `npm run build` | PASS | TypeScript 检查通过；Vite 7.3.8 构建，1582 modules。 |
| `npm run test:e2e` 默认 | BLOCKED | 19 项均在启动 Playwright Chromium 前失败：所需 `chrome-headless-shell` 不存在。 |
| Playwright Chromium 下载 | BLOCKED | `npx playwright install chromium` 从 Google Storage 下载超时；未改全局缓存权限。 |
| Playwright 使用系统 Chrome 159 | BLOCKED | 19 项在测试断言前均遇到浏览器关闭；Chrome 子进程 SIGABRT，Playwright 清理时记录 `kill EPERM`。直接 headless 命令也 exit 134。 |

系统 Chrome 不是 Playwright 所需固定构建的等价替代。E2E 结果不归类为产品断言失败或通过。

## 3. Tauri 与 Rust

| 检查 | 状态 | 结果 |
|---|---|---|
| Tauri 配置 / `src-tauri` / `Cargo.toml` | NOT IMPLEMENTED | 最新 main 中不存在。 |
| `cargo check` | BLOCKED | exit 101：仓库及父目录没有 `Cargo.toml`。 |
| `cargo tauri dev` | BLOCKED | CLI 2.9.5 可运行，但 exit 101：没有 `tauri.conf.json`、`tauri.conf.json5` 或 `Tauri.toml`。 |
| `cargo tauri build` Release | BLOCKED | 同上，没有 Tauri 项目配置；未生成应用。完整 Xcode 也缺失。 |
| `npm run tauri:build` | NOT IMPLEMENTED | package.json 无此 script。 |
| `.app` / `.dmg` / `.pkg` Bundle | NOT IMPLEMENTED | 最新 main 无打包配置或安装产物。 |
| Bundle 架构 | NOT TESTED | 无应用产物可检查。 |
| Tauri 开发模式启动与 UI 使用 | BLOCKED | 无应用可启动；Playwright 系统浏览器也未能在该宿主启动。 |

## 4. Node 服务与 Sidecar

| 能力 | 状态 | 实测 |
|---|---|---|
| 当前 Node Web 服务启动 | PASS | `npm start` 在 `127.0.0.1:38741` 报告监听。 |
| 页面 / API 请求 | PASS | `GET /` 200；`GET /api/projects` 200。 |
| 本地网络边界 | PASS（有限范围） | `lsof` 显示监听于 `127.0.0.1`；未批准 Host 请求返回 403。未测试所有网络/Origin 情况。 |
| Sidecar 启动器与健康监控 | NOT IMPLEMENTED | 没有 Tauri 父应用或 Sidecar supervisor；无专用健康端点。普通 API 成功不是 Sidecar 健康检查。 |
| API / IPC 通信 | NOT IMPLEMENTED / PASS | IPC 未实现；现有本机 HTTP API 请求通过。 |
| Sidecar 异常退出、重启恢复 | NOT IMPLEMENTED | 没有 Sidecar 管理层。 |
| Node 独立进程退出与端口释放 | PASS（仅 Node 进程） | Ctrl-C 后对 38741 的连接返回 `ECONNREFUSED`。不代表 Desktop 负责清理 Sidecar。 |
| Sidecar 重复启动、端口冲突 | NOT IMPLEMENTED | 无 Sidecar。普通服务重复启动探测日志结果不一致，不据此判定通过。 |
| Sidecar 启动失败处理 | NOT IMPLEMENTED | 无 Sidecar 启动器。 |

## 5. macOS 权限与安全

| 能力 | 状态 | 结论 |
|---|---|---|
| 应用数据文件权限 | PASS（隔离样本） | 临时目录中通过 API 新建的 `projects.json` 权限为 `0600`。未访问用户现有 AECC 数据。 |
| 用户目录访问控制 / App Sandbox | NOT IMPLEMENTED / NOT TESTED | 没有 Tauri entitlements 或 macOS 应用沙盒配置；没有验证桌面权限提示。 |
| Git 执行 | NOT TESTED（真实应用路径） | Git 2.50.1 可用；未通过桌面/Sidecar 执行仓库操作。已有单元测试的临时 Git fixture 不作为平台权限验收。 |
| 本地网络监听 | PASS（有限范围） | 当前 Node 服务默认 Host 为 `127.0.0.1`，实测为 loopback。 |
| IPC 边界 | NOT IMPLEMENTED | 没有 Desktop IPC 接口。 |
| Secret / Keychain | NOT IMPLEMENTED | 源码无 Keychain/Security.framework 调用或 Tauri 插件；未读写 Keychain。现有部署文档描述环境变量等配置，不证明 macOS Secret 存储。 |
| 日志敏感信息 | NOT TESTED | 本轮启动日志仅含监听地址；没有用真实凭据验证脱敏行为。`npm run security:check` PASS 是仓库扫描，不是 Keychain/运行日志验收。 |

## 6. 安装、升级和恢复

| 能力 | 状态 | 结论 |
|---|---|---|
| `.app` 安装、启动、退出 | NOT IMPLEMENTED / BLOCKED | 没有 Bundle 或安装器。仅现有 Node 服务进程启动/退出通过。 |
| JSON 数据重启保持 | PASS（隔离样本） | 写入临时 `projects.json` 后停止并重启服务，API 读回测试项目成功。 |
| Sidecar 重启恢复 | NOT IMPLEMENTED | 没有 Sidecar 生命周期管理。 |
| SQLite 数据库备份/恢复 | NOT IMPLEMENTED | 当前 main 仍使用 JSON；本验收没有 SQLite 应用实现。 |
| 应用升级 / 失败回滚 | NOT IMPLEMENTED | 无安装包、升级器或回滚流程。 |
| 卸载行为 | NOT IMPLEMENTED | 无 macOS 安装/卸载定义。 |

## 7. 失败问题与复现

1. **缺少 Tauri 应用入口**：`cargo tauri dev` 或 `cargo tauri build` 在仓库根运行，CLI 报告找不到 Tauri 配置；`cargo check` 报告找不到 `Cargo.toml`。修复建议属于后续获授权的平台实现工作，本验收未修改产品代码。
2. **缺少完整 Xcode**：`xcode-select -p` 指向 Command Line Tools；`xcodebuild -version` 报错要求完整 Xcode。记录为宿主缺项。
3. **Playwright 浏览器不可用**：先运行 `npm run test:e2e`；默认浏览器不存在。执行 `npx playwright install chromium` 下载超时。设置 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` 后重跑，Chrome SIGABRT，19 项均未进入断言。
4. **缺少 Desktop/Sidecar、IPC、Keychain 和安装恢复实现**：按第 4–6 节记录为 NOT IMPLEMENTED；没有用临时服务或 Spike 将其改写成 PASS。

## 8. MAEF 只读状态

`maef progress check --project .` 在完整 Git 历史 checkout 中仍返回 `INVALID`（revision 5）。当前问题包含多个账本引用的历史 commit object unavailable，以及 V0.3 的三项历史 `STATUS.md` digest mismatch；正式验收仍为 `NOT_ASSESSED`。首次 shallow clone 的 check 原始输出另存为 `maef-check-shallow-clone.log`，完整历史 checkout 的输出为 `maef-check.log`。没有修改 MAEF Task/Test/Progress 记录，也没有用本报告替换历史证据。

## 9. 证据索引

原始命令输出位于 [`evidence/macos-platform-2026-12-27/`](evidence/macos-platform-2026-12-27/)：

- `npm-ci.log`：依赖安装和审计结果。
- `npm-check.log`：63 项测试及安全扫描。
- `npm-build.log`：TypeScript/Vite 构建。
- `playwright-e2e.log`：默认浏览器缺失时的首轮 E2E 结果。
- `playwright-e2e-system-chrome.log`：系统 Chrome 启动失败时的完整日志。
- `playwright-install-attempt.log`：Playwright Chromium 下载超时及中断说明。
- `cargo-check.log`、`tauri-dev.log`、`tauri-build.log`、`tauri-info.log`、`npm-tauri.log`：Rust/Tauri 入口和配置结果。
- `xcodebuild-version.log`：完整 Xcode 缺失结果。
- `runtime-smoke.log`：Node 服务页面/API、Host 拒绝及 loopback listener。
- `state-restart.log`、`process-cleanup.log`：隔离 JSON 写入/重启读回和进程退出后端口关闭。
- `port-conflict.log`：普通 Node 服务重复启动探测；结果不一致，未用作通过证据。
- `maef-check-shallow-clone.log`、`maef-check.log`：分别记录 shallow clone 与补齐历史后的原生只读 MAEF check；完整历史结果仍有历史问题。

未保存用户凭据、真实项目数据或个人应用状态。证据只涉及本次隔离测试环境。

## 10. macOS 验收状态

- **当前 AECC Web/Node 基础**：macOS 安装依赖、单元/安全检查、生产构建、loopback API 和隔离 JSON 重启读回通过。
- **Tauri 桌面端**：BLOCKED；当前 main 没有项目配置，无法构建、启动或检查 Bundle。
- **Sidecar、IPC、Keychain、安装/升级/回滚**：NOT IMPLEMENTED。
- **Playwright UI E2E**：BLOCKED；浏览器未能在本宿主启动，19 项未执行断言。
- **总体验收**：BLOCKED / NOT ACCEPTED。不能将这些 Web/Node 结果解释成 AECC macOS 桌面能力已完成，也不能据此将 MVP-G0 标为 PASS。
