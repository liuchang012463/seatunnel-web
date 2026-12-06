package org.apache.seatunnel.web.api.metadata;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataClient;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataColumn;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataColumnProfile;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataDatabase;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataDatabaseSchema;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataPage;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataTable;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataTableConstraint;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataTableProfile;
import org.apache.seatunnel.web.api.service.DataSourceCatalogService;
import org.apache.seatunnel.web.common.QueryResult;
import org.apache.seatunnel.web.common.enums.DataSourceLifecycleStatus;
import org.apache.seatunnel.web.common.enums.MetadataDesiredState;
import org.apache.seatunnel.web.common.enums.MetadataRunStatus;
import org.apache.seatunnel.web.common.enums.MetadataSyncStatus;
import org.apache.seatunnel.web.common.utils.MetadataStableName;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.DataSource;
import org.apache.seatunnel.web.dao.entity.MetadataSourceBinding;
import org.apache.seatunnel.web.dao.repository.DataSourceDao;
import org.apache.seatunnel.web.dao.repository.MetadataBindingDao;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationColumnProfileVO;
import org.apache.seatunnel.web.spi.bean.dto.DataExplorationMetadataUpdateDTO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationColumnVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationConstraintVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationDatabaseVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationErColumnVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationErDiagramVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationErEdgeVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationErEndpointVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationErNodeVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationProfileVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationMetadataJobVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationSchemaVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationTableDetailVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationTableMetricsVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationTablePageVO;
import org.apache.seatunnel.web.spi.bean.vo.DataExplorationTableVO;
import org.apache.seatunnel.web.spi.enums.DbType;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * OpenMetadata exploration facade. Database/schema/table/profile details are
 * transient projections; none are copied into SeaTunnel Web tables. The
 * mutable methods below still write only through the official SDK boundary.
 */
@Slf4j
@Service
public class DataExplorationService {

    private static final Set<DbType> TABLE_CONNECTORS = EnumSet.of(
            DbType.MYSQL, DbType.POSTGRE_SQL, DbType.ZEONEDB, DbType.JDBC, DbType.DORIS,
            DbType.ORACLE, DbType.DAMENG, DbType.KINGBASE, DbType.VASTBASE);

    private static final int MAX_OM_PAGE_SIZE = 1000;
    private static final int MAX_OM_PAGES = 10_000;
    private static final int PROFILE_LOOKUP_CONCURRENCY = 8;
    private static final ExecutorService PROFILE_LOOKUP_EXECUTOR = Executors.newFixedThreadPool(
            PROFILE_LOOKUP_CONCURRENCY,
            runnable -> {
                Thread thread = new Thread(runnable, "metadata-exploration-profile");
                thread.setDaemon(true);
                return thread;
            });

    private final DataSourceDao dataSourceDao;
    private final MetadataBindingDao metadataBindingDao;
    private final OpenMetadataClient openMetadataClient;
    private final DataSourceCatalogService dataSourceCatalogService;
    private final OpenMetadataConfigResolver configResolver;
    private final MetadataCompletionService metadataCompletionService;
    private final OmReadCache omReadCache;

    /** Constructor used by the Spring application. */
    @Autowired
    public DataExplorationService(
            DataSourceDao dataSourceDao,
            MetadataBindingDao metadataBindingDao,
            OpenMetadataClient openMetadataClient,
            DataSourceCatalogService dataSourceCatalogService,
            OpenMetadataConfigResolver configResolver,
            MetadataCompletionService metadataCompletionService,
            OmReadCache omReadCache) {
        this.dataSourceDao = dataSourceDao;
        this.metadataBindingDao = metadataBindingDao;
        this.openMetadataClient = openMetadataClient;
        this.dataSourceCatalogService = dataSourceCatalogService;
        this.configResolver = configResolver;
        this.metadataCompletionService = metadataCompletionService;
        this.omReadCache = omReadCache == null ? OmReadCache.disabled() : omReadCache;
    }

    /** Compatibility constructor for callers that do not use completion jobs. */
    public DataExplorationService(
            DataSourceDao dataSourceDao,
            MetadataBindingDao metadataBindingDao,
            OpenMetadataClient openMetadataClient,
            DataSourceCatalogService dataSourceCatalogService,
            OpenMetadataConfigResolver configResolver) {
        this(dataSourceDao, metadataBindingDao, openMetadataClient, dataSourceCatalogService,
                configResolver, null, OmReadCache.disabled());
    }

    /** Backward-compatible constructor that accepts env-style properties. */
    public DataExplorationService(
            DataSourceDao dataSourceDao,
            MetadataBindingDao metadataBindingDao,
            OpenMetadataClient openMetadataClient,
            DataSourceCatalogService dataSourceCatalogService,
            OpenMetadataProperties openMetadataProperties) {
        this(dataSourceDao, metadataBindingDao, openMetadataClient, dataSourceCatalogService,
                OpenMetadataConfigResolver.fixed(openMetadataProperties), null, OmReadCache.disabled());
    }

    /** Test-friendly constructor that enables the explicitly requested facade. */
    public DataExplorationService(
            DataSourceDao dataSourceDao,
            MetadataBindingDao metadataBindingDao,
            OpenMetadataClient openMetadataClient,
            DataSourceCatalogService dataSourceCatalogService) {
        this(dataSourceDao, metadataBindingDao, openMetadataClient, dataSourceCatalogService,
                OpenMetadataConfigResolver.fixed(enabledProperties()), null, OmReadCache.disabled());
    }

