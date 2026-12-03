CREATE TABLE t_seatunnel_web_cloud_edge_task (
id bigint NOT NULL AUTO_INCREMENT, name varchar(128) NOT NULL, client_id bigint NOT NULL,
sync_mode varchar(16) NOT NULL DEFAULT 'INCREMENTAL', port int NOT NULL, endpoint varchar(512) NOT NULL,
packet_mode varchar(16) NOT NULL DEFAULT 'PACKET', client_auth_id bigint NOT NULL, encryption_key_id bigint,
schema_json json, edge_options_json json, sink_datasource_id bigint NOT NULL, sink_type varchar(64) NOT NULL,
sink_config_json json NOT NULL, checkpoint_interval int NOT NULL DEFAULT 30, priority varchar(16) DEFAULT 'MEDIUM',
engine_job_id varchar(64), status varchar(32) NOT NULL DEFAULT 'CREATED',
create_user_id int NOT NULL, remark varchar(512), create_time datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
update_time datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, deleted tinyint NOT NULL DEFAULT 0,
PRIMARY KEY (id), active_port int GENERATED ALWAYS AS (IF(deleted=0,port,NULL)) STORED,
UNIQUE KEY uk_cloud_edge_port (client_id, active_port)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE t_seatunnel_web_edge_agent_config (
id bigint NOT NULL AUTO_INCREMENT, name varchar(128) NOT NULL, agent_id varchar(128) NOT NULL,
cloud_edge_task_id bigint, endpoint varchar(512), client_auth_id bigint, encryption_key_id bigint,
packet_mode varchar(16) NOT NULL DEFAULT 'PACKET', manual_connection tinyint NOT NULL DEFAULT 0,
delivery_guarantee varchar(16) NOT NULL DEFAULT 'BEST_EFFORT', input_id varchar(128) NOT NULL,
input_paths_json json NOT NULL, wal_sqlite_path varchar(512) DEFAULT 'data/wal.db', retry_options_json json,
create_user_id int NOT NULL, remark varchar(512), create_time datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
update_time datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, deleted tinyint NOT NULL DEFAULT 0,
PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE t_seatunnel_web_edge_agent_package (
id bigint NOT NULL AUTO_INCREMENT, name varchar(128) NOT NULL, version varchar(64) NOT NULL,
file_name varchar(255) NOT NULL, storage_path varchar(2048) NOT NULL, file_size bigint NOT NULL,
sha256 char(64) NOT NULL, active tinyint NOT NULL DEFAULT 1,
create_user_id int NOT NULL, remark varchar(512), create_time datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
update_time datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, deleted tinyint NOT NULL DEFAULT 0,
PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
