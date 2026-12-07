package org.apache.seatunnel.web.dao.plugin.h2;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import java.sql.DriverManager;
import java.sql.Statement;
import static org.junit.jupiter.api.Assertions.*;

class H2BootstrapMigrationTest {
    @Test
    void migratesAnEmptyDatabaseIncludingWebAndQuartzTables() throws Exception {
        String url = "jdbc:h2:mem:full_bootstrap;MODE=MySQL;DATABASE_TO_UPPER=false;DB_CLOSE_DELAY=-1";
        var flyway = Flyway.configure().dataSource(url, "sa", "")
                .table("t_seatunnel_web_schema_history").locations("classpath:db/migration/h2").outOfOrder(true).load();
        flyway.migrate();
        flyway.validate();
        assertEquals("1.0.78", flyway.info().current().getVersion().toString());
        try (var connection = DriverManager.getConnection(url, "sa", "");
             var stmt = connection.createStatement()) {
            // Query real application columns and Quartz tables, not just SQL syntax.
            stmt.executeQuery("SELECT data_source_type, source_data_source_id, unit_id, business_system_id FROM t_seatunnel_web_lake_lifecycle_policy");
            stmt.executeQuery("SELECT exploration_pipeline_version, exploration_pipeline_retry_at FROM t_seatunnel_web_metadata_binding");
            stmt.executeQuery("SELECT system_managed, source_enabled, sink_enabled FROM t_seatunnel_web_datasource");
            stmt.executeQuery("SELECT schedule_config_json, target_database, datapack_config_json FROM t_seatunnel_web_offline_import_task");
            stmt.executeQuery("SELECT database_name, display_name FROM t_seatunnel_web_lake_ods_database_binding");
            stmt.executeQuery("SELECT occurred_time, sent_time FROM t_seatunnel_web_alarm_record");
            // The sent-time filter must have the same index after a clean H2 bootstrap.
            try (var columns = stmt.executeQuery("""
                    SELECT LOWER(COLUMN_NAME)
                    FROM INFORMATION_SCHEMA.INDEX_COLUMNS
                    WHERE LOWER(TABLE_NAME) = 't_seatunnel_web_alarm_record'
                      AND LOWER(INDEX_NAME) = 'idx_alarm_record_sent_time'
                    """)) {
                assertTrue(columns.next(), "Missing alarm sent-time index");
                assertEquals("sent_time", columns.getString(1));
                assertFalse(columns.next(), "Alarm sent-time index must be single-column");
            }
            stmt.executeQuery("SELECT job_mode, instance_id, byte_offset, payload FROM t_job_log_chunk");
            stmt.executeQuery("SELECT log_size, engine_hash, engine_attempt_at FROM t_job_log_archive");
            stmt.executeQuery("SELECT client_id, port, read_from_beginning FROM t_seatunnel_web_edge_agent_config");
            stmt.executeQuery("SELECT edge_agent_config_id FROM t_seatunnel_web_cloud_edge_task");
            stmt.executeQuery("SELECT config_key, system_data_source_id, mq_notify_enabled FROM t_seatunnel_web_file_lake_config");
            stmt.executeQuery("SELECT storage_key_hash, record_uuid, object_key FROM t_seatunnel_web_datapack_attachment");
            stmt.executeQuery("SELECT LOCK_NAME FROM QRTZ_LOCKS WHERE SCHED_NAME='test'");
            stmt.executeUpdate("INSERT INTO QRTZ_JOB_DETAILS (SCHED_NAME, JOB_NAME, JOB_GROUP, "
                    + "JOB_CLASS_NAME, IS_DURABLE, IS_NONCONCURRENT, IS_UPDATE_DATA, REQUESTS_RECOVERY) "
                    + "VALUES ('test', 'job', 'group', 'example.Job', TRUE, FALSE, FALSE, FALSE)");
            try (var rows = stmt.executeQuery("SELECT COUNT(*) FROM t_seatunnel_web_time_variable")) {
                assertTrue(rows.next());
                assertEquals(5, rows.getInt(1));
            }
            try (var rows = stmt.executeQuery("SELECT id FROM t_seatunnel_web_user WHERE user_name='admin'")) {
                assertTrue(rows.next());
                assertEquals(1, rows.getInt(1));
            }
            try (var rows = stmt.executeQuery("SELECT channel_type, enabled FROM t_seatunnel_web_alarm_channel WHERE id=1")) {
                assertTrue(rows.next());
                assertEquals("WEBHOOK", rows.getString("channel_type"));
                assertEquals(1, rows.getInt("enabled"));
            }
            try (var rows = stmt.executeQuery("SELECT trigger_statuses, enabled FROM t_seatunnel_web_alarm_rule WHERE id=1")) {
                assertTrue(rows.next());
                assertEquals("FAILED", rows.getString("trigger_statuses"));
                assertEquals(1, rows.getInt("enabled"));
            }
            try (var rows = stmt.executeQuery("SELECT rule_id, channel_id FROM t_seatunnel_web_alarm_rule_channel WHERE id=1")) {
                assertTrue(rows.next());
                assertEquals(1L, rows.getLong("rule_id"));
                assertEquals(1L, rows.getLong("channel_id"));
            }
            try (var insert = connection.prepareStatement(
                    "INSERT INTO t_seatunnel_web_user (user_name, state) VALUES ('sso_generated', 1)",
                    Statement.RETURN_GENERATED_KEYS)) {
                assertEquals(1, insert.executeUpdate());
                try (var generated = insert.getGeneratedKeys()) {
                    assertTrue(generated.next());
                    assertTrue(generated.getInt(1) > 1);
                }
            }
        }
        assertEquals(0, flyway.migrate().migrationsExecuted);
    }

