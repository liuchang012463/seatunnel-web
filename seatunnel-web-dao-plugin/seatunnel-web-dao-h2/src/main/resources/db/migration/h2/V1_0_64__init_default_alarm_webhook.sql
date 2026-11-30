-- 初始化内置默认 Webhook 告警通道、默认任务失败告警规则及关联关系，确保开箱即用。
INSERT INTO `t_seatunnel_web_alarm_channel` (`id`, `name`, `channel_type`, `config_json`, `enabled`, `description`)
SELECT 1,
       '系统默认 Webhook 通道',
       'WEBHOOK',
       '{"url":"http://127.0.0.1:9527/api/v1/alarm/webhook/default","method":"POST","timeoutMs":"10000"}',
       1,
       '系统内置默认 Webhook 接收通道，可直接用于连通性测试或任务失败告警投递'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `t_seatunnel_web_alarm_channel` WHERE `id` = 1);

INSERT INTO `t_seatunnel_web_alarm_rule` (`id`, `name`, `target_jobs`, `trigger_statuses`, `excludes`, `severity`, `enabled`, `description`)
SELECT 1,
       '默认任务失败告警规则',
       NULL,
       'FAILED',
       NULL,
       'CRITICAL',
       1,
       '系统内置默认告警规则：任意在线任务运行失败时自动通过默认 Webhook 通道发送告警'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `t_seatunnel_web_alarm_rule` WHERE `id` = 1);

INSERT INTO `t_seatunnel_web_alarm_rule_channel` (`id`, `rule_id`, `channel_id`)
SELECT 1, 1, 1
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `t_seatunnel_web_alarm_rule_channel` WHERE `id` = 1)
  AND NOT EXISTS (SELECT 1 FROM `t_seatunnel_web_alarm_rule_channel` WHERE `rule_id` = 1 AND `channel_id` = 1);
