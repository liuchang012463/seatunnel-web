package org.apache.seatunnel.web.core.job.handler.single;

import org.apache.commons.lang3.StringUtils;
import org.apache.seatunnel.web.common.enums.JobDefinitionMode;
import org.apache.seatunnel.web.common.enums.TaskExecutionMode;
import org.apache.seatunnel.web.common.modal.JobDefinitionAnalysisResult;
import org.apache.seatunnel.web.common.utils.FileFilterOptions;
import org.apache.seatunnel.web.common.utils.JSONUtils;
import org.apache.seatunnel.web.core.job.handler.JobDefinitionModeHandler;
import org.apache.seatunnel.web.core.job.handler.JobRuntimeContextFactory;
import org.apache.seatunnel.web.core.job.bridge.LakeManagedMappingPrefillService;
import org.apache.seatunnel.web.core.time.IncrementalConfigResolver;
import org.apache.seatunnel.web.core.time.IncrementalSqlRenderer;
import org.apache.seatunnel.web.spi.bean.dto.command.GuideSingleJobContentCommand;
import org.apache.seatunnel.web.spi.bean.dto.command.JobDefinitionSaveCommand;
import org.apache.seatunnel.web.spi.bean.dto.config.JobScheduleConfig;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@Component
public class GuideSingleJobDefinitionHandler implements JobDefinitionModeHandler {

    private static final DateTimeFormatter STRICT_DATE_TIME_FORMATTER =
            DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm:ss")
                    .withResolverStyle(ResolverStyle.STRICT);

    private final GuideSingleWorkflowValidator workflowValidator;
    private final GuideSingleWorkflowAnalyzer workflowAnalyzer;
    private final GuideSingleHoconBuildService hoconBuildService;

    @jakarta.annotation.Resource
    private LakeManagedMappingPrefillService lakeManagedMappingPrefillService;

    @jakarta.annotation.Resource
    private JobRuntimeContextFactory jobRuntimeContextFactory;

    public GuideSingleJobDefinitionHandler(
            GuideSingleWorkflowValidator workflowValidator,
            GuideSingleWorkflowAnalyzer workflowAnalyzer,
            GuideSingleHoconBuildService hoconBuildService) {
        this.workflowValidator = workflowValidator;
        this.workflowAnalyzer = workflowAnalyzer;
        this.hoconBuildService = hoconBuildService;
    }

    @Override
    public boolean supports(JobDefinitionMode mode) {
        return JobDefinitionMode.GUIDE_SINGLE == mode
                || JobDefinitionMode.GUIDE_SINGLE_INCREMENTAL == mode
                || JobDefinitionMode.FILE_SYNC == mode;
    }

    @Override
    public void validate(JobDefinitionSaveCommand command) {
        prefillManagedMappings(command);
        GuideSingleJobContentCommand cmd = cast(command);
        workflowValidator.validate(cmd.getWorkflow());
        boolean fileResourceSource = isFileResourceSource(cmd.getWorkflow());
        if (command.getMode() == JobDefinitionMode.FILE_SYNC) {
            if (fileResourceSource) {
                LocalFileSourceValidator.validateBinaryFileResource(
                        findMergedConfig(cmd.getWorkflow(), "source"));
            }
            validateFileSync(cmd.getWorkflow(), command);
        }
        if (command.getMode() == JobDefinitionMode.GUIDE_SINGLE) {
            validateWebUploadSingleSource(cmd.getWorkflow());
            if (fileResourceSource) {
                LocalFileSourceValidator.validateFileResource(
                        findMergedConfig(cmd.getWorkflow(), "source"));
            }
        }
        if (command.getMode() == JobDefinitionMode.GUIDE_SINGLE_INCREMENTAL) {
            if (isWebUploadSource(cmd.getWorkflow())) {
                throw new IllegalArgumentException("本地文件来源只支持单表向导，不支持单表增量");
            }
            if (fileResourceSource) {
                throw new IllegalArgumentException(
                        "FILE_RESOURCE source is not supported by single-table incremental mode");
            }
            validateIncremental(cmd.getWorkflow(), command);
        }
    }