    @Test
    void keepsExistingEdgeConfigsReadingFromTheEndByDefault() throws Exception {
        String url = "jdbc:h2:mem:edge_first_read_position;MODE=MySQL;DB_CLOSE_DELAY=-1";
        var config = Flyway.configure().dataSource(url, "sa", "").locations("classpath:db/migration/h2");
        config.target("1.0.75").load().migrate();
        try (var connection = DriverManager.getConnection(url, "sa", "");
             var stmt = connection.createStatement()) {
            stmt.executeUpdate("""
                    INSERT INTO t_seatunnel_web_edge_agent_config
                    (name, agent_id, input_id, input_paths_json, create_user_id)
                    VALUES ('existing', 'agent', 'input', '[]', 1)
                    """);

            var current = config.target("1.0.76").load();
            assertEquals(1, current.migrate().migrationsExecuted);
            current.validate();
            try (var rows = stmt.executeQuery("SELECT read_from_beginning FROM t_seatunnel_web_edge_agent_config")) {
                assertTrue(rows.next());
                assertFalse(rows.getBoolean(1));
                assertFalse(rows.wasNull());
            }
        }
    }

    @Test
    void doesNotApplyBootstrapToAnExistingHistory() throws Exception {
        String url = "jdbc:h2:mem:existing_bootstrap;MODE=MySQL;DB_CLOSE_DELAY=-1";
        var flyway = Flyway.configure().dataSource(url, "sa", "")
                .table("t_seatunnel_web_schema_history").locations("classpath:db/migration/h2")
                .baselineVersion("1.0.58").target("1.0.58").load();
        // Model a pre-existing history through Flyway's API, never edit history rows.
        flyway.baseline();
        assertEquals(0, flyway.migrate().migrationsExecuted);
        try (var c = DriverManager.getConnection(url, "sa", "")) {
            assertFalse(c.getMetaData().getTables(null, null, "T_SEATUNNEL_WEB_DATASOURCE", null).next());
        }
    }

    @Test
    void upgradesUserIdentityPastExistingExplicitIds() throws Exception {
        String url = "jdbc:h2:mem:user_identity_upgrade;MODE=MySQL;DATABASE_TO_UPPER=false;DB_CLOSE_DELAY=-1";
        Flyway.configure().dataSource(url, "sa", "").locations("classpath:db/migration/h2")
                .target("1.0.62").load().migrate();
        try (var connection = DriverManager.getConnection(url, "sa", "");
             var statement = connection.createStatement()) {
            statement.executeUpdate("INSERT INTO t_seatunnel_web_user (id, user_name, state) "
                    + "VALUES (2, 'existing_two', 1)");
            statement.executeUpdate("INSERT INTO t_seatunnel_web_user (id, user_name, state) "
                    + "VALUES (1701, 'existing_high', 1)");
        }

        var flyway = Flyway.configure().dataSource(url, "sa", "")
                .locations("classpath:db/migration/h2").target("1.0.63").load();
        assertEquals(1, flyway.migrate().migrationsExecuted);
        flyway.validate();

        try (var connection = DriverManager.getConnection(url, "sa", "");
             var statement = connection.createStatement()) {
            try (var rows = statement.executeQuery("SELECT COUNT(*) FROM t_seatunnel_web_user "
                    + "WHERE id IN (1, 2, 1701)")) {
                assertTrue(rows.next());
                assertEquals(3, rows.getInt(1));
            }
            try (var insert = connection.prepareStatement(
                    "INSERT INTO t_seatunnel_web_user (user_name, state) VALUES ('sso_after_upgrade', 1)",
                    Statement.RETURN_GENERATED_KEYS)) {
                assertEquals(1, insert.executeUpdate());
                try (var generated = insert.getGeneratedKeys()) {
                    assertTrue(generated.next());
                    assertTrue(generated.getInt(1) > 1701);
                }
            }
        }
    }