    public static boolean supportsTableExploration(DbType type) {
        return TABLE_CONNECTORS.contains(type);
    }

    public List<DataExplorationDatabaseVO> listDatabases(Long dataSourceId) {
        ExplorationContext context = context(dataSourceId);
        openMetadataClient.requireExplorationServiceDomain(context.serviceFqn());
        String cacheScopeKey = openMetadataClient.cacheScopeKey();
        List<DataExplorationDatabaseVO> result = new ArrayList<>();
        for (OpenMetadataDatabase database : collectPages(
                after -> omReadCache.databases(
                        context.serviceFqn(), cacheScopeKey, MAX_OM_PAGE_SIZE, after,
                        () -> openMetadataClient.listDatabasesPage(
                                context.serviceFqn(), MAX_OM_PAGE_SIZE, after)))) {
            if (!ownedDatabase(context, database)) {
                continue;
            }
            DataExplorationDatabaseVO item = new DataExplorationDatabaseVO();
            item.setId(database.id());
            item.setFullyQualifiedName(database.fullyQualifiedName());
            item.setName(lastPart(database.fullyQualifiedName()));
            result.add(item);
        }
        if (result.isEmpty()) {
            reportMissingScan(context.scanStatus(), context.scanError());
        }
        return result;
    }

    public List<DataExplorationSchemaVO> listSchemas(Long dataSourceId, String databaseFqn) {
        ExplorationContext context = context(dataSourceId);
        OpenMetadataDatabase database = requireOwnedDatabase(context, databaseFqn);
        String cacheScopeKey = openMetadataClient.cacheScopeKey();
        List<DataExplorationSchemaVO> result = new ArrayList<>();
        for (OpenMetadataDatabaseSchema schema : collectPages(
                after -> omReadCache.schemas(
                        database.fullyQualifiedName(), cacheScopeKey, MAX_OM_PAGE_SIZE, after,
                        () -> openMetadataClient.listSchemasPage(
                                database.fullyQualifiedName(), MAX_OM_PAGE_SIZE, after)))) {
            if (!ownedSchema(context, database, schema)) {
                continue;
            }
            DataExplorationSchemaVO item = new DataExplorationSchemaVO();
            item.setId(schema.getId());
            item.setName(blankToDefault(schema.getName(), lastPart(schema.getFullyQualifiedName())));
            item.setFullyQualifiedName(schema.getFullyQualifiedName());
            item.setDatabaseFullyQualifiedName(database.fullyQualifiedName());
            result.add(item);
        }
        if (result.isEmpty()) {
            reportMissingScan(context.scanStatus(), context.scanError());
        } else if (result.size() > 1) {
            markSchemasWithTables(context, database.fullyQualifiedName(), cacheScopeKey, result);
        }
        return result;
    }

    private void markSchemasWithTables(ExplorationContext context, String databaseFqn, String scope,
                                       List<DataExplorationSchemaVO> schemas) {
        // One small database-wide page provides positive hints without fetching
        // every schema's table list. Missing hints do not mean a schema is empty.
        int sampleSize = 25;
        try {
            OpenMetadataPage<OpenMetadataTable> page = omReadCache.tablesByDatabase(databaseFqn, scope,
                    false, sampleSize, null, () -> openMetadataClient.listTablesByDatabasePage(
                            databaseFqn, false, sampleSize, null));
            if (page != null) {
                Set<String> nonEmpty = new HashSet<>();
                for (OpenMetadataTable table : safe(page.data())) {
                    if (table != null && context.serviceFqn().equals(tableService(table))
                            && databaseFqn.equals(OpenMetadataFqn.parent(OpenMetadataFqn.parent(table.getFullyQualifiedName())))) {
                        nonEmpty.add(tableSchema(table));
                    }
                }
                for (DataExplorationSchemaVO schema : schemas) {
                    if (nonEmpty.contains(schema.getFullyQualifiedName())) {
                        schema.setHasTables(true);
                    }
                }
            }
        } catch (MetadataIntegrationException error) {
            // An unavailable hint must not hide valid Schema records.
            log.debug("Could not load exploration table hints, dataSourceId={}, code={}",
                    context.dataSourceId(), error.getErrorCode());
        }
    }

    private static void reportMissingScan(MetadataRunStatus status, String scanError) {
        if (status == null || status == MetadataRunStatus.SUCCESS) {
            return;
        }
        String reason = switch (status) {
            case NEVER -> "数据源尚未完成首次元数据扫描，请先发起扫描，完成后刷新。";
            case QUEUED, RUNNING -> "元数据扫描正在进行，完成后刷新即可查看数据库与表。";
            case FAILED -> switch (scanError == null ? "" : scanError) {
                case "SOURCE_CONNECTION_ERROR" -> "上次元数据扫描失败：无法连接数据源，请检查连接后重试。";
                case "OM_PIPELINE_TRIGGER_ERROR" -> "上次元数据扫描失败：扫描任务未能启动，请检查探查引擎后重试。";
                default -> "上次元数据扫描失败，请在数据探查任务中查看运行记录并重试。";
            };
            default -> "暂未确认上次扫描结果，请检查数据探查任务的运行记录后刷新。";
        };
        throw new MetadataIntegrationException(MetadataErrorCode.OM_SERVICE_SYNC_ERROR, reason);
    }