    @Override
    public JobDefinitionAnalysisResult analyze(JobDefinitionSaveCommand command) {
        prefillManagedMappings(command);
        GuideSingleJobContentCommand cmd = cast(command);
        return workflowAnalyzer.analyze(cmd.getWorkflow());
    }

    @Override
    public String serializeDefinition(JobDefinitionSaveCommand command) {
        prefillManagedMappings(command);
        GuideSingleJobContentCommand cmd = cast(command);
        return JSONUtils.toJsonString(cmd.getWorkflow());
    }

    @Override
    public String buildHoconConfig(JobDefinitionSaveCommand command) {
        prefillManagedMappings(command);
        GuideSingleJobContentCommand cmd = cast(command);
        return hoconBuildService.build(cmd.getWorkflow(), command);
    }

    private GuideSingleJobContentCommand cast(JobDefinitionSaveCommand command) {
        if (!(command instanceof GuideSingleJobContentCommand)) {
            throw new IllegalArgumentException("command must implement GuideSingleJobContentCommand");
        }
        return (GuideSingleJobContentCommand) command;
    }

    private void prefillManagedMappings(JobDefinitionSaveCommand command) {
        if (lakeManagedMappingPrefillService != null) {
            lakeManagedMappingPrefillService.prefill(command);
        }
    }

    @SuppressWarnings("unchecked")
    private void validateFileSync(Map<String, Object> workflow, JobDefinitionSaveCommand command) {
        Object rawNodes = workflow.get("nodes");
        if (!(rawNodes instanceof List)) {
            throw new IllegalArgumentException("FILE_SYNC workflow nodes are required");
        }
        Map<String, Object> source = null;
        Map<String, Object> sink = null;
        for (Object rawNode : (List<?>) rawNodes) {
            if (!(rawNode instanceof Map)) { continue; }
            Object rawData = ((Map<?, ?>) rawNode).get("data");
            if (!(rawData instanceof Map)) { continue; }
            Map<String, Object> data = (Map<String, Object>) rawData;
            Object rawConfig = data.get("config");
            Map<String, Object> config = new HashMap<>(data);
            if (rawConfig instanceof Map<?, ?> rawConfigMap) {
                config.putAll((Map<String, Object>) rawConfigMap);
            }
            if ("source".equals(String.valueOf(data.get("nodeType")))) { source = config; }
            if ("sink".equals(String.valueOf(data.get("nodeType")))) { sink = config; }
        }
        if (source == null || sink == null) {
            throw new IllegalArgumentException("FILE_SYNC requires exactly one source and one sink");
        }
        String sourceMode = firstNonBlank(source.get("sourceMode"), source.get("source_mode"));
        boolean webUpload = "WEB_UPLOAD".equalsIgnoreCase(sourceMode);
        boolean fileResource = "FILE_RESOURCE".equalsIgnoreCase(sourceMode);
        if (webUpload) {
            if (!"MINIO".equalsIgnoreCase(String.valueOf(source.get("dbType")))) {
                throw new IllegalArgumentException("FILE_SYNC Web 上传来源必须使用内置 MINIO");
            }
            if ("INCREMENTAL".equalsIgnoreCase(String.valueOf(source.get("syncType")))) {
                throw new IllegalArgumentException("Web 上传文件引接只支持全量同步");
            }
        } else if (!fileResource) {
            requireFileDbType(source, "source");
        }
        requireFileDbType(sink, "sink");
        // The builders repeat validation with the datasource's canonical path.
        FileFilterOptions.sourceOptions(source, firstNonBlank(source.get("path")));
        if ("INCREMENTAL".equalsIgnoreCase(String.valueOf(source.get("syncType")))) {
            if (fileResource) {
                throw new IllegalArgumentException("FILE_RESOURCE 文件同步只支持全量同步");
            }
            requireIncrementalDbType(source, "source");
            requireIncrementalDbType(sink, "sink");
            String sourceDbType = firstNonBlank(source.get("dbType"));
            String sinkDbType = firstNonBlank(sink.get("dbType"));
            if (!sourceDbType.equalsIgnoreCase(sinkDbType)) {
                throw new IllegalArgumentException(
                        "FILE_SYNC incremental mode requires the same source and target datasource type");
            }
            if (!String.valueOf(source.get("dataSourceId"))
                    .equals(String.valueOf(sink.get("dataSourceId")))) {
                throw new IllegalArgumentException(
                        "FILE_SYNC incremental mode requires the same source and target datasource");
            }
            if (isObjectStorageDbType(sourceDbType) || isObjectStorageDbType(sinkDbType)) {
                requireSeaTunnel300(command);
            }
        }
    }

