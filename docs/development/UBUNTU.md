# Ubuntu 最小部署与运维

本方案面向单一可信主机上的单实例 AECC。服务只监听 `127.0.0.1`；不要把它直接绑定到公网。远程访问须由 VPN 或受控反向代理提供 TLS 与身份认证。AECC 当前没有多用户身份和项目级用户授权模型，因此网络代理边界不能单独作为多人数据隔离保证。

## 前置条件与目录

使用受支持的 Ubuntu LTS、Node.js 24、npm、Git，以及 MAEF CLI（若需恢复面板）。先在隔离环境确认 Node 与 MAEF 的实际路径和版本。创建专用无登录账户和目录：

```sh
sudo useradd --system --home /var/lib/aecc --shell /usr/sbin/nologin aecc
sudo install -d -o root -g root -m 0755 /opt/aecc/releases
sudo install -d -o aecc -g aecc -m 0700 /var/lib/aecc
sudo install -d -o root -g aecc -m 0750 /etc/aecc
sudo install -m 0640 deploy/ubuntu/aecc.service /etc/systemd/system/aecc.service
```

将发布代码放在独立 release 目录（可使用经审查的 Git commit 或归档），在该目录执行 `npm ci && npm run build`，再将 `/opt/aecc/current` 指向该 release。不要把 `.env`、token 或工作区内容放进 Git 或前端构建目录。

配置 `/etc/aecc/aecc.env`，权限设为 root 可读、aecc 组可读：

```sh
sudo install -o root -g aecc -m 0640 /dev/null /etc/aecc/aecc.env
sudoedit /etc/aecc/aecc.env
```

按需设置 `GITHUB_TOKEN`（仅只读仓库权限）、`AECC_MAEF_BIN`、`AECC_WORKSPACE_ROOTS`。不要通过 shell 历史、命令行参数或对话传递 token。服务读取 `/var/lib/aecc` 下的项目与工作区配置；配置中只登记明确允许读取的工作目录，工作目录应只授予 `aecc` 读取权限。MAEF 应作为固定路径的只读 CLI 使用；不要给服务账户写入项目代码的权限。

## 启动、停止与检查

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now aecc
sudo systemctl status aecc --no-pager
sudo journalctl -u aecc -n 100 --no-pager
curl --fail http://127.0.0.1:3000/api/projects
```

停止或重启：

```sh
sudo systemctl stop aecc
sudo systemctl restart aecc
```

只允许本机访问 3000。若配置反向代理，绑定其上游到 loopback，使用 TLS、身份认证、访问日志脱敏和限流；不要转发 `GITHUB_TOKEN` 到浏览器或日志。

## 升级与回滚

先备份 `/var/lib/aecc` 与 `/etc/aecc`，并记录当前 release/commit。新版本在新的 release 目录执行 `npm ci`、`npm run build` 和自动化检查；验证通过后原子切换 `current` 符号链接，再执行 `systemctl restart aecc`、健康检查和只读页面验证。失败时将链接切回上一 release 并重启。升级期间不要删除数据目录或历史 release；配置格式变更需先阅读该版本迁移说明。

## 故障恢复与安全边界

服务启动失败时查看 `systemctl status` 与 `journalctl`，检查 Node/npm/MAEF 路径、端口占用、工作区可读权限、`/var/lib/aecc` 写权限和环境文件权限。恢复时从受控备份还原数据及配置，确认属主/权限，再启动并验证健康端点。轮换泄露或失效的 GitHub token 时只更新 root 管理的环境文件并重启服务。

`deploy/ubuntu/aecc.service` 限制服务写入 `/var/lib/aecc`，启用 `NoNewPrivileges`、私有临时目录和严格文件系统保护。此模板没有配置公网监听、防火墙开放、TLS 终止或多用户授权。生产服务器部署、网络开放和私有 token 使用须另有明确授权。

## 当前验证状态

当前容器无法运行 `systemd-analyze verify`：它尝试创建只读 `/run/systemd/` 并失败；容器也没有 systemd manager，因此 unit 静态验证及真实 `systemctl start/stop` 都未完成。本地隔离实例的 loopback、API、MAEF 读取与浏览器路径验证记录在 `docs/development/STATUS.md`。正式 Ubuntu 主机上的权限、重启恢复、代理认证和长期运行仍待部署环境验证。