    public DataExplorationTablePageVO listTables(
            Long dataSourceId,
            String databaseFqn,
            String schemaFqn,
            int pageNo,
            int pageSize) {
        ExplorationContext context = context(dataSourceId);
        OpenMetadataDatabase database = requireOwnedDatabase(context, databaseFqn);
        requireOwnedSchema(context, database, schemaFqn);
        int safePageNo = Math.max(1, pageNo);
        int safePageSize = Math.max(1, Math.min(pageSize, 100));
        int offset = (safePageNo - 1) * safePageSize;
        int pageLimit = Math.min(MAX_OM_PAGE_SIZE, Math.max(safePageSize, safePageNo * safePageSize));
        String cacheScopeKey = openMetadataClient.cacheScopeKey();
        List<OpenMetadataTable> selectedTables = new ArrayList<>();
        long[] matched = {0L};
        long[] total = {0L};
        String after = null;
        Set<String> seen = new HashSet<>();
        for (int pageNumber = 0; pageNumber < MAX_OM_PAGES; pageNumber++) {
            final String cursor = after;
            OpenMetadataPage<OpenMetadataTable> page = omReadCache.tables(
                    schemaFqn, cacheScopeKey, true, pageLimit, cursor,
                    () -> openMetadataClient.listTablesPage(schemaFqn, true, pageLimit, cursor));
            if (page == null) {
                break;
            }
            total[0] = Math.max(total[0], page.total());
            for (OpenMetadataTable table : safe(page.data())) {
                if (table == null || !context.serviceFqn().equals(tableService(table))
                        || !schemaFqn.equals(tableSchema(table))
                        || !schemaFqn.equals(OpenMetadataFqn.parent(table.getFullyQualifiedName()))) {
                    continue;
                }
                if (matched[0] >= offset && selectedTables.size() < safePageSize) {
                    selectedTables.add(table);
                }
                matched[0]++;
            }
            String next = page.after();
            boolean enough = selectedTables.size() >= safePageSize && total[0] > 0;
            if (enough || next == null || next.isBlank() || !seen.add(next)) {
                break;
            }
            after = next;
        }
        // A scan can publish the database and schema before its tables. Do not
        // confuse that intermediate empty first page with a completed empty schema.
        if (safePageNo == 1 && matched[0] == 0) {
            reportMissingScan(context.scanStatus(), context.scanError());
        }
        List<CompletableFuture<DataExplorationTableVO>> tableRows = selectedTables.stream()
                .map(table -> CompletableFuture.supplyAsync(
                        () -> toTable(table, latestProfile(table, cacheScopeKey)), PROFILE_LOOKUP_EXECUTOR))
                .toList();
        List<DataExplorationTableVO> records = new ArrayList<>(tableRows.size());
        for (CompletableFuture<DataExplorationTableVO> tableRow : tableRows) {
            records.add(tableRow.join());
        }
        DataExplorationTablePageVO page = new DataExplorationTablePageVO();
        page.setRecords(records);
        page.setTotal(total[0] > 0 ? total[0] : matched[0]);
        page.setPageNo(safePageNo);
        page.setPageSize(safePageSize);
        return page;
    }

    public DataExplorationTableDetailVO getTable(Long dataSourceId, String tableId) {
        ExplorationContext context = context(dataSourceId);
        OpenMetadataTable table = requireOwnedTable(context, tableId);
        return toTableDetail(table, openMetadataClient.cacheScopeKey());
    }

    /** Updates only explicitly supplied governance fields on an owned table. */
    public DataExplorationTableDetailVO updateMetadata(
            Long dataSourceId, String tableId, DataExplorationMetadataUpdateDTO request) {
        ExplorationContext context = context(dataSourceId);
        OpenMetadataTable table = requireOwnedTable(context, tableId);
        if (request == null) {
            throw invalid("metadata");
        }
        ObjectMapper mapper = new ObjectMapper();
        ArrayNode patch = mapper.createArrayNode();
        if (request.getDisplayName() != null) {
            addPatch(patch, "add", "/displayName", mapper.getNodeFactory().textNode(request.getDisplayName().trim()));
        }
        if (request.getDescription() != null) {
            addPatch(patch, "add", "/description", mapper.getNodeFactory().textNode(request.getDescription()));
        }
        if (request.getRetentionPeriod() != null) {
            addPatch(patch, request.getRetentionPeriod().isBlank() ? "replace" : "add", "/retentionPeriod",
                    request.getRetentionPeriod().isBlank()
                    ? mapper.getNodeFactory().nullNode()
                    : mapper.getNodeFactory().textNode(request.getRetentionPeriod().trim()));
        }
        if (request.getTags() != null) {
            ArrayNode tags = mapper.createArrayNode();
            for (String tag : request.getTags()) {
                if (tag == null || tag.isBlank()) {
                    continue;
                }
                ObjectNode tagValue = mapper.createObjectNode();
                tagValue.put("tagFQN", tag.trim());
                tagValue.put("labelType", "Manual");
                tagValue.put("state", "Confirmed");
                tags.add(tagValue);
            }
            addPatch(patch, "replace", "/tags", tags);
        }
        if (request.getDomainId() != null) {
            ArrayNode domains = mapper.createArrayNode();
            if (!request.getDomainId().isBlank()) {
                ObjectNode domain = mapper.createObjectNode();
                domain.put("id", request.getDomainId().trim());
                domain.put("type", "domain");
                domains.add(domain);
            }
            addPatch(patch, "add", "/domains", domains);
        }
        if (patch.isEmpty()) {
            throw invalid("metadata must contain at least one editable field");
        }
        OpenMetadataTable updated = openMetadataClient.patchTable(table.getId(), patch);
        return toTableDetail(
                updated == null ? requireOwnedTable(context, tableId) : updated,
                openMetadataClient.cacheScopeKey());
    }

