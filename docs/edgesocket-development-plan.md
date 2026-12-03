# EdgeSocket 四条指标开发与验收计划

关联 Gitea #56、#57、#58；基线 `origin/develop`（54fc457f），分支 `codex/feature-edgesocket-integration`。

## 范围

交付只读协议能力中心、安全密钥与 EdgeSocket Token、中心云边任务、边缘配置与部署包。#57 的 SeaTunnel AI / MCP HOCON 编写是后续预研，不在本次实现范围。

## 开发顺序

1. `V1_0_69`：保留向导 `param_name`，补充真实 HOCON 键、Doris / EdgeSocket 参数；删除协议规则、报文版本及样本解析业务；开放安全只读访问，初始化受主密钥保护的默认凭据。
2. `V1_0_70`：独立云边任务、边缘配置和托管部署包表。治理引用使用字符串类型，覆盖率只统计 BATCH / STREAMING。
3. 后端：复用 Sink 构建、JDBC 驱动发布、引擎 REST 和日志存储；EdgeSocket 强制单并行度，含凭据 HOCON 仅以内存提交。Agent 预览脱敏，真实下载只允许管理员或创建者；发行包直接注入配置，保留脚本权限。
4. 前端：协议双 Tab、安全双 Tab、云边协同接入双 Tab；高级参数默认折叠；跨 Tab 自动继承任务实际地址与安全配置；移除普通任务的旧协议规则与采集端鉴权项。
5. 完成后调用子代理，逐项对照 PRD 验收效果评审，处理发现；运行格式检查、后端单测、前端测试和构建。
6. 使用 `scripts/dev-*.sh` 启动本地服务，在 Chrome / Playwright 完成管理员和普通用户流程、引擎提交与下载归档验证。有 Edge Agent 时实测加密写入。
7. 中文 Conventional Commits 小步提交；PR 关联 #56、#58、#57 并记录证据，CI 通过后合入 develop、删除远端功能分支。

## 核心验收

- 18 类内置协议全局只读；Source / Sink 严格区分；真实参数、版本和可复制 HOCON；EdgeSocket 不计数据源但统计真实云边任务。
- SM4 / SM2 / SM3 / AES 默认密钥与 Token；真实算法自检；一次性 AES / Token 响应 no-store；普通用户只读；引用删除保护准确。
- 云边任务独立存储；端口冲突检查、分离集群地址引导；Token / AES 真正注入引擎；预览和日志脱敏；启停与状态恢复可用。
- 边缘配置继承任务实际设置；BEST_EFFORT / NON；脱敏预览、真实 YAML 下载；部署包一次解压运行、脚本 0755；非创建者下载拒绝。
- V1_0_69/70 应用后发现的手册数据修正使用 V1_0_71/72 增量迁移；历史迁移保持不变；不自动 repair 历史表；不执行远端 Compose / 容器部署或重启。

开发、子代理复核及实际用户流程验收已执行，具体证据见 [验收记录](edgesocket-acceptance-report.md)。合并以 PR 的两项必需 CI 检查通过为准。