    private void requireSeaTunnel300(JobDefinitionSaveCommand command) {
        String engineVersion = resolveEngineVersion(command);
        if (!"3.0.0".equals(engineVersion)) {
            throw new IllegalArgumentException(
                    "S3File incremental update sync requires SeaTunnel Engine 3.0.0");
        }
    }

    private String resolveEngineVersion(JobDefinitionSaveCommand command) {
        if (jobRuntimeContextFactory == null || command == null) {
            return null;
        }
        return jobRuntimeContextFactory.create(command).getEngineVersion();
    }

    private static boolean isObjectStorageDbType(String dbType) {
        return "S3".equalsIgnoreCase(dbType) || "MINIO".equalsIgnoreCase(dbType);
    }

    private void requireFileDbType(Map<String, Object> config, String role) {
        String dbType = String.valueOf(config.get("dbType"));
        if (!"FTP".equalsIgnoreCase(dbType)
                && !"SFTP".equalsIgnoreCase(dbType)
                && !"S3".equalsIgnoreCase(dbType)
                && !"MINIO".equalsIgnoreCase(dbType)) {
            throw new IllegalArgumentException(
                    "FILE_SYNC " + role + " dbType must be FTP, SFTP, S3, or MINIO");
        }
    }

    private void requireIncrementalDbType(Map<String, Object> config, String role) {
        String dbType = String.valueOf(config.get("dbType"));
        if (!"FTP".equalsIgnoreCase(dbType)
                && !"SFTP".equalsIgnoreCase(dbType)
                && !"S3".equalsIgnoreCase(dbType)
                && !"MINIO".equalsIgnoreCase(dbType)) {
            throw new IllegalArgumentException(
                    "FILE_SYNC incremental mode supports FTP, SFTP, S3, or MINIO; "
                            + role + " dbType=" + dbType);
        }
    }

    private void validateWebUploadSingleSource(Map<String, Object> workflow) {
        Map<String, Object> source = findConfig(workflow, "source");
        if (isWebUploadSource(workflow)) {
            LocalFileSourceValidator.validate(source);
        }
    }

    private boolean isWebUploadSource(Map<String, Object> workflow) {
        Map<String, Object> source = findConfig(workflow, "source");
        return "WEB_UPLOAD".equalsIgnoreCase(firstNonBlank(
                source.get("sourceMode"), source.get("source_mode")));
    }

    private boolean isFileResourceSource(Map<String, Object> workflow) {
        Map<String, Object> source = findMergedConfig(workflow, "source");
        return "FILE_RESOURCE".equalsIgnoreCase(firstNonBlank(
                source.get("sourceMode"), source.get("source_mode")));
    }