    /** Starts the asynchronous description completion task for one owned table. */
    public DataExplorationMetadataJobVO startMetadataCompletion(Long dataSourceId, String tableId) {
        ExplorationContext context = context(dataSourceId);
        OpenMetadataTable table = requireOwnedTable(context, tableId);
        return requireMetadataCompletionService().submit(dataSourceId, table);
    }

    /** Reads a completion task only in the context of its owned source/table. */
    public DataExplorationMetadataJobVO getMetadataCompletion(
            Long dataSourceId, String tableId, String jobId) {
        ExplorationContext context = context(dataSourceId);
        OpenMetadataTable table = requireOwnedTable(context, tableId);
        DataExplorationMetadataJobVO result = requireMetadataCompletionService()
                .getJob(jobId, dataSourceId, tableId, table.getFullyQualifiedName());
        if (result == null) {
            throw invalid("metadata completion job does not belong to this table");
        }
        return result;
    }

    /**
     * Builds the same ER projection as the open_metadata_extension service,
     * but keeps the OpenMetadata call inside this application's official
     * 2.0.4 SDK boundary. Omitting the schema uses the Database table
     * collection directly, exactly as the extension endpoint does; a schema
     * FQN may be supplied for a smaller view.
     */
    public DataExplorationErDiagramVO getErDiagram(
            Long dataSourceId, String databaseFqn, String schemaFqn) {
        ExplorationContext context = context(dataSourceId);
        OpenMetadataDatabase database = requireOwnedDatabase(context, databaseFqn);
        String cacheScopeKey = openMetadataClient.cacheScopeKey();
        List<OpenMetadataTable> tables;
        if (schemaFqn == null || schemaFqn.isBlank()) {
            tables = collectPages(after -> omReadCache.tablesByDatabase(
                    database.fullyQualifiedName(), cacheScopeKey, true, MAX_OM_PAGE_SIZE, after,
                    () -> openMetadataClient.listTablesByDatabasePage(
                            database.fullyQualifiedName(), true, MAX_OM_PAGE_SIZE, after)));
        } else {
            requireOwnedSchema(context, database, schemaFqn);
            tables = collectPages(after -> omReadCache.tables(
                    schemaFqn, cacheScopeKey, true, MAX_OM_PAGE_SIZE, after,
                    () -> openMetadataClient.listTablesPage(schemaFqn, true, MAX_OM_PAGE_SIZE, after)));
        }

        Map<String, OpenMetadataTable> tablesByFqn = new LinkedHashMap<>();
        for (OpenMetadataTable table : tables) {
            if (table == null
                    || table.getFullyQualifiedName() == null
                    || !context.serviceFqn().equals(serviceFqn(table))) {
                continue;
            }
            String tableDatabaseFqn = table.getDatabaseFullyQualifiedName();
            if (tableDatabaseFqn != null
                    && !tableDatabaseFqn.isBlank()
                    && !database.fullyQualifiedName().equals(tableDatabaseFqn)) {
                continue;
            }
            tablesByFqn.putIfAbsent(table.getFullyQualifiedName(), table);
        }

        DataExplorationErDiagramVO result = new DataExplorationErDiagramVO();
        result.setDatabaseFqn(database.fullyQualifiedName());
        result.setSchemaFullyQualifiedName(schemaFqn);
        Map<String, String> nodeIdByFqn = new LinkedHashMap<>();
        for (OpenMetadataTable table : tablesByFqn.values()) {
            DataExplorationErNodeVO node = toErNode(table);
            result.getNodes().add(node);
            nodeIdByFqn.put(table.getFullyQualifiedName(), node.getId());
        }

        Set<String> seenEdgeIds = new HashSet<>();
        for (OpenMetadataTable table : tablesByFqn.values()) {
            for (OpenMetadataTableConstraint constraint : safe(table.getTableConstraints())) {
                if (!isForeignKey(constraint)) {
                    continue;
                }
                List<String> sourceColumns = safe(constraint.getColumns());
                List<String> referredColumns = safe(constraint.getReferredColumns());
                if (sourceColumns.isEmpty() || referredColumns.isEmpty()) {
                    continue;
                }
                String targetFqn = targetTableFqn(referredColumns, nodeIdByFqn);
                String targetNodeId = targetFqn == null ? null : nodeIdByFqn.get(targetFqn);
                if (targetNodeId == null || targetNodeId.equals(table.getId())) {
                    // The extension intentionally skips relationships that do
                    // not resolve to a table in the requested database.
                    continue;
                }
                List<String> targetColumns = referredColumns.stream()
                        .map(DataExplorationService::lastPart)
                        .filter(value -> !value.isBlank())
                        .toList();
                if (targetColumns.isEmpty()) {
                    continue;
                }
                String edgeId = "fk-" + table.getId() + "." + sourceColumns
                        + "->" + targetNodeId + "." + targetColumns;
                if (!seenEdgeIds.add(edgeId)) {
                    continue;
                }
                DataExplorationErEdgeVO edge = new DataExplorationErEdgeVO();
                edge.setId(edgeId);
                edge.setType("FOREIGN_KEY");
                edge.setSource(new DataExplorationErEndpointVO(table.getId(), sourceColumns));
                edge.setTarget(new DataExplorationErEndpointVO(targetNodeId, targetColumns));
                result.getEdges().add(edge);
            }
        }
        return result;
    }

