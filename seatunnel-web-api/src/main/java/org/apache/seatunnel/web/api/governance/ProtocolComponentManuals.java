package org.apache.seatunnel.web.api.governance;

import org.apache.seatunnel.web.spi.bean.vo.ConnectorParamMetaVO;

import java.util.List;

/** 非连接器手册按引擎配置键维护，不进入任务的连接器选择与兼容矩阵。 */
public final class ProtocolComponentManuals {
    private ProtocolComponentManuals() {}

    public record Component(String code, String name, String direction, String defaultVersion, List<String> modes) {}

    private static final List<Component> COMPONENTS = List.of(
            component("FIELDMAPPER", "FieldMapper 字段映射", "TRANSFORM"),
            component("SQL", "Sql SQL 转换", "TRANSFORM"),
            component("ENV", "Env 全局运行环境", "ENV"));

    static List<Component> components() {
        return COMPONENTS;
    }

    static ProtocolService.Document params(String code) {
        Component component = COMPONENTS.stream().filter(item -> item.code().equals(GovernanceSupport.upper(code)))
                .findFirst().orElseThrow(() -> GovernanceSupport.invalid("配置组件不存在"));
        return switch (component.code()) {
            case "ENV" -> new ProtocolService.Document(component.direction(), List.of(
                    param("job.mode", "enum", false, "BATCH", "STREAMING", "有限数据一次读完用 BATCH，持续接收数据用 STREAMING。"),
                    param("parallelism", "int", false, "1", "2", "任务默认并行度，连接器单独设置时优先使用连接器设置。"),
                    param("checkpoint.interval", "long", false, "跟随引擎", "30000", "两次保存任务进度之间的毫秒数。实时任务不填时沿用集群设置，批量任务不填可关闭检查点。"),
                    param("job.name", "string", false, "SeaTunnel_Job", "edge-log-ingest", "任务在引擎和监控页面显示的名称。"),
                    param("checkpoint.timeout", "long", false, "跟随引擎", "10000", "单次保存任务进度允许花费的最长时间，单位毫秒。")),
                    """
                    env {
                      job.name = "edge-log-ingest"
                      job.mode = "STREAMING"
                      parallelism = 2
                      checkpoint.interval = 30000
                      checkpoint.timeout = 10000
                    }
                    """);
            case "FIELDMAPPER" -> new ProtocolService.Document(component.direction(), List.of(
                    param("plugin_input", "string", true, null, "source_rows", "填写上游组件的 plugin_output。"),
                    param("plugin_output", "string", true, null, "mapped_rows", "为转换结果起名，供下游通过 plugin_input 引用。"),
                    param("field_mapper", "map", true, null, "{ old_name = new_name }", "把来源字段名映射为目标字段名。计算、类型转换或多个字段合并请使用 Sql。")),
                    """
                    transform {
                      FieldMapper {
                        plugin_input = "source_rows"
                        plugin_output = "mapped_rows"
                        field_mapper { old_name = new_name }
                      }
                    }
                    """);
            case "SQL" -> new ProtocolService.Document(component.direction(), List.of(
                    param("plugin_input", "string", true, null, "source_rows", "填写上游组件的 plugin_output，并在 SQL 中引用该名称。"),
                    param("plugin_output", "string", true, null, "filtered_rows", "为查询结果起名，供下游通过 plugin_input 引用。"),
                    param("query", "string", true, null, "SELECT id FROM source_rows WHERE id > 0", "使用 SELECT 选择字段、计算表达式或过滤记录。")),
                    """
                    transform {
                      Sql {
                        plugin_input = "source_rows"
                        plugin_output = "filtered_rows"
                        query = "SELECT id FROM source_rows WHERE id > 0"
                      }
                    }
                    """);
            default -> throw new IllegalStateException("缺少配置组件手册: " + component.code());
        };
    }

    private static Component component(String code, String name, String direction) {
        return new Component(code, name, direction, "3.0.0", List.of("批量", "实时"));
    }

    private static ConnectorParamMetaVO param(String name, String type, boolean required,
                                              String defaultValue, String example, String description) {
        var parameter = new ConnectorParamMetaVO();
        parameter.setParamName(name);
        parameter.setParamType(type);
        parameter.setRequiredFlag(required ? 1 : 0);
        parameter.setDefaultValue(defaultValue);
        parameter.setExampleValue(example);
        parameter.setParamDesc(description);
        return parameter;
    }
}
