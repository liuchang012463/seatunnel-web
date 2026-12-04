ALTER TABLE t_seatunnel_web_edge_agent_config
    ADD COLUMN read_from_beginning TINYINT(1) NOT NULL DEFAULT 0 COMMENT '无已保存读取进度时，是否从文件开头采集';
