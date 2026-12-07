CREATE TABLE t_seatunnel_web_datapack_attachment (
    id BIGINT NOT NULL PRIMARY KEY,
    storage_key VARCHAR(1024) NOT NULL,
    storage_key_hash VARCHAR(64) NOT NULL,
    form_key VARCHAR(128) NOT NULL,
    record_uuid VARCHAR(128) NOT NULL,
    field_id VARCHAR(128) NOT NULL,
    file_name VARCHAR(512) NOT NULL,
    file_size BIGINT NOT NULL,
    content_type VARCHAR(255),
    bucket VARCHAR(255) NOT NULL,
    object_key VARCHAR(1024) NOT NULL,
    package_resource_id BIGINT,
    create_user_id INT,
    create_time DATETIME,
    update_time DATETIME,
    CONSTRAINT uk_datapack_attachment_storage_key UNIQUE (storage_key_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE INDEX idx_datapack_attachment_form_record ON t_seatunnel_web_datapack_attachment (form_key, record_uuid);
CREATE INDEX idx_datapack_attachment_record_uuid ON t_seatunnel_web_datapack_attachment (record_uuid);
