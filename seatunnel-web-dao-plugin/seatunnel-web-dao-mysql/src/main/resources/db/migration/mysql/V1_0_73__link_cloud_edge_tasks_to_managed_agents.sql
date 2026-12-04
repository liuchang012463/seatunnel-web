ALTER TABLE t_seatunnel_web_edge_agent_config
    ADD COLUMN client_id BIGINT NULL,
    ADD COLUMN port INT NULL,
    ADD COLUMN active_port INT GENERATED ALWAYS AS (IF(deleted = 0, port, NULL)) STORED,
    ADD UNIQUE KEY uk_edge_agent_active_port (client_id, active_port);

ALTER TABLE t_seatunnel_web_cloud_edge_task
    ADD COLUMN edge_agent_config_id BIGINT NULL,
    ADD CONSTRAINT fk_cloud_edge_agent_config FOREIGN KEY (edge_agent_config_id)
        REFERENCES t_seatunnel_web_edge_agent_config (id);
