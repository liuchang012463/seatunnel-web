package org.apache.seatunnel.plugin.datasource.ftp.builder;

import com.typesafe.config.Config;
import com.typesafe.config.ConfigFactory;
import org.apache.seatunnel.plugin.datasource.api.hocon.DataSourceHoconBuilder;
import org.apache.seatunnel.plugin.datasource.api.hocon.HoconBuildContext;
import org.apache.seatunnel.plugin.datasource.ftp.client.RemotePathUtils;
import org.apache.seatunnel.web.common.utils.FileFilterOptions;

import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public abstract class AbstractRemoteFileHoconBuilder implements DataSourceHoconBuilder {
    private static final Set<String> INTERNAL_KEYS = new HashSet<>(Arrays.asList(
            "dataSourceId", "datasourceId", "dbType", "connectorType", "pluginName", "nodeId", "nodeName",
            "sourceDatasourceId", "targetDatasourceId", "syncType", "scheduleType"));
    private static final Set<String> FILE_FILTER_KEYS = Set.of("file_filter_pattern",
            "filename_extension", "file_filter_modified_start", "file_filter_modified_end", "recursive_file_scan");

    @Override
    public Config buildSourceHocon(HoconBuildContext context) {
        Map<String, Object> node = nodeValues(context);
        Map<String, Object> result = connectionValues(context);
        String path = resolveNodePath(context, node, "path");
        result.put("path", path);
        result.putAll(FileFilterOptions.sourceOptions(node, path));
        put(result, node, "binaryChunkSize", "binary_chunk_size");
        put(result, node, "binaryCompleteFileMode", "binary_complete_file_mode");
        result.put("file_format_type", "binary");
        if ("INCREMENTAL".equalsIgnoreCase(string(node.get("syncType")))) {
            // The 2.3.13 and 3.0.0 update-mode contract uses sync_mode="update" plus
            // target_path/update_strategy/compare_mode. The engine only knows
            // update_strategy=distcp|strict and compare_mode=len_mtime|checksum.
            result.put("sync_mode", "update");
            result.put("target_path", resolveNodePath(context, node, "targetPath"));
            String updateStrategy = enumValue(node.get("updateStrategy"), "distcp");
            if (!"distcp".equals(updateStrategy) && !"strict".equals(updateStrategy)) {
                throw new IllegalArgumentException(
                        "Unsupported file update_strategy: " + updateStrategy + " (distcp or strict)");
            }
            result.put("update_strategy", updateStrategy);
            String compareMode = enumValue(node.get("compareMode"), "len_mtime");
            if (!"len_mtime".equals(compareMode) && !"checksum".equals(compareMode)) {
                throw new IllegalArgumentException(
                        "Unsupported file compare_mode: " + compareMode + " (len_mtime or checksum)");
            }
            if ("checksum".equals(compareMode) && !"strict".equals(updateStrategy)) {
                throw new IllegalArgumentException(
                        "File compare_mode=checksum requires update_strategy=strict");
            }
            result.put("compare_mode", compareMode);
            require(result, "target_path");
        }
        appendExtras(result, node);
        require(result, "path");
        return ConfigFactory.parseMap(result);
    }

    @Override
    public Config buildSinkHocon(HoconBuildContext context) {
        Map<String, Object> node = nodeValues(context);
        Map<String, Object> result = connectionValues(context);
        String target = resolveNodePath(context, node, "targetPath");
        result.put("path", target);
        result.put("tmp_path", defaultString(node.get("tmpPath"), stripTrailingSlash(target) + "-seatunnel-tmp"));
        result.put("file_format_type", "binary");
        result.put("is_enable_transaction", true);
        appendExtras(result, node);
        require(result, "path");
        return ConfigFactory.parseMap(result);
    }

    protected abstract void appendProtocolConnection(Map<String, Object> result, Map<String, Object> connection);

    private String resolveNodePath(HoconBuildContext context, Map<String, Object> node, String nodeKey) {
        String path = string(node.get(nodeKey));
        if (path.isEmpty()) {
            throw new IllegalArgumentException("Missing required file option: " + nodeKey);
        }
        Config connection = context.getConnectionConfig();
        String base = connection != null && connection.hasPath("basePath") ? connection.getString("basePath") : "/";
        return RemotePathUtils.resolveWithinBase(base, path);
    }

    private Map<String, Object> connectionValues(HoconBuildContext context) {
        Map<String, Object> connection = context.getConnectionConfig() == null
                ? new LinkedHashMap<>() : new LinkedHashMap<>(context.getConnectionConfig().root().unwrapped());
        Map<String, Object> result = new LinkedHashMap<>();
        put(result, connection, "host", "host");
        putPort(result, connection);
        put(result, connection, "user", "user");
        put(result, connection, "password", "password");
        appendProtocolConnection(result, connection);
        return result;
    }

    /** The engine declares FTP/SFTP port as an integer option. */
    private void putPort(Map<String, Object> result, Map<String, Object> connection) {
        String port = string(connection.get("port"));
        if (port.isEmpty()) {
            return;
        }
        try {
            result.put("port", Integer.valueOf(port));
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Invalid file source port: " + port);
        }
    }

    private Map<String, Object> nodeValues(HoconBuildContext context) {
        return context.getNodeConfig() == null ? new LinkedHashMap<>()
                : new LinkedHashMap<>(context.getNodeConfig().root().unwrapped());
    }

    @SuppressWarnings("unchecked")
    private void appendExtras(Map<String, Object> result, Map<String, Object> node) {
        Object extras = node.get("extraParams");
        if (extras instanceof Map) {
            ((Map<String, Object>) extras).forEach((key, value) -> {
                if (!INTERNAL_KEYS.contains(key) && value != null && !result.containsKey(key)
                        && !(node.containsKey("fileFilterMode") && FILE_FILTER_KEYS.contains(key))) {
                    result.put(key, value);
                }
            });
        }
    }

    protected static void put(Map<String, Object> target, Map<String, Object> source, String from, String to) {
        Object value = source.get(from);
        if (value != null && !string(value).isEmpty()) { target.put(to, value); }
    }

    protected static String enumValue(Object value, String fallback) {
        return defaultString(value, fallback).toLowerCase(Locale.ROOT);
    }

    private static void require(Map<String, Object> values, String key) {
        if (string(values.get(key)).isEmpty()) { throw new IllegalArgumentException("Missing required file option: " + key); }
    }

    private static String defaultString(Object value, String fallback) {
        String text = string(value);
        return text.isEmpty() ? fallback : text;
    }

    private static String stripTrailingSlash(String value) {
        if (value == null || "/".equals(value)) { return value; }
        return value.replaceAll("/+$", "");
    }

    private static String string(Object value) { return value == null ? "" : String.valueOf(value).trim(); }
}
