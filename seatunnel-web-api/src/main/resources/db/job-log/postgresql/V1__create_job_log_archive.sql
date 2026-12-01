CREATE TABLE t_job_log_archive (
    job_mode VARCHAR(16) NOT NULL,
    instance_id BIGINT NOT NULL,
    log_size BIGINT NOT NULL DEFAULT 0,
    engine_bytes BIGINT NOT NULL DEFAULT 0,
    engine_hash VARCHAR(64) NOT NULL DEFAULT '',
    engine_terminal BOOLEAN NOT NULL DEFAULT FALSE,
    engine_attempt_at BIGINT NOT NULL DEFAULT 0,
    engine_claim VARCHAR(36),
    PRIMARY KEY (job_mode, instance_id)
);

CREATE TABLE t_job_log_chunk (
    job_mode VARCHAR(16) NOT NULL,
    instance_id BIGINT NOT NULL,
    byte_offset BIGINT NOT NULL,
    payload BYTEA NOT NULL,
    PRIMARY KEY (job_mode, instance_id, byte_offset),
    FOREIGN KEY (job_mode, instance_id) REFERENCES t_job_log_archive (job_mode, instance_id) ON DELETE CASCADE
);
