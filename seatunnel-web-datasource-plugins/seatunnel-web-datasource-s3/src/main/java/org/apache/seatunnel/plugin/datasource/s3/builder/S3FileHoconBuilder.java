package org.apache.seatunnel.plugin.datasource.s3.builder;

import com.google.auto.service.AutoService;
import com.typesafe.config.Config;
import com.typesafe.config.ConfigFactory;
import org.apache.commons.lang3.StringUtils;
import org.apache.seatunnel.plugin.datasource.api.hocon.DataSourceHoconBuilder;
import org.apache.seatunnel.plugin.datasource.api.hocon.HoconBuildContext;
import org.apache.seatunnel.plugin.datasource.api.utils.PasswordUtils;
import org.apache.seatunnel.plugin.datasource.s3.client.ObjectStoragePathUtils;
import org.apache.seatunnel.web.common.utils.FileFilterOptions;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

@AutoService(DataSourceHoconBuilder.class)
public class S3FileHoconBuilder implements DataSourceHoconBuilder {
    private static final String STATIC_PROVIDER =
            "org.apache.hadoop.fs.s3a.SimpleAWSCredentialsProvider";
    private static final String INSTANCE_PROFILE_PROVIDER =
            "com.amazonaws.auth.InstanceProfileCredentialsProvider";

    @Override
    public String pluginName() {
        return "S3File";
    }

    @Override
    public Config buildSourceHocon(HoconBuildContext context) {
        Map<String, Object> node = values(context.getNodeConfig());
        Map<String, Object> result = connectionValues(context);
        String path = resolveNodePath(context, node, "path");
        result.put("path", path);
        put(result, node, "fileFormatType", "file_format_type");
        if (!result.containsKey("file_format_type")) {
            put(result, node, "file_format_type", "file_format_type");
        }
        put(result, node, "readColumns", "read_columns");
        put(result, node, "fieldDelimiter", "field_delimiter");
        put(result, node, "rowDelimiter", "row_delimiter");
        put(result, node, "parsePartitionFromPath", "parse_partition_from_path");
        put(result, node, "dateFormat", "date_format");
        put(result, node, "datetimeFormat", "datetime_format");
        put(result, node, "timeFormat", "time_format");
        put(result, node, "skipHeaderRowNumber", "skip_header_row_number");
        put(result, node, "schema", "schema");
        put(result, node, "plugin_output", "plugin_output");
        put(result, node, "sheetName", "sheet_name");
        put(result, node, "excelEngine", "excel_engine");
        put(result, node, "csvUseHeaderLine", "csv_use_header_line");
        put(result, node, "compressCodec", "compress_codec");
        put(result, node, "archiveCompressCodec", "archive_compress_codec");
        put(result, node, "encoding", "encoding");
        put(result, node, "nullFormat", "null_format");
        put(result, node, "enableFileSplit", "enable_file_split");
        put(result, node, "fileSplitSize", "file_split_size");
        put(result, node, "quoteChar", "quote_char");
        put(result, node, "escapeChar", "escape_char");
        result.putAll(FileFilterOptions.sourceOptions(node, path));
        put(result, node, "binaryChunkSize", "binary_chunk_size");
        put(result, node, "binaryCompleteFileMode", "binary_complete_file_mode");
        result.putIfAbsent("file_format_type", "binary");
        appendIncrementalSourceOptions(context, node, result);
        return toConfig(result);
    }

    @Override
    public Config buildSinkHocon(HoconBuildContext context) {
        Map<String, Object> node = values(context.getNodeConfig());
        Map<String, Object> result = connectionValues(context);
        String targetPath = resolveNodePath(context, node, "targetPath");
        result.put("path", targetPath);
        result.put("tmp_path", defaultString(node.get("tmpPath"), temporaryPath(targetPath)));
        result.put("file_format_type", "binary");
        result.put("is_enable_transaction", true);
        return toConfig(result);
    }

    private Map<String, Object> connectionValues(HoconBuildContext context) {
        Map<String, Object> connection = values(context.getConnectionConfig());
        String endpoint = hasText(connection.get("runtimeEndpoint"))
                ? String.valueOf(connection.get("runtimeEndpoint")) : require(connection, "endpoint");
        String bucket = require(connection, "bucket");
        String dbType = defaultString(connection.get("dbType"), "S3").toUpperCase(Locale.ROOT);
        String credentialMode = defaultString(connection.get("credentialMode"), "STATIC")
                .toUpperCase(Locale.ROOT);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("bucket", "s3a://" + bucket);
        result.put("fs.s3a.endpoint", endpoint);
        if ("INSTANCE_PROFILE".equals(credentialMode)) {
            if (!"S3".equals(dbType)) {
                throw new IllegalArgumentException("MINIO supports static credentials only");
            }
            if (hasText(connection.get("accessKey")) || hasText(connection.get("secretKey"))) {
                throw new IllegalArgumentException(
                        "S3 INSTANCE_PROFILE mode must not include accessKey or secretKey");
            }
            result.put("fs.s3a.aws.credentials.provider", INSTANCE_PROFILE_PROVIDER);
        } else {
            result.put("fs.s3a.aws.credentials.provider", STATIC_PROVIDER);
            result.put("access_key", require(connection, "accessKey"));
            result.put("secret_key", PasswordUtils.decodeIfEncrypted(require(connection, "secretKey")));
        }

        boolean pathStyle = "MINIO".equals(dbType)
                || Boolean.parseBoolean(String.valueOf(connection.get("pathStyleAccess")));
        Map<String, Object> hadoopProperties = new LinkedHashMap<>();
        hadoopProperties.put("\"fs.s3a.path.style.access\"", String.valueOf(pathStyle));
        hadoopProperties.put("\"fs.s3a.connection.ssl.enabled\"",
                String.valueOf(endpoint.toLowerCase(Locale.ROOT).startsWith("https://")));
        result.put("hadoop_s3_properties", hadoopProperties);
        return result;
    }

