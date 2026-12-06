package org.apache.seatunnel.web.api.metadata.adapter;

import com.fasterxml.jackson.databind.JsonNode;
import org.apache.seatunnel.web.dao.entity.DataSource;
import org.apache.seatunnel.web.spi.enums.DbType;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class MetadataConnectorRegistryTest {

    private final MetadataConnectorRegistry registry = new MetadataConnectorRegistry(List.of(
            new MysqlMetadataConnectorAdapter(),
            new PostgresMetadataConnectorAdapter(),
            new DorisMetadataConnectorAdapter(),
            new OracleMetadataConnectorAdapter(),
            new DamengMetadataConnectorAdapter(),
            new KingbaseMetadataConnectorAdapter(),
            new VastbaseMetadataConnectorAdapter(),
            new JdbcMetadataConnectorAdapter()));

    @Test
    void buildsFixed11210MysqlRequestWithExplicitMetadataDefaults() {
        DataSource dataSource = source(7L, DbType.MYSQL,
                "{\"url\":\"jdbc:mysql://db.example:3307/orders\",\"user\":\"reader\",\"password\":\"secret\"}");

        MetadataConnectorAdapter adapter = registry.require(dataSource.getDbType());
        JsonNode service = adapter.databaseServiceRequest(dataSource, "st_ds_7");
        JsonNode pipeline = adapter.metadataPipelineRequest("st_ds_7_metadata", "uuid-1", "st_ds_7");
        JsonNode scheduledPipeline = adapter.metadataPipelineRequest(
                dataSource, "st_ds_7_metadata", "uuid-1", "st_ds_7");
        JsonNode profilerPipeline = adapter.profilerPipelineRequest(
                "st_ds_7_profiler", "uuid-1", "st_ds_7");
        JsonNode samplePipeline = adapter.autoClassificationPipelineRequest(
                "st_ds_7_auto_classification", "uuid-1", "st_ds_7");

        assertEquals("Mysql", service.at("/connection/config/type").asText());
        assertEquals("db.example:3307", service.at("/connection/config/hostPort").asText());
        assertEquals("orders", service.at("/connection/config/databaseName").asText());
        assertEquals("secret", service.at("/connection/config/authType/password").asText());
        assertEquals(true, pipeline.at("/sourceConfig/config/markDeletedTables").asBoolean());
        assertEquals(true, pipeline.at("/sourceConfig/config/markDeletedSchemas").asBoolean());
        assertEquals(true, pipeline.at("/sourceConfig/config/markDeletedDatabases").asBoolean());
        assertEquals(false, pipeline.at("/sourceConfig/config/includeViews").asBoolean());
        assertEquals(1, pipeline.at("/airflowConfig/maxActiveRuns").asInt());
        assertEquals(false, scheduledPipeline.at("/airflowConfig/pausePipeline").asBoolean());
        assertEquals("0 */2 * * *", scheduledPipeline.at("/airflowConfig/scheduleInterval").asText());
        assertEquals("0 */2 * * *", pipeline.at("/airflowConfig/scheduleInterval").asText());
        String profileSchedule = profilerPipeline.at("/airflowConfig/scheduleInterval").asText();
        String sampleSchedule = samplePipeline.at("/airflowConfig/scheduleInterval").asText();
        assertTrue(profileSchedule.matches("[1-5]?5 1 \\* \\* \\*"));
        assertEquals(profileSchedule.replace(" 1 ", " 0 "), sampleSchedule);
    }

    @Test
    void supportsPostgresDorisAndCustomDatabaseExtensions() {
        assertEquals("Postgres", registry.require(DbType.POSTGRE_SQL).openMetadataServiceType());
        assertEquals("Doris", registry.require(DbType.DORIS).openMetadataServiceType());
        assertEquals("CustomDatabase", registry.require(DbType.DAMENG).openMetadataServiceType());
        assertEquals("CustomDatabase", registry.require(DbType.KINGBASE).openMetadataServiceType());
        assertEquals("CustomDatabase", registry.require(DbType.VASTBASE).openMetadataServiceType());
    }

    @Test
    void buildsFixed11210OracleServiceNameRequest() {
        DataSource dataSource = source(8L, DbType.ORACLE,
                "{\"url\":\"jdbc:oracle:thin:@//oracle.example:1521/FREEPDB1\","
                        + "\"user\":\"oracle_app\",\"password\":\"secret\","
                        + "\"connectType\":\"ORACLE_SERVICE_NAME\"}");

        JsonNode service = registry.require(DbType.ORACLE)
                .databaseServiceRequest(dataSource, "st_ds_8");

        assertEquals("Oracle", service.at("/connection/config/type").asText());
        assertEquals("oracle+cx_oracle", service.at("/connection/config/scheme").asText());
        assertEquals("oracle.example:1521", service.at("/connection/config/hostPort").asText());
        assertEquals("FREEPDB1", service.at("/connection/config/oracleConnectionType/oracleServiceName").asText());
        assertEquals("/instantclient", service.at("/connection/config/instantClientDirectory").asText());
        assertEquals(true, service.at("/connection/config/supportsProfiler").asBoolean());
    }

    @Test
    void decodesStoredOraclePasswordForTheOpenMetadataConnector() {
        String property = "seatunnel.web.datasource.master-key";
        String previous = System.getProperty(property);
        try {
            System.setProperty(property, "test-master-key");
            String stored = org.apache.seatunnel.plugin.datasource.api.utils.PasswordUtils.encodePassword("reader-secret");
            DataSource source = source(8L, DbType.ORACLE, """
                    {"url":"jdbc:oracle:thin:@//oracle.example:1521/FREEPDB1","user":"reader","password":"%s"}
                    """.formatted(stored));

            assertEquals("reader-secret", registry.require(DbType.ORACLE)
                    .databaseServiceRequest(source, "st_ds_8").at("/connection/config/password").asText());
        } finally {
            if (previous == null) System.clearProperty(property);
            else System.setProperty(property, previous);
        }
    }

    @Test
    void convertsHistoricalPostgresJdbcRow() {
        DataSource dataSource = source(9L, DbType.JDBC,
                "{\"url\":\"jdbc:postgresql://db.example:5432/orders\","
                        + "\"user\":\"reader\",\"password\":\"secret\"}");
        JsonNode service = registry.require(DbType.JDBC)
                .databaseServiceRequest(dataSource, "st_ds_9");
        assertEquals("Postgres", service.at("/serviceType").asText());
        assertEquals("orders", service.at("/connection/config/database").asText());
    }

    @Test
    void emitsVerifiedCustomDatabaseConnectionForKingbase() {
        DataSource dataSource = source(10L, DbType.KINGBASE,
                "{\"url\":\"jdbc:kingbase8://192.168.100.91:54321/kingbase\","
                        + "\"user\":\"system\",\"password\":\"secret\",\"schemaName\":\"PUBLIC\"}");

        JsonNode service = registry.require(DbType.KINGBASE)
                .databaseServiceRequest(dataSource, "st_ds_10");

        assertEquals("CustomDatabase", service.at("/serviceType").asText());
        assertEquals("CustomDatabase", service.at("/connection/config/type").asText());
        assertEquals("kingbase_connector.kingbase_source.KingbaseSource",
                service.at("/connection/config/sourcePythonClass").asText());
        assertEquals("192.168.100.91:54321",
                service.at("/connection/config/connectionOptions/hostPort").asText());
        assertEquals("kingbase",
                service.at("/connection/config/connectionOptions/database").asText());
        assertTrue(service.at("/connection/config/connectionOptions/schema").isMissingNode());
        assertTrue(service.at("/connection/config/schemaFilterPattern").isMissingNode());
    }

    @Test
    void emitsVerifiedCustomDatabaseConnectionForDameng() {
        DataSource dataSource = source(11L, DbType.DAMENG,
                "{\"url\":\"jdbc:dm://dm.example:5236\","
                        + "\"user\":\"SYSDBA\",\"password\":\"secret\","
                        + "\"database\":\"DAMENG\",\"schemaName\":\"TEST\"}");

        JsonNode service = registry.require(DbType.DAMENG)
                .databaseServiceRequest(dataSource, "st_ds_11");

        assertEquals("dameng_connector.dameng_source.DamengSource",
                service.at("/connection/config/sourcePythonClass").asText());
        assertEquals("dm.example:5236",
                service.at("/connection/config/connectionOptions/hostPort").asText());
        assertTrue(service.at("/connection/config/connectionOptions/database").isMissingNode());
        assertTrue(service.at("/connection/config/connectionOptions/schema").isMissingNode());
        assertTrue(service.at("/connection/config/schemaFilterPattern").isMissingNode());
    }

    @Test
    void emitsMountedVastbaseCustomDatabaseConnection() {
        DataSource dataSource = source(13L, DbType.VASTBASE,
                "{\"url\":\"jdbc:postgresql://192.168.100.95:25432/postgres\","
                        + "\"user\":\"postgres\",\"password\":\"secret\","
                        + "\"database\":\"postgres\",\"schemaName\":\"public\"}");

        JsonNode service = registry.require(DbType.VASTBASE)
                .databaseServiceRequest(dataSource, "st_ds_13");

        assertEquals("metadata.ingestion.source.database.customdatabase.vastbase_connector.vastbase_source.VastbaseSource",
                service.at("/connection/config/sourcePythonClass").asText());
        assertEquals("192.168.100.95:25432",
                service.at("/connection/config/connectionOptions/hostPort").asText());
        assertEquals("postgres",
                service.at("/connection/config/connectionOptions/database").asText());
        assertTrue(service.at("/connection/config/connectionOptions/schema").isMissingNode());
        assertTrue(service.at("/connection/config/schemaFilterPattern").isMissingNode());
    }

    @Test
    void buildsFixed11210DorisRequestWithQueryPort() {
        DataSource dataSource = source(12L, DbType.DORIS,
                "{\"fenodes\":\"192.168.100.95:8030\",\"queryPort\":\"9030\","
                        + "\"host\":\"192.168.100.95\","
                        + "\"url\":\"jdbc:mysql://192.168.100.95:9030/ods\","
                        + "\"user\":\"root\",\"password\":\"secret\",\"database\":\"ods\"}");

        JsonNode service = registry.require(DbType.DORIS)
                .databaseServiceRequest(dataSource, "st_ds_12");

        assertEquals("Doris", service.at("/connection/config/type").asText());
        assertEquals("192.168.100.95:9030", service.at("/connection/config/hostPort").asText());
        assertTrue(service.at("/connection/config/databaseName").isMissingNode());
        assertEquals("secret", service.at("/connection/config/password").asText());
    }

    @Test
    void profilerUsesAnExactFqnFilterForTheSelectedDatabase() {
        MetadataConnectorAdapter adapter = registry.require(DbType.DORIS);
        JsonNode pipeline = adapter.profilerPipelineRequest(
                "st_ds_7_profiler", "uuid-1", "st_ds_7", "st_ds_7.orders");

        assertEquals(true, pipeline.at("/sourceConfig/config/useFqnForFiltering").asBoolean());
        assertEquals("^st_ds_7\\.orders$",
                pipeline.at("/sourceConfig/config/databaseFilterPattern/includes/0").asText());
        assertTrue(pipeline.at("/sourceConfig/config/computeMetrics").isMissingNode());
        assertTrue(pipeline.at("/sourceConfig/config/profileSample").isMissingNode());
        assertTrue(pipeline.at("/sourceConfig/config/profileSampleType").isMissingNode());
        assertEquals(true, pipeline.at("/sourceConfig/config/computeTableMetrics").asBoolean());
        assertEquals(true, pipeline.at("/sourceConfig/config/computeColumnMetrics").asBoolean());
        assertEquals("STATIC", pipeline.at("/sourceConfig/config/profileSampleConfig/sampleConfigType").asText());
        // Keep sampling row-bounded; randomized ROWS sampling counts the full table first in OM 2.0.4.
        assertEquals(50, pipeline.at("/sourceConfig/config/profileSampleConfig/config/profileSample").asInt());
        assertEquals("ROWS", pipeline.at("/sourceConfig/config/profileSampleConfig/config/profileSampleType").asText());
        assertTrue(pipeline.at("/sourceConfig/config/randomizedSample").isBoolean());
        assertFalse(pipeline.at("/sourceConfig/config/randomizedSample").asBoolean());
    }

    @Test
    void profilerUsesAnExactSchemaFqnFilterForKingbase() {
        JsonNode pipeline = registry.require(DbType.KINGBASE).profilerPipelineRequest(
                "st_ds_10_profiler",
                "uuid-1",
                "st_ds_10",
                "st_ds_10.kingbase",
                "st_ds_10.kingbase.public");

        assertEquals("^st_ds_10\\.kingbase\\.public$",
                pipeline.at("/sourceConfig/config/schemaFilterPattern/includes/0").asText());
    }

    @Test
    void autoClassificationPipelineStoresSamplesWithoutMetricsOrClassification() {
        JsonNode pipeline = registry.require(DbType.KINGBASE).autoClassificationPipelineRequest(
                "st_ds_10_auto_classification",
                "uuid-1",
                "st_ds_10",
                "st_ds_10.kingbase",
                "st_ds_10.kingbase.public");

        assertEquals("autoClassification", pipeline.path("pipelineType").asText());
        assertEquals("AutoClassification", pipeline.at("/sourceConfig/config/type").asText());
        assertEquals(true, pipeline.at("/sourceConfig/config/storeSampleData").asBoolean());
        assertEquals(false, pipeline.at("/sourceConfig/config/enableAutoClassification").asBoolean());
        assertEquals(100, pipeline.at("/sourceConfig/config/sampleDataCount").asInt());
        assertEquals("^st_ds_10\\.kingbase$",
                pipeline.at("/sourceConfig/config/databaseFilterPattern/includes/0").asText());
        assertEquals("^st_ds_10\\.kingbase\\.public$",
                pipeline.at("/sourceConfig/config/schemaFilterPattern/includes/0").asText());
        assertTrue(pipeline.at("/sourceConfig/config/computeTableMetrics").isMissingNode());
        assertTrue(pipeline.at("/sourceConfig/config/computeColumnMetrics").isMissingNode());
    }

    private static DataSource source(Long id, DbType dbType, String connectionParams) {
        DataSource dataSource = new DataSource();
        dataSource.setId(id);
        dataSource.setName("orders");
        dataSource.setDbType(dbType);
        dataSource.setConnectionParams(connectionParams);
        return dataSource;
    }
}
