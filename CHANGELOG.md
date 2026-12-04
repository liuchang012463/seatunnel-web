# Changelog

All notable changes to SeaTunnel Web will be documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses semantic versioning where practical.

## [Unreleased]

### Added

- 独立云边协同任务与边缘接入配置，支持 EdgeSocket Token/AES-GCM、结构化日志、官方 Agent 部署包分发及运行监控。
- Initial project documentation and GitHub community health files.
- Issue templates for bug reports and feature requests.
- Pull request template for contributor checklists.
- CI and release workflow skeletons.
- OpenLineage lineage bridge: job lineage is published to the Kafka topic `meta_lineage_topic` as
  OpenLineage `RunEvent` JSON with the local dataset identity, one START event per accepted
  submission, periodic RUNNING heartbeats for streaming jobs and exactly one terminal event per run.
- Complex lineage support: multiple input and output datasets (the 1:1, N:1, 1:N and N:M table
  cardinalities), column lineage bound to the source table of every column, and cross datasource jobs
  whose plugin datasource is resolved by its connection.
- The lineage topic is created when the broker does not have it yet, following the cluster defaults
  for partitions and replication factor.
- The data topology page adds a data source overview, schema and table views, draggable nodes, and
  field lineage on demand. Each table pair shows its own task node, with a link to the corresponding
  task in the management list.

### Changed

- 协议管理改为 SeaTunnel 3.0.0 的 18 类内置协议手册，区分 Source/Sink 真实 HOCON 参数；安全中心提供管理员维护与普通用户只读视图。
- The direct OpenMetadata lineage write of the web application was removed: table and column lineage
  is now written by the asset project after it consumes the lineage topic, which is the only path
  that supports many to many lineage.

### Fixed

- 修复协议全景、安全加密与云边接入列表在桌面视口的操作列截断，调整协议拓扑并为云边任务启用静默状态轮询（#60）。
- 补齐云边任务单列写入和运行调优说明，边缘配置支持冷启动手动接入与联动凭证默认密钥（#60）。
- Multi table jobs no longer publish a single dataset whose name is the raw table list; every table
  of the job is published as its own dataset.
- Relational lineage events use the OpenMetadata table FQN when resolved. Batch jobs with independent
  table copies publish one event per pair and identify direct copies that create the target schema
  so the consumer can derive same-name field mappings.
- The topology and exploration table lists keep long names within the sidebar and show up to 100
  tables per page.
- The lineage topic of a broker without automatic topic creation is no longer dropped silently.

## [1.0.0] - 2026-07-12

### Added

- SeaTunnel Web backend modules for API, core services, datasource connections, DAO plugins, SPI, engine client, and distribution packaging.
- SeaTunnel Web UI for visual pipeline creation, datasource management, task execution, monitoring, and logs.

[Unreleased]: https://github.com/weifuwan/seatunnel-web/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/weifuwan/seatunnel-web/releases/tag/v1.0.0
