# 本地 Codex 执行验证

本入口需要在独立终端运行。当前 Codex 会话禁止嵌套启动 Codex。真实模型执行、写入和验收仍需在独立终端取得证据。

## 前置条件

使用 macOS、Node 24 或更新版本、已在本机登录的 Codex CLI，以及干净的 Git linked worktree。工作树必须位于指定根目录，且 Git common directory 也位于该根目录。工作树须无修改、未跟踪或忽略文件。仅支持 CLI 0.166.0 和 0.180.0 的事件投影，0.180.0 的真实执行兼容性待验证。

在独立终端设置以下进程环境变量。路径须为实际绝对路径，执行文件须为普通文件。使用真实仓库的独立工作树，核对其 origin 与 AECC Project 一致。不要将凭据放入输入文件。

- `AECC_CODEX_EXECUTABLE` 指向可信 Codex 可执行文件的实际路径。
- `AECC_WORKSPACE_ROOT` 指向包含仓库和工作树的目录。
- `AECC_CODEX_WORKSPACES` 为 JSON 对象，例如 `{"trial":"/absolute/path/to/worktree"}`。
- `AECC_DATA_DIR` 指向当前用户私有数据目录。

执行前需要 run:write、evidence:write、workspace:read 和 project:read 授权。执行前会检查 Git 配置、仓库身份、分支、基准 SHA、工作树状态并获取工作树锁。macOS 沙盒须通过与执行模式一致的文件及网络隔离预检，失败时拒绝执行。预检在工作树旁的临时目录进行，实际工作树不用于写入探针。只读模式禁止工作树写入。仅允许可信本地仓库和可信执行器。CLI 使用现有本机登录上下文，不复制凭据。

## 执行

1. 使用 `node bin/aecc.js project create <名称> <owner/repo> --json` 创建测试 Project。
2. 使用 `task create --project <id> --input <task.json>` 创建 Task。输入格式参见 CLI 现有测试。
3. 使用 `plan create --project <id> --input <plan.json>`。Plan 需固定 Task Version、完整 sourceBaseSha、providerRef 为 codex、workspaceRef 为映射键、permissions 为 `{"schema_version":1,"mode":"read-only"}`（首次验证）或 `{"schema_version":1,"mode":"workspace-write"}`、budget 为 `{"schema_version":1,"timeoutMs":300000}`、context 为 `{"schema_version":1}`，并提供 idempotencyKey。
4. 使用 `run create` 创建 Run。随后运行 `run execute <run-id> --project <id> --confirm --input <execution.json>`。输入包含 expectedVersion、明确的 prompt、timeoutMs。确认会授权该次写入。Ctrl-C 请求终止执行。
5. 使用 `run show`、`run attempts`、`attempt events` 和 `evidence show` 核对真实记录。执行入口返回 Attempt 和未验证 Evidence ID。单独检查 Git diff、运行项目测试、独立评审并提交。测试及人工验收需分别登记真实 Evidence。

进程异常退出后不会自动重试。先由操作者确认原执行进程及全部后代已经退出，检查工作树与变更。随后可通过 `run reconcile <run-id> --project <id> --confirm --input <recovery.json>` 显式对账，输入 expectedVersion 和 processStopped 为 true。活跃或无法确认归属的锁会拒绝释放。对账后的不确定执行需要人工检查，禁止盲目重放。

真实 PR、CI 与正式 Acceptance 仍按各自门禁执行。Provider 成功不等于测试通过或人工验收。

## 输出证据

进程退出后，标准输出和标准错误的前 1 MiB 分别保存于私有 Core 数据目录的 `provider-artifacts/`，文件权限为 0600。Attempt 记录包含文件名、总字节数、截断标记和完整流及保存内容的 SHA-256。输出可能包含敏感内容，请按私有数据管理。进程崩溃或写盘失败时可能没有完整文件，必须对账。文件锁与持久 Workspace lease 尚未联动，不能据此宣称租约续期或释放已经验收。

输出保留期限由操作者按项目的数据保留要求管理。自动清理和过期策略尚未实现。
