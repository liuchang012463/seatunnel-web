package org.apache.seatunnel.web.api.governance;

import com.typesafe.config.*;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.api.utils.HoconSensitiveMaskUtil;
import org.apache.seatunnel.web.core.builder.sink.DataSourceSinkBuilder;
import org.apache.seatunnel.web.dao.entity.CloudEdgeTaskEntity;
import org.springframework.stereotype.Component;
import java.util.*;

/** 凭据只在提交请求期间解密，预览与持久化日志统一脱敏。 */
@Component
@RequiredArgsConstructor
public class CloudEdgeHoconBuilder {
    private final DataSourceSinkBuilder sinks;
    private final ClientAuthService credentials;
    private static final ConfigRenderOptions RENDER = ConfigRenderOptions.defaults().setJson(false)
            .setOriginComments(false).setComments(false);

    public String build(CloudEdgeTaskEntity task, boolean preview) {
        Map<String, Object> source = new LinkedHashMap<>();
        source.put("port", task.getPort()); source.put("endpoint", task.getEndpoint());
        source.put("auth_type", "TOKEN"); source.put("packet_mode", task.getPacketMode());
        source.put("token", preview ? "******" : credentials.transportToken(task.getClientAuthId()));
        if (task.getEncryptionKeyId() != null) {
            source.put("secret_key", preview ? "******" : credentials.transportSecret(task.getEncryptionKeyId()));
        }
        boolean structured = task.getSchemaJson() != null && !task.getSchemaJson().isBlank();
        if (structured) {
            // 官方 file/line Agent 将原始日志放入 payload；业务字段在下游解析，不能从外层事件直接取值。
            source.put("schema", Map.of("fields", Map.of("payload", "STRING")));
            source.put("plugin_output", "edge_agent_events");
        }
        Config edge = ConfigFactory.parseMap(source);
        if (task.getEdgeOptionsJson() != null && !task.getEdgeOptionsJson().isBlank()) {
            edge = edge.withFallback(ConfigFactory.parseString(task.getEdgeOptionsJson()));
        }
        Map<String, Object> node = new HashMap<>(ConfigFactory.parseString(task.getSinkConfigJson()).root().unwrapped());
        String connector = switch (task.getSinkType()) {
            case "KAFKA" -> "Kafka"; case "DORIS" -> "Doris"; case "ELASTICSEARCH" -> "Elasticsearch";
            default -> "Jdbc";
        };
        node.put("dataSourceId", task.getSinkDatasourceId()); node.put("dbType", task.getSinkType());
        String builderPlugin = sinkPlugin(task.getSinkType());
        node.put("pluginName", builderPlugin); node.put("connectorType", connector);
        // 默认单列文本无主键，按追加写入处理，避免自动生成无效主键。
        node.putIfAbsent("autoCreateTable", true); node.putIfAbsent("writeMode", "APPEND");
        if ("DORIS".equals(task.getSinkType())) {
            boolean create = Boolean.parseBoolean(String.valueOf(node.get("autoCreateTable")));
            node.put("schema_save_mode", create ? "CREATE_SCHEMA_WHEN_NOT_EXIST" : "ERROR_WHEN_SCHEMA_NOT_EXIST");
            node.put("data_save_mode", "APPEND_DATA");
        }
        Config sink = sinks.build(ConfigFactory.parseMap(node));
        if ("DORIS".equals(task.getSinkType()) && !node.containsKey("primaryKeys") && !node.containsKey("primary_keys")) {
            sink = sink.withValue("save_mode_create_template", ConfigValueFactory.fromAnyRef(
                    "CREATE TABLE IF NOT EXISTS `${database}`.`${table}` (${rowtype_fields}) ENGINE=OLAP DISTRIBUTED BY RANDOM BUCKETS 1 PROPERTIES (\"enable_duplicate_without_keys_by_default\" = \"true\", \"replication_num\" = \"1\")"));
        }
        Map<String, Object> env = new LinkedHashMap<>();
        env.put("job.mode", "STREAMING"); env.put("parallelism", 1);
        env.put("checkpoint.interval", task.getCheckpointInterval() * 1000L);
        // 由结构化 Config 一次渲染；独立 root.render() 省略花括号，不能拼接块名前缀。
        Config complete = ConfigFactory.empty()
                .withValue("env", ConfigFactory.parseMap(env).root())
                .withValue("source.EdgeSocket", edge.root())
                .withValue("sink." + connector, sink.root());
        if (structured) {
            List<Map<String, Object>> columns = new ArrayList<>();
            Map<String, String> projection = new LinkedHashMap<>();
            ConfigFactory.parseString(task.getSchemaJson()).getObject("fields").forEach((name, type) -> {
                // 中间字段避免业务字段名 payload 与 Agent 外层字段冲突。
                String decoded = "__edge_field_" + columns.size();
                columns.add(Map.of("src_field", "payload", "path", "$['" + name + "']",
                        "dest_field", decoded, "dest_type", String.valueOf(type.unwrapped()).toLowerCase(Locale.ROOT)));
                projection.put(decoded, name);
            });
            complete = complete
                    .withValue("transform.JsonPath", ConfigFactory.parseMap(Map.of(
                            "plugin_input", "edge_agent_events", "plugin_output", "edge_decoded_events", "columns", columns)).root())
                    .withValue("transform.FieldMapper", ConfigFactory.parseMap(Map.of(
                            "plugin_input", "edge_decoded_events", "plugin_output", "edge_business_events", "field_mapper", projection)).root())
                    .withValue("sink." + connector + ".plugin_input", ConfigValueFactory.fromAnyRef("edge_business_events"));
        }
        String hocon = complete.root().render(RENDER);
        return preview ? HoconSensitiveMaskUtil.maskSensitiveInfo(hocon) : hocon;
    }
    static String sinkPlugin(String type) {
        return switch (type) {
            case "KAFKA", "DORIS", "ELASTICSEARCH" -> type;
            case "POSTGRE_SQL", "ZEONEDB" -> "JDBC-POSTGRESQL";
            default -> "JDBC-" + type;
        };
    }
}
