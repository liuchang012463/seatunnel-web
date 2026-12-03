package org.apache.seatunnel.web.api.governance;

import com.typesafe.config.ConfigFactory;
import org.apache.seatunnel.web.core.builder.sink.DataSourceSinkBuilder;
import org.apache.seatunnel.web.dao.entity.CloudEdgeTaskEntity;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.any;

class CloudEdgeHoconBuilderTest {
    @Test void sendsActualCredentialsOnlyForSubmissionAndForcesSingleStreamingParallelism() {
        var sink=mock(DataSourceSinkBuilder.class); var credentials=mock(ClientAuthService.class);
        when(sink.build(any())).thenReturn(ConfigFactory.parseString("url=\"jdbc:test\"\npassword=\"database-secret\""));
        when(credentials.transportToken(2L)).thenReturn("private-token"); when(credentials.transportSecret(3L)).thenReturn("private-aes-key");
        var row=new CloudEdgeTaskEntity(); row.setPort(9999); row.setEndpoint("worker:9999"); row.setPacketMode("PACKET");
        row.setClientAuthId(2L); row.setEncryptionKeyId(3L); row.setSinkType("MYSQL"); row.setSinkDatasourceId(4L);
        row.setSinkConfigJson("{\"targetTableName\":\"events\"}"); row.setCheckpointInterval(30);
        var builder=new CloudEdgeHoconBuilder(sink,credentials);
        String preview=builder.build(row,true); assertFalse(preview.contains("database-secret")); assertFalse(preview.contains("private-token"));
        verifyNoInteractions(credentials);
        var actual=ConfigFactory.parseString(builder.build(row,false));
        assertEquals("STREAMING",actual.getString("env.job.mode")); assertEquals(1,actual.getInt("env.parallelism"));
        assertEquals("private-token",actual.getString("source.EdgeSocket.token")); assertEquals("private-aes-key",actual.getString("source.EdgeSocket.secret_key"));
    }
    @Test void rejectsRawEncryptionAndInvalidEndpoints() {
        assertThrows(RuntimeException.class,() -> CloudEdgeTaskService.validateSecurity("RAW",1L));
        assertThrows(RuntimeException.class,() -> CloudEdgeTaskService.validateEndpoint("http://master:9999"));
        assertThrows(RuntimeException.class,() -> CloudEdgeTaskService.validateEndpoint("worker:99999"));
        assertDoesNotThrow(() -> CloudEdgeTaskService.validateEndpoint("[2001:db8::1]:9999"));
    }
    @Test void structuredAgentPayloadIsDecodedAndOnlyBusinessColumnsReachTheSink() {
        var sinks = mock(DataSourceSinkBuilder.class);
        when(sinks.build(any())).thenReturn(ConfigFactory.empty());
        var task = new CloudEdgeTaskEntity();
        task.setPort(9999); task.setEndpoint("worker:9999"); task.setPacketMode("PACKET");
        task.setClientAuthId(1L); task.setSinkType("MYSQL"); task.setSinkDatasourceId(1L);
        task.setSinkConfigJson("{}"); task.setCheckpointInterval(30);
        task.setSchemaJson("{\"fields\":{\"user_id\":\"BIGINT\",\"event\":\"STRING\",\"payload\":\"STRING\"}}");
        var config = ConfigFactory.parseString(new CloudEdgeHoconBuilder(sinks, mock(ClientAuthService.class)).build(task, true));
        assertEquals(Map.of("payload", "STRING"), config.getObject("source.EdgeSocket.schema.fields").unwrapped());
        assertEquals("edge_agent_events", config.getString("transform.JsonPath.plugin_input"));
        var columns = config.getConfigList("transform.JsonPath.columns");
        assertEquals(3, columns.size());
        var projection = config.getConfig("transform.FieldMapper.field_mapper");
        for (var column : columns) {
            assertEquals("payload", column.getString("src_field"));
            String name = projection.getString(column.getString("dest_field"));
            assertEquals("$['" + name + "']", column.getString("path"));
            assertEquals(name.equals("user_id") ? "bigint" : "string", column.getString("dest_type"));
            assertNotEquals("payload", column.getString("dest_field"));
        }
        assertEquals("edge_decoded_events", config.getString("transform.FieldMapper.plugin_input"));
        assertEquals("edge_business_events", config.getString("sink.Jdbc.plugin_input"));
    }
    @Test void allAdvertisedTargetsResolveToARegisteredSinkBuilder() {
        for (String type : new String[] {"MYSQL", "POSTGRE_SQL", "ZEONEDB", "VASTBASE", "DAMENG", "KINGBASE", "ORACLE", "JDBC", "KAFKA", "DORIS", "ELASTICSEARCH"}) {
            assertTrue(org.apache.seatunnel.plugin.datasource.api.hocon.DataSourceHoconBuilderFactory
                    .getBuilder(CloudEdgeHoconBuilder.sinkPlugin(type)).supportsSink(), type);
        }
    }
    @Test void dorisKeylessTemplateAndDisabledCreateRespectTheSinkContract() {
        var sinks=mock(DataSourceSinkBuilder.class); when(sinks.build(any())).thenReturn(ConfigFactory.empty());
        var row=new CloudEdgeTaskEntity(); row.setPort(9999); row.setEndpoint("worker:9999"); row.setPacketMode("PACKET");
        row.setClientAuthId(1L); row.setSinkType("DORIS"); row.setSinkDatasourceId(1L); row.setCheckpointInterval(30);
        row.setSinkConfigJson("{\"targetTableName\":\"events\",\"autoCreateTable\":false}");
        var config=ConfigFactory.parseString(new CloudEdgeHoconBuilder(sinks,mock(ClientAuthService.class)).build(row,true));
        var input=org.mockito.ArgumentCaptor.forClass(com.typesafe.config.Config.class); verify(sinks).build(input.capture());
        assertEquals("ERROR_WHEN_SCHEMA_NOT_EXIST",input.getValue().getString("schema_save_mode"));
        String template=config.getString("sink.Doris.save_mode_create_template");
        assertTrue(template.contains("enable_duplicate_without_keys_by_default")); assertTrue(template.contains("DISTRIBUTED BY RANDOM"));
        assertFalse(template.contains("DUPLICATE KEY"));
    }
}