    private void validateIncremental(Map<String, Object> workflow,
                                     JobDefinitionSaveCommand command) {
        if (!(command instanceof org.apache.seatunnel.web.spi.bean.dto.command.BatchJobSaveCommand)) {
            throw new IllegalArgumentException("GUIDE_SINGLE_INCREMENTAL must be a batch job");
        }

        JobScheduleConfig schedule =
                ((org.apache.seatunnel.web.spi.bean.dto.command.BatchJobSaveCommand) command).getSchedule();
        if (schedule == null) {
            throw new IllegalArgumentException("单表增量任务必须配置定时调度");
        }
        if (schedule.resolveExecutionMode() != TaskExecutionMode.AUTO
                || StringUtils.isBlank(schedule.getCronExpression())) {
            throw new IllegalArgumentException("单表增量任务必须使用自动调度并配置有效 Cron");
        }

        Map<String, Object> source = findConfig(workflow, "source");
        Map<String, Object> sink = findMergedConfig(workflow, "sink");
        if (source.isEmpty() || sink.isEmpty()) {
            throw new IllegalArgumentException("单表增量任务必须包含一个来源和一个目标");
        }

        JobScheduleConfig.IncrementalConfig incremental =
                IncrementalConfigResolver.resolve(workflow, schedule);
        if (incremental == null || !Boolean.TRUE.equals(incremental.getEnabled())) {
            throw new IllegalArgumentException("单表增量任务必须启用增量配置");
        }
        String fieldName = incremental.getWatermarkColumn();
        String startValue = incremental.getInitialWatermark();
        String sourceDbType = firstNonBlank(source.get("dbType"), source.get("sourceDbType"));
        boolean httpSource = "HTTP".equalsIgnoreCase(sourceDbType);
        if (httpSource) {
            validateHttpIncremental(source, IncrementalConfigResolver.sourceIncrementalConfig(workflow));
        } else if (IncrementalConfigResolver.hasCanonicalSourceConfig(workflow)) {
            Map<String, Object> sourceIncremental =
                    IncrementalConfigResolver.sourceIncrementalConfig(workflow);
            if (!Boolean.TRUE.equals(booleanValue(sourceIncremental.get("enabled")))) {
                throw new IllegalArgumentException("增量配置未启用");
            }
            fieldName = firstNonBlank(sourceIncremental.get("fieldName"));
            startValue = firstNonBlank(sourceIncremental.get("startValue"));
            if (StringUtils.isBlank(fieldName)) {
                throw new IllegalArgumentException("请选择增量识别字段");
            }
            if (StringUtils.isBlank(startValue)) {
                throw new IllegalArgumentException("请选择增量起始值");
            }
            parseStrictDateTime(startValue, "增量起始值");
            validateTemporalField(workflow, fieldName);
        } else {
            parseDateTime(startValue, "增量起始值");
        }
        if (!httpSource && !isIdentifier(fieldName)) {
            throw new IllegalArgumentException("增量识别字段必须是合法字段名");
        }
        int safetyDelay = valueOrDefault(incremental.getSafetyDelaySeconds(), 0);
        int overlap = valueOrDefault(incremental.getOverlapSeconds(), 0);
        int maxWindow = valueOrDefault(incremental.getMaxWindowSeconds(), 1800);
        if (!httpSource && !JDBC_DB_TYPES.contains(sourceDbType.toUpperCase(Locale.ROOT))) {
            throw new IllegalArgumentException("单表增量任务来源必须是 JDBC 数据源");
        }
        if (safetyDelay < 0 || overlap < 0 || maxWindow <= 0 || overlap >= maxWindow) {
            throw new IllegalArgumentException("增量任务运行参数不合法");
        }
        if (!httpSource) {
            String sql = firstNonBlank(source.get("sql"), source.get("query"));
            String table = firstNonBlank(source.get("table"), source.get("table_path"));
            if (sql.isEmpty() && table.isEmpty()) {
                throw new IllegalArgumentException("增量来源必须配置表或 SQL");
            }
            if (!sql.isEmpty()
                    && (!sql.contains("${window_start}") || !sql.contains("${window_end}"))) {
                throw new IllegalArgumentException("增量 SQL 必须包含 ${window_start} 和 ${window_end}");
            }
        }
        String writeMode = firstNonBlank(sink.get("writeMode"), sink.get("data_save_mode"));
        String primaryKey = firstNonBlank(sink.get("primaryKey"), sink.get("primary_keys"));
        boolean httpAppend = httpSource && "append".equalsIgnoreCase(writeMode);
        if (httpAppend) {
            String sinkDbType = firstNonBlank(sink.get("dbType"), sink.get("sourceDbType"));
            if (!JDBC_DB_TYPES.contains(sinkDbType.toUpperCase(Locale.ROOT))) {
                throw new IllegalArgumentException("HTTP 单表增量追加写入仅支持 JDBC 目标");
            }
        } else if (!"upsert".equalsIgnoreCase(writeMode) || primaryKey.isEmpty()) {
            throw new IllegalArgumentException("增量任务目标必须配置 Upsert 写入模式和主键");
        }
    }

