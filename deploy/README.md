# Gitea Release 部署到测试环境

Gitea 按 `release_*` 标签推送触发打包。发布成功后，`.91` 上的 Runner 经 SSH 通知 `.95`。`.95` 校验 Gitea 运行记录和附件 SHA-256，再重建 API 和前端容器。发版权限由 Gitea 标签保护规则维护，不配置在脚本里。

## 首次配置

1. 在 `.95` 用 `haruka` 安装接收脚本并记录当前发布基线，不补部署历史包。

   ```sh
   install -Dm700 scripts/deploy-gitea-release.py ~/.local/libexec/seatunnel-web/deploy-gitea-release.py
   python3 ~/.local/libexec/seatunnel-web/deploy-gitea-release.py --baseline
   ```

2. 为仓库设置 Actions Secrets `SEATUNNEL_TEST_DEPLOY_KEY`（专用 SSH 私钥）和 `SEATUNNEL_TEST_DEPLOY_KNOWN_HOSTS`（`.95` 经核对的主机公钥）。`.95` 只为该公钥开放指定来源和强制命令。

   ```text
   restrict,from="192.168.100.91",command="/usr/bin/python3 /home/haruka/.local/libexec/seatunnel-web/deploy-gitea-release.py --ssh" ssh-ed25519 <专用公钥> seatunnel-test-deploy
   ```

3. 从 Runner 侧用 `check-release RUN_ID` 验证发行包和 Compose 配置，不修改运行版本。

真实 `.env` 留在 `/mnt/lc/seatunnel-web/.env`，Gitea 不保存、不上传、不覆盖。新增变量先更新 `.env.example`，再由测试机维护人补齐。部署使用 `.95` 本机的 `~/.config/seatunnel-web/gitea.env` 读取 Release 和 Actions 记录。

发行包和上一版应用保留在 `/mnt/lc/seatunnel-web/releases/<id>/`。健康检查失败时恢复上一版应用，不回退数据库迁移。部署日志在 Gitea Actions 的 `Deploy test` 任务查看。
