package org.apache.seatunnel.web.core.job.handler.single;

import org.apache.seatunnel.web.common.enums.TaskExecutionMode;
import org.apache.seatunnel.web.spi.bean.dto.batch.BatchGuideSingleIncrementalJobSaveCommand;
import org.apache.seatunnel.web.spi.bean.dto.config.JobScheduleConfig;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.mock;

class GuideSingleJobDefinitionHandlerIncrementalTest {

    private GuideSingleJobDefinitionHandler handler;

    @BeforeEach
    void setUp() {
        GuideSingleWorkflowValidator validator = mock(GuideSingleWorkflowValidator.class);
        doNothing().when(validator).validate(any());
        handler = new GuideSingleJobDefinitionHandler(
                validator,
                mock(GuideSingleWorkflowAnalyzer.class),
                mock(GuideSingleHoconBuildService.class)
        );
    }

    @Test
    void acceptsTemporalSourceFieldAndUpsertTarget() {
        BatchGuideSingleIncrementalJobSaveCommand command = validCommand("DATETIME");

        assertDoesNotThrow(() -> handler.validate(command));
    }

    @Test
    void acceptsHttpSourceWithResponseTimeField() {
        BatchGuideSingleIncrementalJobSaveCommand command = validHttpCommand(
                "{\"status\":\"active\"}");

        assertDoesNotThrow(() -> handler.validate(command));
    }

    @Test
    void acceptsHttpIncrementalWithUserProvidedTextBody() {
        BatchGuideSingleIncrementalJobSaveCommand command = validHttpCommand("status=active");

        assertDoesNotThrow(() -> handler.validate(command));
    }

    @Test
    void acceptsHttpIncrementalAppendWithoutPrimaryKey() {
        BatchGuideSingleIncrementalJobSaveCommand command = validHttpCommand(
                "{\"status\":\"active\"}");
        List<Map<String, Object>> nodes = (List<Map<String, Object>>) command.getWorkflow().get("nodes");
        Map<String, Object> sinkData = (Map<String, Object>) nodes.get(1).get("data");
        Map<String, Object> sinkConfig = (Map<String, Object>) sinkData.get("config");
        sinkConfig.put("writeMode", "append");
        sinkConfig.remove("primaryKey");

        assertDoesNotThrow(() -> handler.validate(command));
    }

    @Test
    void rejectsHttpAppendToNonJdbcTarget() {
        BatchGuideSingleIncrementalJobSaveCommand command = validHttpCommand(
                "{\"status\":\"active\"}");
        List<Map<String, Object>> nodes = (List<Map<String, Object>>) command.getWorkflow().get("nodes");
        Map<String, Object> sinkData = (Map<String, Object>) nodes.get(1).get("data");
        Map<String, Object> sinkConfig = (Map<String, Object>) sinkData.get("config");
        sinkConfig.put("dbType", "KAFKA");
        sinkConfig.put("writeMode", "append");
        sinkConfig.remove("primaryKey");

        IllegalArgumentException error = assertThrows(
                IllegalArgumentException.class,
                () -> handler.validate(command)
        );
        assertTrue(error.getMessage().contains("JDBC 目标"));
    }

    @Test
    void rejectsHttpUpsertWithoutPrimaryKey() {
        BatchGuideSingleIncrementalJobSaveCommand command = validHttpCommand(
                "{\"status\":\"active\"}");
        List<Map<String, Object>> nodes = (List<Map<String, Object>>) command.getWorkflow().get("nodes");
        Map<String, Object> sinkData = (Map<String, Object>) nodes.get(1).get("data");
        Map<String, Object> sinkConfig = (Map<String, Object>) sinkData.get("config");
        sinkConfig.remove("primaryKey");

        IllegalArgumentException error = assertThrows(
                IllegalArgumentException.class,
                () -> handler.validate(command)
        );
        assertTrue(error.getMessage().contains("Upsert"));
    }

    @Test
    void acceptsHttpTimeFormatWithFractionalSeconds() {
        BatchGuideSingleIncrementalJobSaveCommand command = validHttpCommand(
                "{\"status\":\"active\"}");
        Map<String, Object> sourceConfig = sourceConfig(command);
        Map<String, Object> incremental = new java.util.HashMap<>(
                (Map<String, Object>) sourceConfig.get("incrementalConfig"));
        incremental.put("timeFormat", "yyyy-MM-dd'T'HH:mm:ss.SSSSSS");
        sourceConfig.put("incrementalConfig", incremental);

        assertDoesNotThrow(() -> handler.validate(command));
    }

    @Test
    void rejectsAnExplicitlyClearedHttpTimeFormatButKeepsTheLegacyDefaultWhenMissing() {
        var command = validHttpCommand("{\"status\":\"active\"}");
        var source = sourceConfig(command);
        var incremental = new java.util.HashMap<>((Map<String, Object>) source.get("incrementalConfig"));
        source.put("incrementalConfig", incremental);
        incremental.put("timeFormat", "  ");
        var error = assertThrows(IllegalArgumentException.class, () -> handler.validate(command));
        assertTrue(error.getMessage().contains("请填写 HTTP 增量时间格式"));
        incremental.remove("timeFormat");
        assertDoesNotThrow(() -> handler.validate(command));
    }