    private void validateHttpIncremental(Map<String, Object> source,
                                         Map<String, Object> sourceIncremental) {
        if (!sourceIncremental.isEmpty()
                && !Boolean.TRUE.equals(booleanValue(sourceIncremental.get("enabled")))) {
            throw new IllegalArgumentException("HTTP 增量配置未启用");
        }

        Object configuredFormat = sourceIncremental.get("timeFormat");
        String timeFormat = firstNonBlank(configuredFormat);
        if (configuredFormat != null && timeFormat.isEmpty()) {
            throw new IllegalArgumentException("请填写 HTTP 增量时间格式");
        }
        try {
            // Use exactly the same LocalDateTime formatter as previews and scheduled runs.
            IncrementalSqlRenderer.format(LocalDateTime.of(2000, 1, 2, 3, 4, 5, 123_456_789), timeFormat);
        } catch (IllegalArgumentException error) {
            throw new IllegalArgumentException("HTTP 增量时间格式不合法: " + timeFormat, error);
        }

        String fieldName = firstNonBlank(sourceIncremental.get("fieldName"));
        // A response may not expose a time field. In that case the runtime
        // uses the schedule window as start/end and no watermark is needed.
        if (StringUtils.isNotBlank(fieldName)) {
            String format = firstNonBlank(source.get("format"), "text").toLowerCase(Locale.ROOT);
            if (!"json".equals(format)) {
                throw new IllegalArgumentException("HTTP 增量任务响应格式必须为 JSON，才能识别代表时间字段");
            }
            if (StringUtils.isBlank(firstNonBlank(source.get("contentField"), source.get("content_field")))) {
                throw new IllegalArgumentException("HTTP 增量任务必须配置响应内容字段");
            }
            validateHttpTemporalField(source, fieldName);
        }

        String method = firstNonBlank(source.get("method"), "GET").toUpperCase(Locale.ROOT);
        if (!"GET".equals(method) && !"POST".equals(method)) {
            throw new IllegalArgumentException("HTTP 增量请求方法只支持 GET 或 POST");
        }
        if (StringUtils.isBlank(firstNonBlank(source.get("path")))) {
            throw new IllegalArgumentException("HTTP 增量任务必须配置请求相对路径");
        }
    }

    private void validateHttpTemporalField(Map<String, Object> source, String fieldName) {
        Object rawSchema = source.get("schema");
        if (!(rawSchema instanceof Map<?, ?> schema)) {
            throw new IllegalArgumentException("HTTP 增量任务必须先生成响应 Schema");
        }
        Object rawFields = schema.get("fields");
        if (!(rawFields instanceof Map<?, ?> fields) || fields.isEmpty()) {
            throw new IllegalArgumentException("HTTP 增量任务必须先生成响应 Schema 字段");
        }

        Object rawType = fields.get(fieldName);
        if (rawType == null) {
            for (Map.Entry<?, ?> entry : fields.entrySet()) {
                if (fieldName.equalsIgnoreCase(String.valueOf(entry.getKey()))) {
                    rawType = entry.getValue();
                    break;
                }
            }
        }
        String type = firstNonBlank(rawType).toUpperCase(Locale.ROOT);
        if (StringUtils.isBlank(type)) {
            throw new IllegalArgumentException("代表时间字段必须选择 SeaTunnel 时间类型");
        }
        if (!type.contains("DATE") && !type.contains("TIME") && !type.contains("TIMESTAMP")) {
            throw new IllegalArgumentException("HTTP 代表时间字段必须是 DATE、TIME 或 TIMESTAMP 类型");
        }
    }

