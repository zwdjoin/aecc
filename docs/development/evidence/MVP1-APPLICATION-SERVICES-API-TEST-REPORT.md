# MVP-1 Application Services & API 测试记录

- 实现提交：`1b2acc345298da1a6a3c153a203c91024c47569a`
- 分支：`codex/feature/mvp1-application-services-api`
- 基线：`4b75101049858d1d921bbcdf8ef974ffb59881aa`
- 需求基线：AECC-PRB-1.0（冻结）
- MVP-G0：OPEN / NOT YET PASSED

## 环境和依赖

当前任务使用已确认的 Codex Cloud 实例和 `/workspace/aecc` 持久化 checkout。`npm ci` 首次失败，因默认缓存目录 `/home/agent/.npm` 不存在；指定 `/tmp/aecc-npm-cache` 后又因 node-gyp 默认目录 `/home/agent/.cache/node-gyp` 不存在而失败。最终通过 `npm_config_devdir=/tmp/aecc-node-gyp npm ci --cache /tmp/aecc-npm-cache` 安装成功（exit 0，150 packages）。这两个失败只记录在本报告，没有改动 package manifest 或 lockfile。

## 验证结果

| 检查 | 命令 | 结果 | 证据 |
|---|---|---|---|
| 全量测试与安全检查 | `npm run check` | PASS，89 tests passed，0 failed；security:check PASS；exit 0 | [CHECK.log](MVP1-APPLICATION-SERVICES-API-CHECK.log) |
| TypeScript 与生产构建 | `npm run build` | PASS；`tsc --noEmit` 与 Vite build 均成功；exit 0 | [BUILD.log](MVP1-APPLICATION-SERVICES-API-BUILD.log) |
| 专项真实 SQLite 回归 | `npx tsx --test server/planning-repository.test.ts server/planning-application.test.ts server/planning-api.test.ts server/core-database.test.ts` | PASS，26 tests passed，0 failed；exit 0 | 由全量 CHECK 再次覆盖，专项原始输出保留在会话执行记录 |

重点覆盖真实 `better-sqlite3`、CoreDatabase、Repository、0002→0003 升级及历史数据回填；Vision/Goal 版本、归档幂等和并发冲突；Goal Tree cycle、项目隔离、同级顺序、跨父级双集合 CAS；Requirement metadata CAS、只追加快照、来源策略缺失/拒绝和关系操作；HTTP 未认证、项目拒绝、跨项目资源 404、伪造 body identity 不生效、版本冲突、畸形 JSON、request ID 和默认 production app 未挂载未验证身份 adapter。

## 状态边界

测试使用显式注入的 test identity resolver 与 authorization policy。它证明可注入 adapter 和服务边界，不证明正式生产身份认证已接通。Requirement 外部观察由 server-side provider 和显式 policy 注入；当前默认 app 未配置二者时返回 fail-closed。

## PR 与独立复评

- PR #21 已创建并推送，base 为 `main`，当前状态 OPEN、未合并。
- 审计证据 Head `8d36b141a0bdd4440b1eb753721192985b132c25` 与最后的 checkpoint 记录 Head `f5c4286a04718b348680fef76cd176d7241cc86a` 的 GitHub Actions `verify` 均两次 success；初始实现/PR Head `12bb5b417158b711f30ceba9459c66019d57ee2b` 的两次运行也均 success。
- 独立 Reviewer 对实现 Head 完整复评，未发现 P1/P2 阻断项；之后复核了 `8d36b14` 上的审计文档差异，确认服务代码未变且无 P1/P2 问题。保留一项非阻断观察，见 [独立复评记录](MVP1-APPLICATION-SERVICES-API-REVIEW-12BB5B4.md)。
- 最后 checkpoint 记录明确 PR #21 保持 OPEN / 未合并，并将后续工作指向下一项获授权的 MVP-1 规划。

该 PR 尚未合并或正式验收。

MAEF `progress check` 返回 `VALID_WITH_HISTORICAL_WARNINGS`、exit 0、issues 0；保留三条既有 `STATUS.md` 历史摘要不匹配警告。MAEF task revision 5 显式关联 PR #21，仍关联原 CHECK/BUILD test records；项目 checkpoint revision 10 记录最终 Head CI 与独立复评通过，PR 仍待后续处理。正式验收仍 `NOT_ASSESSED`。
