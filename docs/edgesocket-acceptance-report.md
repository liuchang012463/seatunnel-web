# 协议、安全与云边接入验收记录

- 日期：2026-12-03；范围：#56、#58，架构依据 #57；Web 1.0.0 / Engine 与 Edge Agent 3.0.0。
- 基线：`develop@54fc457f`；分支：`codex/feature-edgesocket-integration`。
- #57 中 AI/MCP 生成 HOCON 属于后续研究，本次未实施。

## PRD 验收

| 范围 | 实际验证与结果 |
| --- | --- |
| 18 类协议 | Chrome/Playwright 实际查看双页签、三列全景、Source/Sink 手册、搜索与 HOCON 复制；接口返回 18 类内置协议。去向手册异步加载后仍保留 Sink 方向。 |
| 普通任务 | 新建 JDBC 脚本任务，配置 SM4 密钥并保存、上线；实际脚本识别为 MySQL → MySQL。只读任务定义显示密钥名称、版本及范围，旧规则和客户端鉴权字段已移除。 |
| 安全中心 | UI 创建 AES-256-GCM 与 EdgeSocket Token；签发响应 no-store、仅当次明文；日常详情无密钥或 Token。算法自检、Token 校验、重置、吊销、恢复通过。 |
| 云边任务 | 实际新建、编辑、推荐端口、HOCON 预览、启动、停止、指标与日志、删除通过。引擎收到 STREAMING / parallelism=1；提交前成功发布 MySQL 驱动。任务未出现在普通引接列表。 |
| 引用与统计 | 云边任务和边缘配置使密钥引用增加 2；关联弹窗显示真实名称，运行中禁用有影响提示，引用未解除时禁止删除。普通任务覆盖率不将云边数量混入分母或分子。 |
| 配置与部署包 | 从任务行进入第二页签并继承任务实际 AES 覆盖值及 endpoint；预览脱敏。管理员通过浏览器上传官方 Agent 3.0.0 测试发行包并下载 YAML、单层 tar.gz。两种下载均 no-store，包内 YAML 与单独下载一致，脚本 0755、配置 0600，README 使用 bash 启动。 |
| 加密落库 | 将下载包一次解压后直接启动官方 Agent，出现 BOOTSTRAP_READY、鉴权连接成功。Token + PACKET + AES-GCM 传输的日志写入本次专用 MySQL 表；Web 指标接收/写入均增加。 |
| JSON 结构化 | 默认 Agent 的外层 payload 经官方 JsonPath + FieldMapper 解析。输入 `{"user_id":7,"event":"login-structured-1203"}`，目标两列实际得到 `7`、`login-structured-1203`，外层元信息不进入业务表。 |
| 离线补传 | 中断本次临时 SSH 转发后写入测试日志，SQLite WAL 出现待发送记录；恢复连接后目标表收到唯一标记，WAL 队列清空。 |
| 重复启停日志 | 同一任务连续运行的引擎作业 `1180862679959470081`、`1180862679959666689` 都保留在共享归档中；结构化验收另运行 `1180868298535862273`，均已停止。 |
| 权限 | 以临时普通账号实际登录上下文验证协议/安全只读页面，维护按钮隐藏；密钥维护、Token 重置、操作他人云边任务、下载他人 YAML/部署包均返回业务 403。普通只读详情无明文秘密。 |

## 自动检查

- `./mvnw -pl seatunnel-web-api -am -DskipTests=false -Dskip.frontend.build=true test`：314 个 suite、1,757 项，0 failure / 0 error，7 项现有条件跳过。显式开启 API 测试。
- `./mvnw spotless:check -Dskip.frontend.build=true`：通过。
- `yarn test --runInBand --watchAll=false`：66 个 suite、442 项全部通过。
- `yarn lint`、`yarn tsc`、`yarn build`：通过；Biome 提示现有及项目范围 warning，未报 error。
- `yarn test:browser`：68 项发行包桌面流程全部通过。使用临时目录解出的 Nginx 执行仓库原有测试，未安装或改动系统服务。
- 官方发行包的 TAR/ZIP 路径、PAX 长时间戳、脚本权限、真实配置覆盖和上传大小由单测及真实下载共同验证。
- Doris 无键随机分桶、关闭自动建表及所有可选目标的 Sink Builder 契约由单测验证；实际数据落库使用 MySQL。

## 子代理评审

按用户要求由两个子代理分别核对 #56 协议/安全、#58 云边/部署验收条件，不做对抗性评审。
发现并修复了真实参数文档、Sink 方向异步加载、集群接口、multipart 上传、bash 启动、状态恢复、Doris 无键模板、重复启停日志和 Agent payload 结构化解析问题；复核通过。

## 环境与清理

前后端使用仓库 dev 脚本启动，测试结束恢复管理员上下文。未部署、重启或改动远程 Compose/容器。
使用临时 SSH 转发连接实际 Worker 接收端，验收后关闭转发与本次 Agent 进程。
本次临时账号、任务、配置、密钥、Token、测试表及托管测试包均已移除；包含明文的下载文件与 Agent 临时目录已删除。历史业务数据及已应用 migration 未修改。
