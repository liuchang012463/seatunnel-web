ALTER TABLE `t_seatunnel_web_alarm_record`
    ADD COLUMN `occurred_time` datetime DEFAULT NULL COMMENT '异常发生时间' AFTER `content`;