    private String resolveNodePath(
            HoconBuildContext context,
            Map<String, Object> node,
            String nodeKey) {
        Map<String, Object> connection = values(context.getConnectionConfig());
        String basePath = defaultString(connection.get("basePath"), "/");
        return ObjectStoragePathUtils.resolveWithinBase(basePath, require(node, nodeKey));
    }

    private void appendIncrementalSourceOptions(
            HoconBuildContext context,
            Map<String, Object> node,
            Map<String, Object> result) {
        if (!"INCREMENTAL".equalsIgnoreCase(String.valueOf(node.get("syncType")))) {
            return;
        }
        // An unknown version is not an old version: the client may simply have no engine to ask.
        if (StringUtils.isBlank(context.getEngineVersion())) {
            throw new IllegalArgumentException(
                    "S3File incremental update sync requires the SeaTunnel Engine version,"
                            + " but the client reported none");
        }
        if (!"3.0.0".equals(context.getEngineVersion())) {
            throw new IllegalArgumentException(
                    "S3File incremental update sync requires SeaTunnel Engine 3.0.0, not "
                            + context.getEngineVersion());
        }
        if (!"binary".equalsIgnoreCase(String.valueOf(result.get("file_format_type")))) {
            throw new IllegalArgumentException(
                    "S3File incremental update sync only supports binary file format");
        }

        result.put("sync_mode", "update");
        result.put("target_path", resolveNodePath(context, node, "targetPath"));

        String updateStrategy = defaultString(node.get("updateStrategy"), "distcp")
                .toLowerCase(Locale.ROOT);
        if (!"distcp".equals(updateStrategy) && !"strict".equals(updateStrategy)) {
            throw new IllegalArgumentException(
                    "Unsupported S3File update_strategy: " + updateStrategy + " (distcp or strict)");
        }
        result.put("update_strategy", updateStrategy);

        String compareMode = defaultString(node.get("compareMode"), "len_mtime")
                .toLowerCase(Locale.ROOT);
        if (!"len_mtime".equals(compareMode) && !"checksum".equals(compareMode)) {
            throw new IllegalArgumentException(
                    "Unsupported S3File compare_mode: " + compareMode + " (len_mtime or checksum)");
        }
        if ("checksum".equals(compareMode) && !"strict".equals(updateStrategy)) {
            throw new IllegalArgumentException(
                    "S3File compare_mode=checksum requires update_strategy=strict");
        }
        result.put("compare_mode", compareMode);
    }

    private Config toConfig(Map<String, Object> values) {
        Map<String, Object> hocon = new LinkedHashMap<>();
        values.forEach((key, value) -> hocon.put(
                key.contains(".") ? "\"" + key + "\"" : key,
                value));
        return ConfigFactory.parseMap(hocon);
    }

    private static Map<String, Object> values(Config config) {
        return config == null ? new LinkedHashMap<>()
                : new LinkedHashMap<>(config.root().unwrapped());
    }

    private static void put(
            Map<String, Object> target,
            Map<String, Object> source,
            String from,
            String to) {
        Object value = source.get(from);
        if (value != null && (!(value instanceof String) || StringUtils.isNotBlank((String) value))) {
            target.put(to, value);
        }
    }

    private static String require(Map<String, Object> values, String key) {
        String value = values.get(key) == null ? "" : String.valueOf(values.get(key)).trim();
        if (value.isEmpty()) {
            throw new IllegalArgumentException("Missing required S3File option: " + key);
        }
        return value;
    }

    private static String defaultString(Object value, String fallback) {
        String text = value == null ? "" : String.valueOf(value).trim();
        return text.isEmpty() ? fallback : text;
    }

    private static boolean hasText(Object value) {
        return value != null && StringUtils.isNotBlank(String.valueOf(value));
    }

    private static String temporaryPath(String targetPath) {
        return "/".equals(targetPath)
                ? "/seatunnel-tmp"
                : targetPath.replaceAll("/+$", "") + "-seatunnel-tmp";
    }
}
