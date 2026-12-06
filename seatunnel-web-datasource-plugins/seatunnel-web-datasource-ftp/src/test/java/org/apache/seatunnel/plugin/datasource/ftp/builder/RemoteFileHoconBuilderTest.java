package org.apache.seatunnel.plugin.datasource.ftp.builder;

import com.typesafe.config.Config;
import com.typesafe.config.ConfigFactory;
import org.apache.seatunnel.plugin.datasource.api.hocon.HoconBuildContext;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.List;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RemoteFileHoconBuilderTest {
    @Test void buildsRemoteFileRuleOptionsAgainstCanonicalRoot() {
        Config connection = ConfigFactory.parseMap(Map.of("basePath", "/tenant/inbound"));
        Config node = ConfigFactory.parseMap(Map.of("path", "/", "fileFilterMode", "RULES",
                "fileFilterRules", Map.of("extensions", List.of("csv", "xlsx"), "excludeDirectories", List.of("old")),
                "fileFilterModifiedStart", "2026-12-01 00:00:00", "recursiveFileScan", false));
        for (var builder : List.of(new FtpFileHoconBuilder(), new SftpFileHoconBuilder())) {
            Config result = builder.buildSourceHocon(HoconBuildContext.builder()
                    .connectionConfig(connection).nodeConfig(node).build());
            assertEquals("/tenant/inbound", result.getString("path"));
            assertEquals("2026-12-01 00:00:00", result.getString("file_filter_modified_start"));
            assertFalse(result.getBoolean("recursive_file_scan"));
            assertFalse(result.hasPath("filename_extension"));
            Pattern pattern = Pattern.compile(result.getString("file_filter_pattern"));
            assertTrue(pattern.matcher("/tenant/inbound/order.csv").matches());
            assertTrue(pattern.matcher("/tenant/inbound/order.xlsx").matches());
            assertFalse(pattern.matcher("/tenant/inbound/old/order.xlsx").matches());
        }
    }

    @Test void buildsFtpBinaryIncrementalSource() {
        Config connection = ConfigFactory.parseMap(Map.of(
                "host", "ftp.example.com", "port", 21, "user", "sync", "password", "secret",
                "connectionMode", "PASSIVE_LOCAL", "remoteVerificationEnabled", true));
        Config node = ConfigFactory.parseMap(Map.of(
                "path", "/incoming", "targetPath", "/archive", "syncType", "INCREMENTAL",
                "binaryChunkSize", 1048576));
        Config result = new FtpFileHoconBuilder().buildSourceHocon(HoconBuildContext.builder()
                .connectionConfig(connection).connectionParam("{}").nodeConfig(node).build());
        assertEquals("binary", result.getString("file_format_type"));
        assertEquals("passive_local", result.getString("connection_mode"));
        assertEquals(21, result.getInt("port"));
        assertEquals("update", result.getString("sync_mode"));
        assertEquals("/archive", result.getString("target_path"));
        assertEquals("distcp", result.getString("update_strategy"));
        assertEquals("len_mtime", result.getString("compare_mode"));
        assertFalse(result.hasPath("syncType"));
    }

    @Test void buildsSftpBinarySinkWithTransaction() {
        Config connection = ConfigFactory.parseMap(Map.of(
                "host", "sftp.example.com", "port", 22, "user", "sync", "password", "secret"));
        Config node = ConfigFactory.parseMap(Map.of("targetPath", "/archive"));
        Config result = new SftpFileHoconBuilder().buildSinkHocon(HoconBuildContext.builder()
                .connectionConfig(connection).connectionParam("{}").nodeConfig(node).build());
        assertEquals("/archive", result.getString("path"));
        assertEquals("/archive-seatunnel-tmp", result.getString("tmp_path"));
        assertTrue(result.getBoolean("is_enable_transaction"));
        assertFalse(result.hasPath("sink_columns"));
    }

    @Test void rejectsChecksumComparisonWithDistcpStrategy() {
        Config connection = ConfigFactory.parseMap(Map.of(
                "host", "sftp.example.com", "port", 22, "user", "sync", "password", "secret"));
        Config node = ConfigFactory.parseMap(Map.of(
                "path", "/incoming",
                "targetPath", "/archive",
                "syncType", "INCREMENTAL",
                "updateStrategy", "distcp",
                "compareMode", "checksum"));

        assertThrows(IllegalArgumentException.class,
                () -> new SftpFileHoconBuilder().buildSourceHocon(HoconBuildContext.builder()
                        .connectionConfig(connection).connectionParam("{}").nodeConfig(node).build()));
    }
}