    public DataExplorationProfileVO getProfile(Long dataSourceId, String tableId) {
        ExplorationContext context = context(dataSourceId);
        OpenMetadataTable table = requireOwnedTable(context, tableId);
        OpenMetadataTableProfile profile = omReadCache.latestProfile(
                table.getFullyQualifiedName(),
                openMetadataClient.cacheScopeKey(),
                () -> openMetadataClient.getLatestTableProfile(table.getFullyQualifiedName()));
        return toProfile(table, profile);
    }

    /**
     * Validates the OpenMetadata table service ownership before delegating to
     * the existing DataSource Catalog Top20 implementation. The caller cannot
     * override the table path with a different table id.
     */
    public QueryResult preview(Long dataSourceId, String tableId, Map<String, Object> requestBody) {
        ExplorationContext context = context(dataSourceId);
        OpenMetadataTable table = requireOwnedTable(context, tableId);
        Map<String, Object> request = requestBody == null
                ? new LinkedHashMap<>() : new LinkedHashMap<>(requestBody);
        request.put("read_mode", "TABLE");
        request.put("table_path", localTablePath(table));
        // Oracle (and other multi-schema) connections often omit schemaName and
        // only carry the login user. Pass OM schema explicitly so preview does
        // not fall back to the JDBC user as owner (e.g. SYSTEM.TEST_USER).
        String schemaName = localSchemaName(table);
        if (!schemaName.isBlank()) {
            request.put("schema_name", schemaName);
        }
        return dataSourceCatalogService.getTop20Data(dataSourceId, request);
    }

    private DataExplorationTableVO toTable(OpenMetadataTable table, OpenMetadataTableProfile profile) {
        DataExplorationTableVO result = new DataExplorationTableVO();
        result.setId(table.getId());
        result.setName(table.getName());
        result.setDisplayName(table.getDisplayName());
        result.setFullyQualifiedName(table.getFullyQualifiedName());
        result.setTableType(table.getTableType());
        result.setDescription(table.getDescription());
        result.setColumnCount(table.getColumns() == null ? 0 : table.getColumns().size());
        result.setRowCount(profiledRowCount(profile));
        result.setProfileAvailable(profile != null && profile.getTimestamp() != null);
        result.setProfileTime(profile == null ? null : profile.getTimestamp());
        return result;
    }

    private static Long profiledRowCount(OpenMetadataTableProfile profile) {
        Long rowCount = profile == null ? null : profile.getRowCount();
        // OpenMetadata uses negative row counts for unavailable measurements.
        return rowCount == null || rowCount < 0 ? null : rowCount;
    }

    private OpenMetadataTableProfile latestProfile(OpenMetadataTable table, String cacheScopeKey) {
        OpenMetadataTableProfile profile = table.getProfile();
        if (profile != null && profile.getTimestamp() != null) {
            return profile;
        }
        String fullyQualifiedName = table.getFullyQualifiedName();
        if (fullyQualifiedName == null || fullyQualifiedName.isBlank()) {
            return null;
        }
        try {
            return omReadCache.latestProfile(
                    fullyQualifiedName,
                    cacheScopeKey,
                    () -> openMetadataClient.getLatestTableProfile(fullyQualifiedName));
        } catch (Exception error) {
            log.warn("OpenMetadata table profile lookup failed: tableId={}, errorType={}",
                    table.getId(), error.getClass().getSimpleName());
            return null;
        }
    }

    private DataExplorationErNodeVO toErNode(OpenMetadataTable table) {
        DataExplorationErNodeVO node = new DataExplorationErNodeVO();
        node.setId(table.getId());
        node.setName(table.getName());
        node.setDisplayName(table.getDisplayName());
        node.setDescription(table.getDescription());
        node.setFullyQualifiedName(table.getFullyQualifiedName());

        Map<String, Set<String>> constraintByColumn = new LinkedHashMap<>();
        for (OpenMetadataColumn column : safe(table.getColumns())) {
            if (column != null && column.getName() != null) {
                constraintByColumn.put(column.getName().toLowerCase(Locale.ROOT), new java.util.LinkedHashSet<>());
                String columnConstraint = normalizeConstraint(column.getConstraint());
                if (!columnConstraint.isBlank()) {
                    constraintByColumn.get(column.getName().toLowerCase(Locale.ROOT)).add(columnConstraint);
                }
            }
        }
        for (OpenMetadataTableConstraint constraint : safe(table.getTableConstraints())) {
            if (constraint == null) {
                continue;
            }
            String constraintType = normalizeConstraint(constraint.getConstraintType());
            if (constraintType.isBlank()) {
                continue;
            }
            for (String columnName : safe(constraint.getColumns())) {
                Set<String> labels = constraintByColumn.get(
                        columnName == null ? "" : columnName.toLowerCase(Locale.ROOT));
                if (labels != null) {
                    labels.add(constraintType);
                }
            }
        }
        for (OpenMetadataColumn column : safe(table.getColumns())) {
            if (column == null || column.getName() == null) {
                continue;
            }
            DataExplorationErColumnVO item = new DataExplorationErColumnVO();
            item.setId(column.getFullyQualifiedName() == null
                    ? table.getFullyQualifiedName() + "." + column.getName()
                    : column.getFullyQualifiedName());
            item.setName(column.getName());
            item.setDisplayName(column.getDisplayName());
            item.setDescription(column.getDescription());
            item.setDataType(blankToDefault(column.getDataTypeDisplay(), column.getDataType()));
            item.setConstraints(new ArrayList<>(constraintByColumn.getOrDefault(
                    column.getName().toLowerCase(Locale.ROOT), Set.of())));
            node.getColumns().add(item);
        }
        return node;
    }