    @Test
    void rejectsHttpTimeFormatThatNeedsATimeZoneOffset() {
        BatchGuideSingleIncrementalJobSaveCommand command = validHttpCommand(
                "{\"status\":\"active\"}");
        Map<String, Object> sourceConfig = sourceConfig(command);
        Map<String, Object> incremental = new java.util.HashMap<>(
                (Map<String, Object>) sourceConfig.get("incrementalConfig"));
        incremental.put("timeFormat", "yyyy-MM-dd'T'HH:mm:ssXXX");
        sourceConfig.put("incrementalConfig", incremental);

        IllegalArgumentException error = assertThrows(
                IllegalArgumentException.class,
                () -> handler.validate(command)
        );
        assertTrue(error.getMessage().contains("时间格式不合法"));
    }

    @Test
    void acceptsHttpIncrementalWithoutResponseTimeField() {
        BatchGuideSingleIncrementalJobSaveCommand command = validHttpCommand(
                "{\"status\":\"active\"}");
        Map<String, Object> sourceConfig = sourceConfig(command);
        Map<String, Object> incremental = new java.util.HashMap<>(
                (Map<String, Object>) sourceConfig.get("incrementalConfig"));
        incremental.put("fieldName", "");
        sourceConfig.put("incrementalConfig", incremental);

        assertDoesNotThrow(() -> handler.validate(command));
    }

    @Test
    void acceptsHttpTextIncrementalWithoutResponseTimeField() {
        BatchGuideSingleIncrementalJobSaveCommand command = validHttpCommand("status=active");
        Map<String, Object> sourceConfig = sourceConfig(command);
        sourceConfig.put("format", "text");
        sourceConfig.remove("schema");
        sourceConfig.remove("contentField");
        Map<String, Object> incremental = new java.util.HashMap<>(
                (Map<String, Object>) sourceConfig.get("incrementalConfig"));
        incremental.put("fieldName", "");
        sourceConfig.put("incrementalConfig", incremental);

        assertDoesNotThrow(() -> handler.validate(command));
    }

    @Test
    void rejectsHttpIncrementalWithNonTemporalResponseTimeField() {
        BatchGuideSingleIncrementalJobSaveCommand command = validHttpCommand(
                "{\"status\":\"active\"}");
        Map<String, Object> sourceConfig = sourceConfig(command);
        sourceConfig.put("schema", Map.of("fields", Map.of(
                "id", "bigint",
                "event_time", "string")));

        IllegalArgumentException error = assertThrows(
                IllegalArgumentException.class,
                () -> handler.validate(command)
        );
        assertTrue(error.getMessage().contains("DATE、TIME 或 TIMESTAMP"));
    }

    @Test
    void rejectsNonTemporalSourceField() {
        BatchGuideSingleIncrementalJobSaveCommand command = validCommand("BIGINT");

        IllegalArgumentException error = assertThrows(
                IllegalArgumentException.class,
                () -> handler.validate(command)
        );
        assertTrue(error.getMessage().contains("时间类型"));
    }

    @Test
    void rejectsNonUpsertTarget() {
        BatchGuideSingleIncrementalJobSaveCommand command = validCommand("TIMESTAMP");
        List<Map<String, Object>> nodes = (List<Map<String, Object>>) command.getWorkflow().get("nodes");
        Map<String, Object> sinkData = (Map<String, Object>) nodes.get(1).get("data");
        Map<String, Object> sinkConfig = (Map<String, Object>) sinkData.get("config");
        sinkConfig.put("writeMode", "append");

        IllegalArgumentException error = assertThrows(
                IllegalArgumentException.class,
                () -> handler.validate(command)
        );
        assertTrue(error.getMessage().contains("Upsert"));
    }

    @Test
    void rejectsMissingCanonicalField() {
        BatchGuideSingleIncrementalJobSaveCommand command = validCommand("TIMESTAMP");
        Map<String, Object> sourceConfig = sourceConfig(command);
        Map<String, Object> incremental = new java.util.HashMap<>(
                (Map<String, Object>) sourceConfig.get("incrementalConfig"));
        incremental.put("fieldName", "");
        sourceConfig.put("incrementalConfig", incremental);

        IllegalArgumentException error = assertThrows(
                IllegalArgumentException.class,
                () -> handler.validate(command)
        );
        assertTrue(error.getMessage().contains("请选择增量识别字段"));
    }

    @Test
    void rejectsInvalidCanonicalStartDate() {
        BatchGuideSingleIncrementalJobSaveCommand command = validCommand("TIMESTAMP");
        Map<String, Object> sourceConfig = sourceConfig(command);
        Map<String, Object> incremental = new java.util.HashMap<>(
                (Map<String, Object>) sourceConfig.get("incrementalConfig"));
        incremental.put("startValue", "2024-02-30 00:00:00");
        sourceConfig.put("incrementalConfig", incremental);

        IllegalArgumentException error = assertThrows(
                IllegalArgumentException.class,
                () -> handler.validate(command)
        );
        assertTrue(error.getMessage().contains("格式必须是"));
    }