    @Test
    void releasesOnlyMatchingCompletedLeasesDuringUpgrade() throws Exception {
        String url = "jdbc:h2:mem:lake_completed_leases;MODE=MySQL;DATABASE_TO_UPPER=false;DB_CLOSE_DELAY=-1";
        var previous = Flyway.configure().dataSource(url, "sa", "")
                .locations("classpath:db/migration/h2").target("1.0.57").load();
        previous.migrate();
        try (var connection = DriverManager.getConnection(url, "sa", ""); var statement = connection.createStatement()) {
            for (int id = 1; id <= 3; id++) {
                statement.executeUpdate("INSERT INTO t_seatunnel_web_lake_ods_database_binding "
                        + "(id, lake_data_source_id, source_data_source_id, unit_code, system_code, database_name, operation_token) "
                        + "VALUES (" + id + ", 10, " + id + ", 'unit', 'system', 'ods_" + id + "', 'lease_" + id + "')");
                statement.executeUpdate("INSERT INTO t_seatunnel_web_lake_resource_operation "
                        + "(id, resource_type, resource_id, generation, operation_type, operation_token, status) VALUES ("
                        + id + ", 'ODS_DATABASE_BINDING', " + (id == 3 ? 999 : id)
                        + ", 1, 'CREATE', 'lease_" + id + "', '" + (id == 2 ? "RUNNING" : "FAILED") + "')");
            }
            // Lifecycle creation uses the managed table's operation journal.
            statement.executeUpdate("INSERT INTO t_seatunnel_web_lake_table_lifecycle_binding "
                    + "(id, table_mapping_id, partition_column, granularity, operation_token) "
                    + "VALUES (10, 100, 'created_at', 'DAY', 'shared_lease')");
            statement.executeUpdate("INSERT INTO t_seatunnel_web_lake_resource_operation "
                    + "(id, resource_type, resource_id, generation, operation_type, operation_token, status) "
                    + "VALUES (10, 'ODS_TABLE_MAPPING', 100, 1, 'CREATE', 'shared_lease', 'FAILED')");
        }
        var current = Flyway.configure().dataSource(url, "sa", "")
                .locations("classpath:db/migration/h2").target("1.0.58").load();
        assertEquals(1, current.migrate().migrationsExecuted);
        current.validate();
        try (var connection = DriverManager.getConnection(url, "sa", ""); var statement = connection.createStatement()) {
            try (var rows = statement.executeQuery("SELECT id, operation_token, lock_version FROM t_seatunnel_web_lake_ods_database_binding ORDER BY id")) {
                assertTrue(rows.next());
                assertNull(rows.getString("operation_token"));
                assertEquals(2, rows.getInt("lock_version"));
                assertTrue(rows.next());
                assertEquals("lease_2", rows.getString("operation_token"));
                assertTrue(rows.next());
                assertEquals("lease_3", rows.getString("operation_token"));
            }
            try (var rows = statement.executeQuery("SELECT operation_token FROM t_seatunnel_web_lake_table_lifecycle_binding WHERE id=10")) {
                assertTrue(rows.next());
                assertNull(rows.getString(1));
            }
        }
    }

    @Test
    void addsAnOptionalDisplayNameWithoutRenamingExistingDatabases() throws Exception {
        String url = "jdbc:h2:mem:ods_display_name;MODE=MySQL;DATABASE_TO_UPPER=false;DB_CLOSE_DELAY=-1";
        Flyway.configure().dataSource(url, "sa", "").locations("classpath:db/migration/h2")
                .target("1.0.58").load().migrate();
        try (var connection = DriverManager.getConnection(url, "sa", ""); var statement = connection.createStatement()) {
            statement.executeUpdate("INSERT INTO t_seatunnel_web_lake_ods_database_binding "
                    + "(id, lake_data_source_id, source_data_source_id, unit_code, system_code, database_name) "
                    + "VALUES (1, 2, 3, 'unit', 'system', 'ods_unit_system_ds_3')");
            var current = Flyway.configure().dataSource(url, "sa", "").locations("classpath:db/migration/h2")
                    .target("1.0.59").load();
            assertEquals(1, current.migrate().migrationsExecuted);
            try (var rows = statement.executeQuery("SELECT database_name, display_name "
                    + "FROM t_seatunnel_web_lake_ods_database_binding WHERE id=1")) {
                assertTrue(rows.next());
                assertEquals("ods_unit_system_ds_3", rows.getString("database_name"));
                assertNull(rows.getString("display_name"));
            }
        }
    }
}
