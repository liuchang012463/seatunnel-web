-- 补全 CDC 的条件必填选择项，并修正 JDBC 多表读取示例结构。
INSERT INTO t_seatunnel_web_connector_param_meta
(type,connector_name,connector_type,param_name,hocon_param_name,param_desc,param_type,required_flag,example_value,param_context,remark,deleted)
VALUES
('connector','MySQL-CDC','source','table-names','table-names','采集表名列表；与 table-pattern 至少配置一项。','array',0,'["demo.events"]','{}','SeaTunnel 3.0.0',0),
('connector','MySQL-CDC','source','table-pattern','table-pattern','采集表名正则；与 table-names 至少配置一项。','string',0,'demo\\..*','{}','SeaTunnel 3.0.0',0),
('connector','Postgres-CDC','source','table-names','table-names','采集表名列表，格式为 database.schema.table。','array',1,'["demo.public.events"]','{}','SeaTunnel 3.0.0',0)
ON DUPLICATE KEY UPDATE hocon_param_name=VALUES(hocon_param_name),param_desc=VALUES(param_desc),example_value=VALUES(example_value);
UPDATE t_seatunnel_web_connector_param_meta SET example_value='[{table_path="demo.public.events"}]',param_desc='JDBC 多表读取配置列表，每项包含 table_path，可配置 query 与分片参数。'
WHERE connector_name='Jdbc' AND connector_type='source' AND COALESCE(hocon_param_name,param_name)='table_list';
