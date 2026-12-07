package org.apache.seatunnel.plugin.datasource.s3.builder;

import com.typesafe.config.Config;
import com.typesafe.config.ConfigFactory;
import org.apache.seatunnel.plugin.datasource.api.hocon.HoconBuildContext;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class S3FileHoconBuilderTest {
    @Test
    void appliesSameFilterOptionsToS3AndMinio() {
        for (String dbType : List.of("S3", "MINIO")) {
            Config result = new S3FileHoconBuilder().buildSourceHocon(context(
                    Map.of("dbType", dbType, "endpoint", "http://object-store.example.com", "bucket", "files",
                            "basePath", "/incoming", "accessKey", "access", "secretKey", "secret"),
                    Map.of("path", "/", "fileFilterMode", "RULES",
                            "fileFilterRules", Map.of("extensions", List.of("csv", "xlsx")),
                            "fileFilterModifiedStart", "2026-12-01 00:00:00",
                            "fileFilterModifiedEnd", "2026-12-02 00:00:00", "recursiveFileScan", false)));
            assertEquals("/incoming", result.getString("path"));
            assertEquals("2026-12-01 00:00:00", result.getString("file_filter_modified_start"));
            assertEquals("2026-12-02 00:00:00", result.getString("file_filter_modified_end"));
            assertFalse(result.getBoolean("recursive_file_scan"));
            assertFalse(result.hasPath("filename_extension"));
            String pattern = result.getString("file_filter_pattern");
            assertTrue("a.csv".matches(pattern));
            assertTrue("b.xlsx".matches(pattern));
            assertFalse("b.tmp".matches(pattern));
        }
    }


    @Test
    void buildsStaticS3BinarySource() {
        Config result = new S3FileHoconBuilder().buildSourceHocon(context(
                Map.of(
                        "dbType", "S3",
                        "endpoint", "https://s3.us-east-1.amazonaws.com",
                        "bucket", "archive",
                        "basePath", "/incoming",
                        "credentialMode", "STATIC",
                        "accessKey", "access",
                        "secretKey", "secret",
                        "pathStyleAccess", false),
                Map.of(
                        "path", "/incoming/images",
                        "fileFilterPattern", ".*\\.png",
                        "filenameExtension", ".png",
                        "binaryChunkSize", 1048576,
                        "binaryCompleteFileMode", true)));

        assertEquals("s3a://archive", result.getString("bucket"));
        assertEquals("https://s3.us-east-1.amazonaws.com",
                result.getString("\"fs.s3a.endpoint\""));
        assertEquals("binary", result.getString("file_format_type"));
        assertEquals("/incoming/images", result.getString("path"));
        assertEquals(".*\\.png", result.getString("file_filter_pattern"));
        assertEquals(".png", result.getString("filename_extension"));
        assertEquals(1048576, result.getInt("binary_chunk_size"));
        assertTrue(result.getBoolean("binary_complete_file_mode"));
        assertEquals("access", result.getString("access_key"));
    }

    @Test
    void usesEngineEndpointWhenSetAndDefaultsToWebEndpoint() {
        for (String runtimeEndpoint : List.of("", "http://engine-store:9000")) {
            Config result = new S3FileHoconBuilder().buildSinkHocon(context(
                    Map.of("dbType", "S3", "endpoint", "http://web-store:9000", "runtimeEndpoint",
                            runtimeEndpoint, "bucket", "lake", "basePath", "/raw",
                            "accessKey", "access", "secretKey", "secret", "pathStyleAccess", true),
                    Map.of("targetPath", "/raw/orders")));
            assertEquals(runtimeEndpoint.isEmpty() ? "http://web-store:9000" : runtimeEndpoint,
                    result.getString("\"fs.s3a.endpoint\""));
            assertEquals("/raw/orders", result.getString("path"));
            assertEquals("/raw/orders-seatunnel-tmp", result.getString("tmp_path"));
        }
    }

    @Test
    void buildsIamSourceWithoutStaticKeys() {
        Config result = new S3FileHoconBuilder().buildSourceHocon(context(
                Map.of(
                        "dbType", "S3",
                        "endpoint", "https://s3.us-east-1.amazonaws.com",
                        "bucket", "archive",
                        "basePath", "/",
                        "credentialMode", "INSTANCE_PROFILE"),
                Map.of("path", "/incoming")));

        assertEquals("com.amazonaws.auth.InstanceProfileCredentialsProvider",
                result.getString("\"fs.s3a.aws.credentials.provider\""));
        assertFalse(result.hasPath("access_key"));
        assertFalse(result.hasPath("secret_key"));
    }

    @Test
    void buildsChunkedBinarySourceWithoutCompleteFileMode() {
        Config result = new S3FileHoconBuilder().buildSourceHocon(context(
                Map.of(
                        "dbType", "MINIO",
                        "endpoint", "http://minio:9000",
                        "bucket", "archive",
                        "accessKey", "minio",
                        "secretKey", "minio-secret"),
                Map.of(
                        "path", "/22922596990880/session",
                        "binaryChunkSize", 1048576,
                        "binaryCompleteFileMode", false)));

        assertEquals(1048576, result.getInt("binary_chunk_size"));
        assertFalse(result.getBoolean("binary_complete_file_mode"));
    }

    @Test
    void mapsStructuredFileFormatsAndOptions() {
        for (String format : List.of("csv", "excel", "json", "text")) {
            String encoding = "excel".equals(format) ? "UTF-8" : "GB2312";
            Map<String, Object> node = new java.util.HashMap<>(Map.of(
                    "path", "/uploads/file",
                    "fileFormatType", format,
                    "encoding", encoding,
                    "fieldDelimiter", ",",
                    "rowDelimiter", "\\n",
                    "schema", Map.of("fields", Map.of("id", "long"))));
            node.put("sheetName", "Sheet1");
            node.put("excelEngine", "EasyExcel");
            node.put("nullFormat", "NULL_7fe4");
            node.put("quoteChar", "\"");
            node.put("escapeChar", "\"");
            node.put("csvUseHeaderLine", true);

            Config result = new S3FileHoconBuilder().buildSourceHocon(context(
                    Map.of(
                            "dbType", "MINIO",
                            "endpoint", "http://minio:9000",
                            "bucket", "archive",
                            "accessKey", "minio",
                            "secretKey", "minio-secret"),
                    node));

            assertEquals(format, result.getString("file_format_type"));
            assertEquals(encoding, result.getString("encoding"));
            assertEquals("Sheet1", result.getString("sheet_name"));
            assertEquals("long", result.getString("schema.fields.id"));
            if ("csv".equals(format)) {
                assertEquals("NULL_7fe4", result.getString("null_format"));
                assertEquals("\"", result.getString("quote_char"));
                assertEquals("\"", result.getString("escape_char"));
                assertTrue(result.getBoolean("csv_use_header_line"));
            }
        }
    }

    @Test
    void leavesCsvEscapeUnsetForRfc4180DoubledQuotes() {
        Config result = new S3FileHoconBuilder().buildSourceHocon(context(
                Map.of(
                        "dbType", "MINIO",
                        "endpoint", "http://minio:9000",
                        "bucket", "archive",
                        "accessKey", "minio",
                        "secretKey", "minio-secret"),
                Map.of(
                        "path", "/uploads/orders.csv",
                        "fileFormatType", "csv",
                        "fieldDelimiter", ",",
                        "quoteChar", "\"",
                        "csvUseHeaderLine", true,
                        "schema", Map.of("fields", Map.of("description", "string")))));

        assertEquals("\"", result.getString("quote_char"));
        assertFalse(result.hasPath("escape_char"));
    }

    @Test
    void buildsMinioTransactionalSinkWithPathStyle() {
        Config result = new S3FileHoconBuilder().buildSinkHocon(context(
                Map.of(
                        "dbType", "MINIO",
                        "endpoint", "http://minio:9000",
                        "bucket", "archive",
                        "basePath", "/data",
                        "accessKey", "minio",
                        "secretKey", "minio-secret"),
                Map.of("targetPath", "/data/output")));

        assertEquals("/data/output-seatunnel-tmp", result.getString("tmp_path"));
        assertTrue(result.getBoolean("is_enable_transaction"));
        assertFalse(result.hasPath("sink_columns"));
        assertEquals("true",
                result.getConfig("hadoop_s3_properties")
                        .getString("\"fs.s3a.path.style.access\""));
        assertEquals("false",
                result.getConfig("hadoop_s3_properties")
                        .getString("\"fs.s3a.connection.ssl.enabled\""));
    }

    @Test
    void buildsS3UpdateSourceForSeaTunnel300() {
        Config result = new S3FileHoconBuilder().buildSourceHocon(context(
                Map.of(
                        "dbType", "S3",
                        "endpoint", "https://s3.us-east-1.amazonaws.com",
                        "bucket", "archive",
                        "basePath", "/safe",
                        "accessKey", "access",
                        "secretKey", "secret"),
                Map.of(
                        "path", "/safe/source",
                        "targetPath", "/safe/archive",
                        "syncType", "INCREMENTAL",
                        "updateStrategy", "strict",
                        "compareMode", "checksum"),
                "3.0.0"));

        assertEquals("update", result.getString("sync_mode"));
        assertEquals("/safe/archive", result.getString("target_path"));
        assertEquals("strict", result.getString("update_strategy"));
        assertEquals("checksum", result.getString("compare_mode"));
        assertEquals("binary", result.getString("file_format_type"));
    }

    @Test
    void rejectsChecksumComparisonUnlessStrictStrategyIsSelected() {
        assertThrows(IllegalArgumentException.class,
                () -> new S3FileHoconBuilder().buildSourceHocon(context(
                        Map.of(
                                "dbType", "S3",
                                "endpoint", "https://s3.us-east-1.amazonaws.com",
                                "bucket", "archive",
                                "basePath", "/safe",
                                "accessKey", "access",
                                "secretKey", "secret"),
                        Map.of(
                                "path", "/safe/source",
                                "targetPath", "/safe/archive",
                                "syncType", "INCREMENTAL",
                                "updateStrategy", "distcp",
                                "compareMode", "checksum"),
                        "3.0.0")));
    }

    @Test
    void rejectsIncrementalAndPathsOutsideRoot() {
        Map<String, Object> connection = Map.of(
                "dbType", "S3",
                "endpoint", "https://s3.us-east-1.amazonaws.com",
                "bucket", "archive",
                "basePath", "/safe",
                "accessKey", "access",
                "secretKey", "secret");

        Map<String, Object> incrementalNode = Map.of("path", "/safe", "syncType", "INCREMENTAL");

        // An older engine is rejected for its version, not because the version was missing.
        IllegalArgumentException olderEngine = assertThrows(IllegalArgumentException.class,
                () -> new S3FileHoconBuilder().buildSourceHocon(context(
                        connection, incrementalNode, "2.3.13")));
        assertTrue(olderEngine.getMessage().contains("not 2.3.13"));

        // A client that reports no engine version at all is a different failure.
        IllegalArgumentException unknownEngine = assertThrows(IllegalArgumentException.class,
                () -> new S3FileHoconBuilder().buildSourceHocon(context(
                        connection, incrementalNode)));
        assertTrue(unknownEngine.getMessage().contains("reported none"));

        assertThrows(IllegalArgumentException.class,
                () -> new S3FileHoconBuilder().buildSourceHocon(context(
                        connection,
                        Map.of("path", "/outside"))));
    }

    private HoconBuildContext context(
            Map<String, Object> connection,
            Map<String, Object> node) {
        return context(connection, node, null);
    }

    private HoconBuildContext context(
            Map<String, Object> connection,
            Map<String, Object> node,
            String engineVersion) {
        return HoconBuildContext.builder()
                .connectionConfig(ConfigFactory.parseMap(connection))
                .connectionParam(ConfigFactory.parseMap(connection).root().render())
                .nodeConfig(ConfigFactory.parseMap(node))
                .engineVersion(engineVersion)
                .build();
    }
}
