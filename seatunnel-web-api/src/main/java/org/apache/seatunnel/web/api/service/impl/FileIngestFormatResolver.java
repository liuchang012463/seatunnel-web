package org.apache.seatunnel.web.api.service.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.seatunnel.web.common.enums.JobDefinitionMode;
import org.apache.seatunnel.web.common.enums.TaskType;
import org.apache.seatunnel.web.dao.entity.JobDefinitionContentEntity;
import org.apache.seatunnel.web.dao.repository.JobDefinitionContentDao;
import org.apache.seatunnel.web.spi.bean.vo.BatchJobDefinitionVO;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Resolves the concrete offline file format or datapack subtype for FILE_INGEST definitions
 * from the latest stored definition content so task list badges display exact formats.
 */
@Slf4j
final class FileIngestFormatResolver {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private static final Pattern DATAPACK_PATH_PATTERN =
            Pattern.compile("(?i)(?:^|/)offline-datapack-[a-f0-9-]{36}/");

    private FileIngestFormatResolver() {
    }

    /**
     * Populate {@code fileFormatType} for all FILE_INGEST records in a page response with a single batch query.
     */
    static void enrichPage(List<BatchJobDefinitionVO> records, JobDefinitionContentDao contentDao) {
        if (records == null || records.isEmpty() || contentDao == null) {
            return;
        }
        List<Long> fileIngestIds = records.stream()
                .filter(vo -> vo != null && vo.getId() != null && vo.getTaskType() == TaskType.FILE_INGEST)
                .map(BatchJobDefinitionVO::getId)
                .toList();
        if (fileIngestIds.isEmpty()) {
            return;
        }

        Map<Long, JobDefinitionContentEntity> latestContents =
                contentDao.queryLatestByJobDefinitionIds(fileIngestIds);
        if (latestContents == null || latestContents.isEmpty()) {
            return;
        }

        for (BatchJobDefinitionVO vo : records) {
            if (vo == null || vo.getTaskType() != TaskType.FILE_INGEST) {
                continue;
            }
            JobDefinitionContentEntity content = latestContents.get(vo.getId());
            if (content != null) {
                String resolved = resolve(vo.getMode(), content.getDefinitionContent());
                if (StringUtils.isNotBlank(resolved)) {
                    vo.setFileFormatType(resolved);
                }
            }
        }
    }

    /**
     * Populate {@code fileFormatType} for a single FILE_INGEST definition VO.
     */
    static void enrichSingle(BatchJobDefinitionVO vo, JobDefinitionContentDao contentDao) {
        if (vo == null || vo.getId() == null || vo.getTaskType() != TaskType.FILE_INGEST || contentDao == null) {
            return;
        }
        JobDefinitionContentEntity content = contentDao.queryLatestByJobDefinitionId(vo.getId());
        if (content != null) {
            String resolved = resolve(vo.getMode(), content.getDefinitionContent());
            if (StringUtils.isNotBlank(resolved)) {
                vo.setFileFormatType(resolved);
            }
        }
    }

    /**
     * Extract normalized format identifier ({@code excel}, {@code csv}, {@code json}, {@code text},
     * {@code duckdb}, {@code sqlite}, {@code datapack}, etc.) from serialized definition content.
     */
    static String resolve(JobDefinitionMode mode, String definitionContent) {
        if (StringUtils.isBlank(definitionContent)) {
            return null;
        }
        try {
            JsonNode root = OBJECT_MAPPER.readTree(definitionContent);
            if (mode == JobDefinitionMode.GUIDE_MULTI) {
                if (root.hasNonNull("datapack")) {
                    return "datapack";
                }
                return null;
            }

            JsonNode nodes = root.path("nodes");
            if (!nodes.isArray()) {
                return null;
            }
            for (JsonNode node : nodes) {
                JsonNode data = node.path("data");
                String nodeType = data.path("nodeType").asText("");
                if (!"source".equalsIgnoreCase(nodeType)) {
                    continue;
                }
                JsonNode config = data.path("config");
                if (config.isMissingNode() || config.isNull()) {
                    continue;
                }
                if (isDatapackSingleConfig(config)) {
                    return "datapack";
                }
                String format = firstNonBlank(config, "fileFormatType", "file_format_type");
                if (StringUtils.isNotBlank(format)) {
                    return normalizeFormat(format);
                }
                String byExtension = inferFromExtension(config);
                if (StringUtils.isNotBlank(byExtension)) {
                    return byExtension;
                }
                String connectorType = firstNonBlank(config, "connectorType", "pluginName");
                if ("duckdb".equalsIgnoreCase(connectorType)) {
                    return "duckdb";
                }
            }
        } catch (Exception e) {
            log.warn("Resolve FILE_INGEST format failed, mode={}", mode, e);
        }
        return null;
    }

    private static boolean isDatapackSingleConfig(JsonNode config) {
        JsonNode datapack = config.path("datapack");
        if (datapack.isObject() && datapack.hasNonNull("packageResourceId")) {
            return true;
        }
        JsonNode fileResource = config.path("fileResource");
        for (String candidate : new String[] {
                config.path("path").asText(""),
                config.path("objectKey").asText(""),
                fileResource.path("logicalPath").asText(""),
                fileResource.path("objectKey").asText(""),
                fileResource.path("path").asText(""),
        }) {
            if (StringUtils.isNotBlank(candidate) && DATAPACK_PATH_PATTERN.matcher(candidate).find()) {
                return true;
            }
        }
        return false;
    }

    private static String inferFromExtension(JsonNode config) {
        JsonNode fileResource = config.path("fileResource");
        for (String candidate : new String[] {
                fileResource.path("name").asText(""),
                fileResource.path("logicalPath").asText(""),
                config.path("path").asText(""),
                config.path("objectKey").asText(""),
        }) {
            if (StringUtils.isBlank(candidate)) {
                continue;
            }
            String lower = candidate.trim().toLowerCase(Locale.ROOT);
            if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) return "excel";
            if (lower.endsWith(".csv")) return "csv";
            if (lower.endsWith(".json") || lower.endsWith(".jsonl")) return "json";
            if (lower.endsWith(".txt")) return "text";
            if (lower.endsWith(".duckdb")) return "duckdb";
            if (lower.endsWith(".sqlite") || lower.endsWith(".sqlite3") || lower.endsWith(".db")) return "sqlite";
            if (lower.endsWith(".parquet")) return "parquet";
            if (lower.endsWith(".orc")) return "orc";
        }
        return null;
    }

    private static String normalizeFormat(String raw) {
        String lower = raw.trim().toLowerCase(Locale.ROOT);
        if ("xlsx".equals(lower) || "xls".equals(lower)) {
            return "excel";
        }
        if ("txt".equals(lower)) {
            return "text";
        }
        return lower;
    }

    private static String firstNonBlank(JsonNode node, String... keys) {
        for (String key : keys) {
            JsonNode child = node.get(key);
            if (child != null && child.isTextual() && StringUtils.isNotBlank(child.asText())) {
                return child.asText().trim();
            }
        }
        return null;
    }
}