    private static boolean isForeignKey(OpenMetadataTableConstraint constraint) {
        return constraint != null && "FOREIGN_KEY".equals(normalizeConstraint(constraint.getConstraintType()));
    }

    private static String normalizeConstraint(String value) {
        if (value == null || value.isBlank()) {
            return "";
        }
        String normalized = value.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z]", "");
        return switch (normalized) {
            case "PRIMARYKEY" -> "PRIMARY_KEY";
            case "FOREIGNKEY" -> "FOREIGN_KEY";
            case "NOTNULL" -> "NOT_NULL";
            case "UNIQUE" -> "UNIQUE";
            default -> value.trim().toUpperCase(Locale.ROOT);
        };
    }

    private static String targetTableFqn(
            List<String> referredColumns, Map<String, String> nodeIdByFqn) {
        Set<String> candidates = new HashSet<>();
        for (String referredColumn : referredColumns) {
            if (referredColumn == null || referredColumn.isBlank()) {
                continue;
            }
            int separator = referredColumn.lastIndexOf('.');
            if (separator <= 0) {
                return null;
            }
            candidates.add(referredColumn.substring(0, separator));
        }
        if (candidates.size() != 1) {
            return null;
        }
        String candidate = candidates.iterator().next();
        return nodeIdByFqn.containsKey(candidate) ? candidate : null;
    }

    private static String serviceFqn(OpenMetadataTable table) {
        if (table == null) {
            return "";
        }
        return table.getServiceFullyQualifiedName() == null || table.getServiceFullyQualifiedName().isBlank()
                ? firstPart(table.getFullyQualifiedName()) : table.getServiceFullyQualifiedName();
    }

    private DataExplorationTableDetailVO toTableDetail(OpenMetadataTable table, String cacheScopeKey) {
        DataExplorationTableDetailVO result = new DataExplorationTableDetailVO();
        result.setId(table.getId());
        result.setName(table.getName());
        result.setDisplayName(table.getDisplayName());
        result.setFullyQualifiedName(table.getFullyQualifiedName());
        result.setTableType(table.getTableType());
        result.setDescription(table.getDescription());
        result.setRetentionPeriod(table.getRetentionPeriod());
        result.setServiceFullyQualifiedName(table.getServiceFullyQualifiedName());
        result.setDatabaseFullyQualifiedName(table.getDatabaseFullyQualifiedName());
        result.setSchemaFullyQualifiedName(table.getSchemaFullyQualifiedName());
        OpenMetadataTableProfile profile = latestProfile(table, cacheScopeKey);
        result.setRowCount(profiledRowCount(profile));
        result.setProfileAvailable(profile != null && profile.getTimestamp() != null);
        result.setProfileTime(profile == null ? null : profile.getTimestamp());
        result.setTags(new ArrayList<>(safe(table.getTags())));
        result.setDomains(new ArrayList<>(safe(table.getDomains())));
        List<DataExplorationColumnVO> columns = new ArrayList<>();
        for (OpenMetadataColumn column : safe(table.getColumns())) {
            DataExplorationColumnVO item = new DataExplorationColumnVO();
            item.setName(column.getName());
            item.setFullyQualifiedName(column.getFullyQualifiedName());
            item.setDataType(column.getDataType());
            item.setDataTypeDisplay(column.getDataTypeDisplay());
            item.setDataLength(column.getDataLength());
            item.setPrecision(column.getPrecision());
            item.setScale(column.getScale());
            item.setDescription(column.getDescription());
            item.setConstraint(column.getConstraint());
            item.setOrdinalPosition(column.getOrdinalPosition());
            columns.add(item);
        }
        result.setColumns(columns);
        List<DataExplorationConstraintVO> constraints = new ArrayList<>();
        for (OpenMetadataTableConstraint constraint : safe(table.getTableConstraints())) {
            DataExplorationConstraintVO item = new DataExplorationConstraintVO();
            item.setConstraintType(constraint.getConstraintType());
            item.setColumns(new ArrayList<>(safe(constraint.getColumns())));
            item.setReferredColumns(new ArrayList<>(safe(constraint.getReferredColumns())));
            item.setRelationshipType(constraint.getRelationshipType());
            constraints.add(item);
        }
        result.setTableConstraints(constraints);
        return result;
    }

    private MetadataCompletionService requireMetadataCompletionService() {
        if (metadataCompletionService == null) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.METADATA_COMPLETION_ERROR,
                    "Metadata completion service is not configured");
        }
        return metadataCompletionService;
    }

    private static void addPatch(ArrayNode patch, String operationName, String path, JsonNode value) {
        ObjectNode operation = patch.objectNode();
        operation.put("op", operationName);
        operation.put("path", path);
        operation.set("value", value);
        patch.add(operation);
    }

    private DataExplorationProfileVO toProfile(
            OpenMetadataTable table, OpenMetadataTableProfile profile) {
        DataExplorationProfileVO result = new DataExplorationProfileVO();
        if (profile == null) {
            result.setTable(null);
            result.setProfileTime(null);
        } else {
            result.setProfileTime(profile.getTimestamp());
            DataExplorationTableMetricsVO tableMetrics = new DataExplorationTableMetricsVO();
            tableMetrics.setRowCount(knownMetric(profile.getRowCount()));
            tableMetrics.setColumnCount(knownMetric(profile.getColumnCount()));
            tableMetrics.setSizeInByte(knownMetric(profile.getSizeInByte()));
            result.setTable(tableMetrics);
        }

        Map<String, OpenMetadataColumnProfile> profiles = safe(profile == null ? null : profile.getColumns()).stream()
                .filter(Objects::nonNull)
                .filter(item -> item.getName() != null)
                .collect(Collectors.toMap(item -> item.getName().toLowerCase(Locale.ROOT), Function.identity(), (left, right) -> left));
        for (OpenMetadataColumn column : safe(table.getColumns())) {
            OpenMetadataColumnProfile columnProfile = profiles.get(
                    column.getName() == null ? "" : column.getName().toLowerCase(Locale.ROOT));
            DataExplorationColumnProfileVO item = toColumnProfile(column, columnProfile, table.getTableConstraints());
            result.getColumns().add(item);
        }
        // A profile can contain a column that is not currently present in the
        // table response (for example while a metadata scan is converging).
        // Preserve the known profile instead of silently dropping its metrics.
        for (OpenMetadataColumnProfile columnProfile : profiles.values()) {
            boolean present = safe(table.getColumns()).stream()
                    .anyMatch(column -> columnProfile.getName().equalsIgnoreCase(column.getName()));
            if (!present) {
                result.getColumns().add(toColumnProfile(null, columnProfile, table.getTableConstraints()));
            }
        }
        return result;
    }

    private static Long knownMetric(Long value) {
        return value == null || value < 0 ? null : value;
    }

    private DataExplorationColumnProfileVO toColumnProfile(
            OpenMetadataColumn column,
            OpenMetadataColumnProfile profile,
            List<OpenMetadataTableConstraint> constraints) {
        DataExplorationColumnProfileVO result = new DataExplorationColumnProfileVO();
        result.setName(column == null ? profile == null ? null : profile.getName() : column.getName());
        result.setDataType(column == null ? null : column.getDataType());
        result.setConstraint(column == null ? null : column.getConstraint());
        if (profile != null) {
            result.setProfileTime(profile.getTimestamp());
            result.setValuesCount(profile.getValuesCount());
            result.setValidCount(profile.getValidCount());
            result.setDuplicateCount(profile.getDuplicateCount());
            result.setNullCount(profile.getNullCount());
            result.setMissingCount(profile.getMissingCount());
            result.setDistinctCount(profile.getDistinctCount());
            result.setUniqueCount(profile.getUniqueCount());
            result.setNullProportion(profile.getNullProportion());
            result.setDistinctProportion(profile.getDistinctProportion());
            result.setUniqueProportion(profile.getUniqueProportion());
            result.setMin(profile.getMin());
            result.setMax(profile.getMax());
            result.setMean(profile.getMean());
            result.setMinLength(profile.getMinLength());
            result.setMaxLength(profile.getMaxLength());
        }
        ExplorationQualityResult quality = DataExplorationQualityEvaluator.evaluate(
                result.getConstraint(), result.getName(), profile, constraints);
        result.setQualityStatus(quality.getQualityStatus());
        result.setQualityReason(quality.getQualityReason());
        return result;
    }

    private OpenMetadataDatabase requireOwnedDatabase(ExplorationContext context, String databaseFqn) {
        if (databaseFqn == null || databaseFqn.isBlank()) {
            throw invalid("databaseFqn");
        }
        OpenMetadataDatabase database = openMetadataClient.findDatabase(databaseFqn).orElse(null);
        if (!ownedDatabase(context, database) || !databaseFqn.equals(database.fullyQualifiedName())) {
            throw invalid("databaseFqn does not belong to this data source");
        }
        return database;
    }

    private boolean ownedDatabase(ExplorationContext context, OpenMetadataDatabase database) {
        if (database == null) {
            return false;
        }
        String serviceFqn = OpenMetadataFqn.firstPart(database.fullyQualifiedName());
        return context.serviceFqn().equals(serviceFqn)
                && context.serviceFqn().equals(blankToDefault(database.serviceFullyQualifiedName(), serviceFqn));
    }

    private void requireOwnedSchema(
            ExplorationContext context, OpenMetadataDatabase database, String schemaFqn) {
        if (schemaFqn == null || schemaFqn.isBlank()) {
            throw invalid("schemaFqn");
        }
        // A cached catalog can outlive a Domain change. Revalidate live before exposing
        // data for a caller-supplied Schema, even when the display pages are cached.
        boolean owned = collectPages(after -> openMetadataClient.listSchemasPage(
                        database.fullyQualifiedName(), MAX_OM_PAGE_SIZE, after)).stream()
                .anyMatch(schema -> ownedSchema(context, database, schema) && schemaFqn.equals(schema.getFullyQualifiedName()));
        if (!owned) {
            throw invalid("schemaFqn does not belong to this data source");
        }
    }

    private boolean ownedSchema(ExplorationContext context, OpenMetadataDatabase database,
                                OpenMetadataDatabaseSchema schema) {
        if (schema == null) {
            return false;
        }
        String schemaParent = OpenMetadataFqn.parent(schema.getFullyQualifiedName());
        return database.fullyQualifiedName().equals(schemaParent)
                && database.fullyQualifiedName().equals(blankToDefault(schema.getDatabaseFullyQualifiedName(), schemaParent))
                && context.serviceFqn().equals(blankToDefault(schema.getServiceFullyQualifiedName(),
                        OpenMetadataFqn.firstPart(schema.getFullyQualifiedName())));
    }

    private static String tableService(OpenMetadataTable table) {
        return blankToDefault(table.getServiceFullyQualifiedName(), OpenMetadataFqn.firstPart(table.getFullyQualifiedName()));
    }

    private static String tableSchema(OpenMetadataTable table) {
        return blankToDefault(table.getSchemaFullyQualifiedName(), OpenMetadataFqn.parent(table.getFullyQualifiedName()));
    }

    private OpenMetadataTable requireOwnedTable(ExplorationContext context, String tableId) {
        if (tableId == null || tableId.isBlank()) {
            throw invalid("tableId");
        }
        OpenMetadataTable table = openMetadataClient.getTable(tableId);
        if (table == null) {
            throw new ServiceException(org.apache.seatunnel.web.spi.enums.Status.DATASOURCE_TABLE_NOT_FOUND, tableId);
        }
        String serviceFqn = table.getServiceFullyQualifiedName();
        if (serviceFqn == null || serviceFqn.isBlank()) {
            serviceFqn = firstPart(table.getFullyQualifiedName());
        }
        if (!context.serviceFqn().equals(serviceFqn)) {
            throw invalid("table does not belong to this data source");
        }
        return table;
    }

    /** Resolves the root of a whole-service export without accepting a client-supplied FQN. */
    String exportServiceFqn(Long dataSourceId) {
        String fqn = context(dataSourceId).serviceFqn();
        if (OpenMetadataFqn.parts(fqn).size() != 1) {
            throw invalid("元数据绑定不是 service 层级");
        }
        return fqn;
    }

    private ExplorationContext context(Long dataSourceId) {
        if (!configResolver.isEnabled()) {
            throw invalid("OpenMetadata integration is disabled");
        }
        if (dataSourceId == null || dataSourceId <= 0) {
            throw invalid("dataSourceId");
        }
        DataSource source = dataSourceDao.queryById(dataSourceId);
        if (source == null || source.getStatus() == DataSourceLifecycleStatus.REVOKED) {
            throw invalid("data source is unavailable");
        }
        if (!supportsTableExploration(source.getDbType())) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.CONNECTOR_NOT_SUPPORTED,
                    "OpenMetadata 2.0.4 exploration is supported only for MYSQL, POSTGRE_SQL, ZEONEDB, JDBC(PostgreSQL), DORIS, ORACLE, DAMENG, KINGBASE and VASTBASE");
        }
        MetadataSourceBinding binding = metadataBindingDao.queryByDataSourceId(dataSourceId);
        if (binding == null
                || binding.getDesiredState() != MetadataDesiredState.ACTIVE
                || binding.getSyncStatus() != MetadataSyncStatus.READY) {
            if (binding != null && binding.getSyncStatus() == MetadataSyncStatus.ERROR) {
                throw invalid("数据源元数据同步失败，请检查探查引擎和数据源的同步状态。");
            }
            throw invalid("元数据同步尚未就绪，请等待同步完成后刷新。");
        }
        String serviceFqn = binding.getOmServiceFqn();
        if (serviceFqn == null || serviceFqn.isBlank()) {
            serviceFqn = MetadataStableName.serviceFqn(dataSourceId);
        }
        openMetadataClient.assertFixedVersion();
        return new ExplorationContext(dataSourceId, serviceFqn, binding.getScanStatus(), binding.getScanLastError());
    }

    private static String localTablePath(OpenMetadataTable table) {
        String tableName = blankToDefault(table.getName(), lastPart(table.getFullyQualifiedName()));
        if (tableName.indexOf('.') >= 0
                || tableName.indexOf('"') >= 0
                || tableName.indexOf('`') >= 0
                || !tableName.equals(tableName.trim())) {
            return "\"" + tableName.replace("\"", "\"\"") + "\"";
        }
        return tableName;
    }

    private static String localSchemaName(OpenMetadataTable table) {
        return lastPart(table.getSchemaFullyQualifiedName());
    }

    private static String firstPart(String value) {
        if (value == null) {
            return "";
        }
        int separator = value.indexOf('.');
        return separator < 0 ? value : value.substring(0, separator);
    }

    private static String lastPart(String value) {
        if (value == null || value.isBlank()) {
            return "";
        }
        int separator = value.lastIndexOf('.');
        return separator < 0 ? value : value.substring(separator + 1);
    }

    private static String blankToDefault(String value, String fallback) {
        return value == null || value.isBlank() ? fallback : value;
    }

    private static <T> List<T> safe(List<T> values) {
        return values == null ? Collections.emptyList() : values;
    }

    private static <T> List<T> collectPages(Function<String, OpenMetadataPage<T>> loader) {
        List<T> result = new ArrayList<>();
        String after = null;
        Set<String> seen = new HashSet<>();
        for (int pageNumber = 0; pageNumber < MAX_OM_PAGES; pageNumber++) {
            OpenMetadataPage<T> page = loader.apply(after);
            if (page == null) {
                break;
            }
            result.addAll(safe(page.data()));
            String next = page.after();
            if (next == null || next.isBlank() || !seen.add(next)) {
                break;
            }
            after = next;
        }
        return result;
    }

    private static ServiceException invalid(String field) {
        return new ServiceException(org.apache.seatunnel.web.spi.enums.Status.REQUEST_PARAMS_NOT_VALID_ERROR, field);
    }

    private static OpenMetadataProperties enabledProperties() {
        OpenMetadataProperties properties = new OpenMetadataProperties();
        properties.setEnabled(true);
        properties.setBaseUrl("http://openmetadata.test/api");
        properties.setToken("test-token");
        return properties;
    }

    private record ExplorationContext(Long dataSourceId, String serviceFqn, MetadataRunStatus scanStatus, String scanError) {
    }
}