    private void validateTemporalField(Map<String, Object> workflow, String fieldName) {
        Map<String, Object> node = WorkflowNodeHelper.findFirstNodeByType(workflow, "source");
        Map<String, Object> data = WorkflowNodeHelper.safeMap(node.get("data"));
        Map<String, Object> meta = WorkflowNodeHelper.safeMap(data.get("meta"));
        Object rawSchema = meta.get("outputSchema");
        if (!(rawSchema instanceof List) || ((List<?>) rawSchema).isEmpty()) {
            throw new IllegalArgumentException("请先完成源端字段解析，再选择增量识别字段");
        }

        for (Object rawColumn : (List<?>) rawSchema) {
            if (!(rawColumn instanceof Map)) {
                continue;
            }
            Map<?, ?> column = (Map<?, ?>) rawColumn;
            String name = firstNonBlank(
                    column.get("originFieldName"),
                    column.get("fieldName"),
                    column.get("name")
            );
            if (!fieldName.equalsIgnoreCase(name)) {
                continue;
            }
            String type = firstNonBlank(
                    column.get("type"),
                    column.get("fieldType"),
                    column.get("dataType")
            ).toUpperCase(Locale.ROOT);
            if (!type.contains("DATE") && !type.contains("TIME") && !type.contains("TIMESTAMP")) {
                throw new IllegalArgumentException("增量识别字段必须是 DATE、DATETIME 或 TIMESTAMP 等时间类型");
            }
            return;
        }
        throw new IllegalArgumentException("增量识别字段不存在于当前字段解析结果");
    }

    private static final Set<String> JDBC_DB_TYPES = new HashSet<>(Set.of(
            "JDBC", "MYSQL", "ORACLE", "POSTGRE_SQL", "ZEONEDB", "DORIS", "KINGBASE", "DAMENG", "VASTBASE", "H2"));

    private Map<String, Object> findConfig(Map<String, Object> workflow, String nodeType) {
        Map<String, Object> node = WorkflowNodeHelper.findFirstNodeByType(workflow, nodeType);
        Map<String, Object> data = WorkflowNodeHelper.safeMap(node.get("data"));
        Map<String, Object> config = WorkflowNodeHelper.safeMap(data.get("config"));
        return config.isEmpty() ? data : config;
    }

    private Map<String, Object> findMergedConfig(Map<String, Object> workflow, String nodeType) {
        Map<String, Object> node = WorkflowNodeHelper.findFirstNodeByType(workflow, nodeType);
        Map<String, Object> data = WorkflowNodeHelper.safeMap(node.get("data"));
        Map<String, Object> config = WorkflowNodeHelper.safeMap(data.get("config"));
        Map<String, Object> merged = new HashMap<>(data);
        merged.putAll(config);
        return merged;
    }

    private String firstNonBlank(Object... values) {
        if (values == null) {
            return "";
        }
        for (Object value : values) {
            if (value != null && !String.valueOf(value).trim().isEmpty()) {
                return String.valueOf(value).trim();
            }
        }
        return "";
    }

    private boolean isIdentifier(String value) {
        return value != null && value.matches("[A-Za-z_][A-Za-z0-9_]*");
    }

    private int valueOrDefault(Integer value, int defaultValue) {
        return value == null ? defaultValue : value;
    }

    private Boolean booleanValue(Object value) {
        if (value instanceof Boolean) {
            return (Boolean) value;
        }
        return value == null ? null : Boolean.valueOf(String.valueOf(value));
    }

    private void parseStrictDateTime(String value, String field) {
        if (value == null || value.trim().isEmpty()) {
            throw new IllegalArgumentException(field + "不能为空");
        }
        try {
            LocalDateTime.parse(value.trim(), STRICT_DATE_TIME_FORMATTER);
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException(field + "格式必须是 yyyy-MM-dd HH:mm:ss");
        }
    }

    private void parseDateTime(String value, String field) {
        if (value == null || value.trim().isEmpty()) {
            throw new IllegalArgumentException(field + "不能为空");
        }
        try {
            LocalDateTime.parse(value.trim(), DateTimeFormatter.ISO_LOCAL_DATE_TIME);
        } catch (DateTimeParseException e) {
            try {
                LocalDateTime.parse(value.trim(), DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss[.SSSSSS]"));
            } catch (DateTimeParseException ignored) {
                throw new IllegalArgumentException(field + "格式必须是 yyyy-MM-dd HH:mm:ss");
            }
        }
    }
}