    @Test
    void rejectsManualExecutionMode() {
        BatchGuideSingleIncrementalJobSaveCommand command = validCommand("TIMESTAMP");
        command.getSchedule().setExecutionMode(TaskExecutionMode.MANUAL);
        command.getSchedule().setCronExpression(null);

        IllegalArgumentException error = assertThrows(
                IllegalArgumentException.class,
                () -> handler.validate(command)
        );
        assertTrue(error.getMessage().contains("自动调度"));
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> sourceConfig(BatchGuideSingleIncrementalJobSaveCommand command) {
        List<Map<String, Object>> nodes =
                (List<Map<String, Object>>) command.getWorkflow().get("nodes");
        Map<String, Object> sourceData = (Map<String, Object>) nodes.get(0).get("data");
        return (Map<String, Object>) sourceData.get("config");
    }

    private BatchGuideSingleIncrementalJobSaveCommand validCommand(String fieldType) {
        Map<String, Object> sourceConfig = new java.util.HashMap<>(Map.of(
                "dbType", "MYSQL",
                "dataSourceId", "1",
                "table", "orders",
                "incrementalConfig", Map.of(
                        "enabled", true,
                        "fieldName", "update_time",
                        "startValue", "2024-01-01 00:00:00"
                )
        ));
        Map<String, Object> sourceData = new java.util.HashMap<>(Map.of(
                "nodeType", "source",
                "config", sourceConfig,
                "meta", Map.of(
                        "outputSchema", List.of(Map.of(
                                "originFieldName", "update_time",
                                "type", fieldType
                        ))
                )
        ));
        Map<String, Object> sinkConfig = new java.util.HashMap<>(Map.of(
                "dbType", "MYSQL",
                "dataSourceId", "2",
                "table", "orders",
                "writeMode", "upsert",
                "primaryKey", "id"
        ));
        Map<String, Object> sinkData = Map.of("nodeType", "sink", "config", sinkConfig);

        BatchGuideSingleIncrementalJobSaveCommand command =
                new BatchGuideSingleIncrementalJobSaveCommand();
        command.setWorkflow(new java.util.HashMap<>(Map.of(
                "nodes", List.of(
                        Map.of("id", "source", "data", sourceData),
                        Map.of("id", "sink", "data", sinkData)
                ),
                "edges", List.of(Map.of("source", "source", "target", "sink"))
        )));
        JobScheduleConfig schedule = new JobScheduleConfig();
        schedule.setExecutionMode(TaskExecutionMode.AUTO);
        schedule.setCronExpression("0 0/5 * * * ?");
        schedule.setScheduleType("minute");
        schedule.setMinuteValue(Map.of("intervalMinute", 5));
        command.setSchedule(schedule);
        return command;
    }

    private BatchGuideSingleIncrementalJobSaveCommand validHttpCommand(String body) {
        Map<String, Object> sourceConfig = new java.util.HashMap<>(Map.of(
                "dbType", "HTTP",
                "dataSourceId", "1",
                "path", "/omext/mock/seatunnel-http",
                "method", "POST",
                "body", body,
                "format", "json",
                "contentField", "$.data.*",
                "schema", Map.of("fields", Map.of(
                        "id", "bigint",
                        "event_time", "timestamp")),
                "incrementalConfig", Map.of(
                        "enabled", true,
                        "fieldName", "event_time",
                        "timeFormat", "yyyy-MM-dd HH:mm:ss")
        ));
        Map<String, Object> sourceData = Map.of(
                "nodeType", "source",
                "config", sourceConfig,
                "meta", Map.of("outputSchema", List.of())
        );
        Map<String, Object> sinkConfig = new java.util.HashMap<>(Map.of(
                "dbType", "MYSQL",
                "dataSourceId", "2",
                "table", "orders",
                "writeMode", "upsert",
                "primaryKey", "id"
        ));
        Map<String, Object> sinkData = Map.of("nodeType", "sink", "config", sinkConfig);

        BatchGuideSingleIncrementalJobSaveCommand command =
                new BatchGuideSingleIncrementalJobSaveCommand();
        command.setWorkflow(new java.util.HashMap<>(Map.of(
                "nodes", List.of(
                        Map.of("id", "source", "data", sourceData),
                        Map.of("id", "sink", "data", sinkData)
                ),
                "edges", List.of(Map.of("source", "source", "target", "sink"))
        )));
        JobScheduleConfig schedule = new JobScheduleConfig();
        schedule.setExecutionMode(TaskExecutionMode.AUTO);
        schedule.setCronExpression("0 0/5 * * * ?");
        schedule.setScheduleType("minute");
        schedule.setMinuteValue(Map.of("intervalMinute", 5));
        command.setSchedule(schedule);
        return command;
    }
}
