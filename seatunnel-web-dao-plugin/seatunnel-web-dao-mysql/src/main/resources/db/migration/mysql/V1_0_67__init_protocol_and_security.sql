CREATE TABLE `t_seatunnel_web_protocol`
(
    `id`                      bigint       NOT NULL AUTO_INCREMENT COMMENT '协议ID',
    `code`                    varchar(64)  NOT NULL COMMENT '协议编码',
    `name`                    varchar(128) NOT NULL COMMENT '协议名称',
    `category`                varchar(32)  NOT NULL COMMENT '协议分类',
    `connector_name`          varchar(128)          DEFAULT NULL COMMENT 'SeaTunnel 连接器名称，与参数元数据对齐',
    `db_type`                 varchar(64)           DEFAULT NULL COMMENT '默认数据源类型，对应数据源表的 db_type',
    `transport_type`          varchar(32)  NOT NULL COMMENT '传输方式',
    `support_source`          tinyint(1)   NOT NULL DEFAULT 0 COMMENT '连接器是否支持作为来源',
    `support_sink`            tinyint(1)   NOT NULL DEFAULT 0 COMMENT '连接器是否支持作为去向',
    `default_version`         varchar(32)           DEFAULT NULL COMMENT '默认报文结构版本',
    `default_security_key_id` bigint                DEFAULT NULL COMMENT '推荐密钥ID',
    `built_in`                tinyint(1)   NOT NULL DEFAULT 0 COMMENT '是否为系统内置协议',
    `enabled`                 tinyint(1)   NOT NULL DEFAULT 1 COMMENT '是否启用',
    `params_json`             json COMMENT '扩展参数；dataSourceTypes 存在时是该协议的完整数据源类型列表',
    `remark`                  varchar(512)          DEFAULT NULL COMMENT '备注',
    `create_time`             datetime     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time`             datetime     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    `deleted`                 tinyint(1)   NOT NULL DEFAULT 0 COMMENT '逻辑删除标记',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_protocol_code` (`code`),
    KEY `idx_protocol_db_type` (`db_type`),
    KEY `idx_protocol_default_security_key` (`default_security_key_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='引接协议目录';

CREATE TABLE `t_seatunnel_web_protocol_version`
(
    `id`             bigint      NOT NULL AUTO_INCREMENT COMMENT '协议版本ID',
    `protocol_id`    bigint      NOT NULL COMMENT '所属协议ID',
    `version`        varchar(32) NOT NULL COMMENT '报文结构版本号',
    `compat_mode`    varchar(32) NOT NULL DEFAULT 'STRICT' COMMENT '兼容模式：STRICT、BACKWARD_COMPATIBLE、IGNORE_UNKNOWN_FIELDS',
    `schema_json`    json COMMENT '报文字段结构',
    `sample_payload` text COMMENT '用于兼容验证的脱敏报文样例',
    `change_log`     varchar(512)         DEFAULT NULL COMMENT '版本变更说明',
    `status`         varchar(32) NOT NULL DEFAULT 'COMPATIBLE' COMMENT '版本状态：CURRENT、COMPATIBLE、DEPRECATED',
    `create_time`    datetime    NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time`    datetime    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    `deleted`        tinyint(1)  NOT NULL DEFAULT 0 COMMENT '逻辑删除标记',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_protocol_version` (`protocol_id`, `version`, `deleted`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='引接协议版本';

CREATE TABLE `t_seatunnel_web_protocol_rule`
(
    `id`                  bigint       NOT NULL AUTO_INCREMENT COMMENT '协议规则ID',
    `code`                varchar(64)  NOT NULL COMMENT '规则编码',
    `name`                varchar(128) NOT NULL COMMENT '规则名称',
    `source_protocol_id`  bigint       NOT NULL COMMENT '源协议ID',
    `source_version`      varchar(32)  NOT NULL COMMENT '源报文结构版本',
    `target_protocol_id`  bigint       NOT NULL COMMENT '目标协议ID',
    `target_version`      varchar(32)  NOT NULL COMMENT '目标报文结构版本',
    `source_format`       varchar(32)           DEFAULT NULL COMMENT '源数据格式',
    `target_format`       varchar(32)           DEFAULT NULL COMMENT '目标数据格式',
    `parse_config_json`   json COMMENT '样本解析配置',
    `field_mappings_json` json COMMENT '源字段到目标字段的映射配置',
    `status`              varchar(32)  NOT NULL DEFAULT 'DRAFT' COMMENT '规则状态：DRAFT、PUBLISHED、DISABLED',
    `remark`              varchar(512)          DEFAULT NULL COMMENT '备注',
    `create_time`         datetime     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time`         datetime     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    `deleted`             tinyint(1)   NOT NULL DEFAULT 0 COMMENT '逻辑删除标记',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_protocol_rule_code` (`code`),
    KEY `idx_protocol_rule_pair` (`source_protocol_id`, `target_protocol_id`, `status`, `deleted`),
    KEY `idx_protocol_rule_target` (`target_protocol_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='引接协议转换规则';

CREATE TABLE `t_seatunnel_web_security_key`
(
    `id`               bigint       NOT NULL AUTO_INCREMENT COMMENT '密钥记录ID',
    `key_code`         varchar(64)  NOT NULL COMMENT '密钥标识',
    `name`             varchar(128) NOT NULL COMMENT '密钥名称',
    `algorithm`        varchar(32)  NOT NULL COMMENT '算法或登记的密码套件',
    `cipher_mode`      varchar(16)           DEFAULT NULL COMMENT '分组密码工作模式',
    `usage_scene`      varchar(32)  NOT NULL COMMENT '密钥用途',
    `encrypted_secret` text COMMENT '经平台加密保护的密钥或私钥材料，不存明文',
    `public_key`       text COMMENT '非对称算法公钥',
    `fingerprint_sm3`  char(16)              DEFAULT NULL COMMENT 'SM3 摘要十六进制前16位',
    `version`          int          NOT NULL DEFAULT 1 COMMENT '密钥版本号',
    `expire_time`      datetime              DEFAULT NULL COMMENT '到期时间',
    `status`           varchar(32)  NOT NULL DEFAULT 'ENABLED' COMMENT '管理状态：ENABLED、DISABLED；到期由 expire_time 判定',
    `remark`           varchar(512)          DEFAULT NULL COMMENT '备注',
    `create_time`      datetime     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time`      datetime     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    `deleted`          tinyint(1)   NOT NULL DEFAULT 0 COMMENT '逻辑删除标记',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_security_key_code` (`key_code`),
    KEY `idx_security_key_expiry` (`status`, `deleted`, `expire_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='引接安全密钥记录';

CREATE TABLE `t_seatunnel_web_client_auth`
(
    `id`               bigint       NOT NULL AUTO_INCREMENT COMMENT '采集端凭证ID',
    `app_id`           varchar(64)  NOT NULL COMMENT '采集端 AppId',
    `name`             varchar(128) NOT NULL COMMENT '采集端名称',
    `node_type`        varchar(32)  NOT NULL COMMENT '采集端节点类型',
    `auth_type`        varchar(32)  NOT NULL DEFAULT 'HMAC-SM3' COMMENT '鉴权方式',
    `encrypted_secret` text         NOT NULL COMMENT '经平台加密保护的 AppSecret，不存明文',
    `ip_whitelist`     varchar(2048)         DEFAULT NULL COMMENT '允许的来源 IP 或网段，逗号分隔',
    `expire_time`      datetime              DEFAULT NULL COMMENT '凭证到期时间',
    `status`           varchar(32)  NOT NULL DEFAULT 'AUTHORIZED' COMMENT '授权状态：AUTHORIZED、REVOKED；到期由 expire_time 判定',
    `last_verify_time` datetime              DEFAULT NULL COMMENT '最近一次模拟验签时间',
    `remark`           varchar(512)          DEFAULT NULL COMMENT '备注',
    `create_time`      datetime     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time`      datetime     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    `deleted`          tinyint(1)   NOT NULL DEFAULT 0 COMMENT '逻辑删除标记',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_client_auth_app_id` (`app_id`),
    KEY `idx_client_auth_expiry` (`status`, `deleted`, `expire_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='采集端身份鉴权凭证';

CREATE TABLE `t_seatunnel_web_job_governance_ref`
(
    `id`               bigint      NOT NULL AUTO_INCREMENT COMMENT '任务引用ID',
    `job_type`         varchar(16) NOT NULL COMMENT '任务类型：BATCH 或 STREAMING',
    `job_id`           bigint      NOT NULL COMMENT '任务定义ID',
    `protocol_rule_id` bigint               DEFAULT NULL COMMENT '引用的协议规则ID',
    `protocol_version` varchar(32)          DEFAULT NULL COMMENT '任务绑定的协议版本',
    `security_key_id`  bigint               DEFAULT NULL COMMENT '引用的密钥记录ID',
    `client_auth_id`   bigint               DEFAULT NULL COMMENT '引用的采集端凭证ID',
    `update_time`      datetime    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_job_governance_ref_job` (`job_type`, `job_id`),
    KEY `idx_job_governance_ref_rule` (`protocol_rule_id`),
    KEY `idx_job_governance_ref_key` (`security_key_id`),
    KEY `idx_job_governance_ref_auth` (`client_auth_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='批量及实时引接任务的治理配置引用';

START TRANSACTION;

-- MinIO 与 Amazon S3 共用一个协议及版本；数据源仍按原有 MINIO 和 S3 类型区分。
INSERT INTO `t_seatunnel_web_protocol`
(`code`, `name`, `category`, `connector_name`, `db_type`, `transport_type`,
 `support_source`, `support_sink`, `default_version`, `built_in`, `params_json`)
VALUES
    ('DAMENG', '达梦 DM8', 'RELATIONAL', 'Jdbc', 'DAMENG', 'JDBC', 1, 1, 'v1.0', 1, NULL),
    ('KINGBASE', '人大金仓 KingbaseES', 'RELATIONAL', 'Jdbc', 'KINGBASE', 'JDBC', 1, 1, 'v1.0', 1, NULL),
    ('VASTBASE', '海量 Vastbase', 'RELATIONAL', 'Jdbc', 'VASTBASE', 'JDBC', 1, 1, 'v1.0', 1, NULL),
    ('ZEONEDB', 'ZeoneDB-D', 'RELATIONAL', 'Jdbc', 'ZEONEDB', 'JDBC', 1, 1, 'v1.0', 1, NULL),
    ('MYSQL', 'MySQL', 'RELATIONAL', 'Jdbc', 'MYSQL', 'JDBC', 1, 1, 'v1.0', 1, NULL),
    ('ORACLE', 'Oracle', 'RELATIONAL', 'Jdbc', 'ORACLE', 'JDBC', 1, 1, 'v1.0', 1, NULL),
    ('POSTGRE_SQL', 'PostgreSQL', 'RELATIONAL', 'Jdbc', 'POSTGRE_SQL', 'JDBC', 1, 1, 'v1.0', 1, NULL),
    ('JDBC', '通用 JDBC', 'RELATIONAL', 'Jdbc', 'JDBC', 'JDBC', 1, 1, 'v1.0', 1, NULL),
    ('MYSQL-CDC', 'MySQL-CDC', 'CDC', 'MySQL-CDC', 'MYSQL', 'BINLOG', 1, 0, 'v1.0', 1, NULL),
    ('POSTGRESQL-CDC', 'PostgreSQL-CDC', 'CDC', 'Postgres-CDC', 'POSTGRE_SQL', 'WAL', 1, 0, 'v1.0', 1, NULL),
    ('KAFKA', 'Kafka', 'MESSAGE_QUEUE', 'Kafka', 'KAFKA', 'TCP', 1, 1, 'v1.0', 1, NULL),
    ('HTTP', 'HTTP / API', 'API', 'Http', 'HTTP', 'HTTP', 1, 0, 'v1.0', 1, NULL),
    ('ELASTICSEARCH', 'Elasticsearch', 'OLAP', 'Elasticsearch', 'ELASTICSEARCH', 'HTTP', 1, 1, 'v1.0', 1, NULL),
    ('DORIS', 'Apache Doris', 'OLAP', 'Doris', 'DORIS', 'JDBC/HTTP', 1, 1, 'v1.0', 1, NULL),
    ('S3', 'S3（MinIO / Amazon S3）', 'FILE_TRANSFER', 'S3File', 'S3', 'S3', 1, 1, 'v1.0', 1,
     JSON_OBJECT('dataSourceTypes', JSON_ARRAY('MINIO', 'S3'))),
    ('FTP', 'FTP', 'FILE_TRANSFER', 'FtpFile', 'FTP', 'FTP', 1, 1, 'v1.0', 1, NULL),
    ('SFTP', 'SFTP', 'FILE_TRANSFER', 'SftpFile', 'SFTP', 'SFTP', 1, 1, 'v1.0', 1, NULL);

INSERT INTO `t_seatunnel_web_protocol_version` (`protocol_id`, `version`, `status`)
SELECT `id`, `default_version`, 'CURRENT'
FROM `t_seatunnel_web_protocol`
WHERE `built_in` = 1;

COMMIT;
