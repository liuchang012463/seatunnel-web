package org.apache.seatunnel.web.api.metadata.client;

import com.fasterxml.jackson.databind.JsonNode;
import org.apache.seatunnel.web.api.metadata.ExplorationAssetType;
import org.apache.seatunnel.web.api.metadata.MetadataServiceCategory;
import org.openmetadata.schema.api.lineage.EsLineageData;
import org.openmetadata.schema.type.EntityLineage;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/** OpenMetadata Server boundary. This interface deliberately exposes no Airflow API. */
public interface OpenMetadataClient {

    /** Reports an unavailable service scope to interactive exploration callers. */
    default void requireExplorationServiceDomain(String serviceFqn) {
        // Other client implementations may not configure a Domain scope.
    }

    void assertFixedVersion();

    /** Stable partition key for metadata caches that must not cross OM configuration scopes. */
    default String cacheScopeKey() {
        return "";
    }

    /** Reads Server and managed-ingestion health through OpenMetadata 2.0.4. */
    OpenMetadataHealth health();

    /** Reads direct asset edges indexed on targets in the specified OpenMetadata services. */
    List<EsLineageData> getAssetLineage(List<String> serviceFqns);

    /** Reads one hop in each direction, or returns null if the asset no longer exists. */
    EntityLineage getEntityLineage(String entityType, UUID entityId);

    Optional<OpenMetadataEntity> findDatabaseService(String fullyQualifiedName);

    Optional<OpenMetadataEntity> findService(MetadataServiceCategory category, String fullyQualifiedName);

    /** Lists Domain entities visible to the configured token through the official SDK. */
    List<OpenMetadataDomain> listDomains();

    /** Returns domains assigned to the user represented by the configured Bot token. */
    List<String> getBotDomainFqns();

    /** Returns a Domain visible to the configured token, or empty when it cannot be read. */
    Optional<OpenMetadataDomain> findDomain(String fullyQualifiedName);

    /**
     * Reads one cursor page of a non-relational asset collection. Topics, indexes,
     * containers, root directories/files, API collections and endpoints use this path.
     * {@code parentFqn} filters API endpoints by their collection; {@code root} selects
     * root-level drive entities.
     */
    OpenMetadataPage<OpenMetadataAsset> listAssetsPage(
            ExplorationAssetType type,
            String serviceFullyQualifiedName,
            String parentFullyQualifiedName,
            boolean root,
            int limit,
            String after);

    /** Reads one offset page of the child containers of a container. */
    OpenMetadataPage<OpenMetadataAsset> listContainerChildren(
            String parentFullyQualifiedName, int limit, int offset);

    /** Reads one cursor page of the files directly inside a directory. */
    OpenMetadataPage<OpenMetadataAsset> listFilesInDirectory(
            String directoryFullyQualifiedName, int limit, String after);

    /**
     * Reads one asset together with its schema, sample payload and display properties.
     * Directory details also carry their direct child references.
     */
    default OpenMetadataAssetDetail getAssetDetail(
            ExplorationAssetType type, String resourceId) {
        return getAssetDetail(type, resourceId, true);
    }

    /**
     * Reads one asset. {@code includeSample=false} is used for parent/ancestor reads and
     * when the data source has not opted into sample collection, so governance settings
     * are respected before the sample endpoint is called.
     */
    OpenMetadataAssetDetail getAssetDetail(
            ExplorationAssetType type, String resourceId, boolean includeSample);

    /**
     * Reads one asset with an explicit field projection. Parent and breadcrumb reads
     * pass a lightweight projection so they never pull schemas or sample payloads.
     */
    OpenMetadataAssetDetail getAssetDetail(
            ExplorationAssetType type, String resourceId, boolean includeSample, String fields);

    Optional<OpenMetadataDatabase> findDatabase(String fullyQualifiedName);

    List<OpenMetadataDatabase> listDatabases(String serviceFullyQualifiedName, int limit);

    /** Reads one cursor page from the OpenMetadata 2.0.4 database collection. */
    default OpenMetadataPage<OpenMetadataDatabase> listDatabasesPage(
            String serviceFullyQualifiedName, int limit, String after) {
        List<OpenMetadataDatabase> data = listDatabases(serviceFullyQualifiedName, limit);
        return new OpenMetadataPage<>(data, data.size(), null);
    }

    /** Lists non-deleted schemas belonging to one OpenMetadata Database FQN. */
    List<OpenMetadataDatabaseSchema> listSchemas(String databaseFullyQualifiedName, int limit);

    /** Reads one cursor page from the OpenMetadata 2.0.4 schema collection. */
    default OpenMetadataPage<OpenMetadataDatabaseSchema> listSchemasPage(
            String databaseFullyQualifiedName, int limit, String after) {
        List<OpenMetadataDatabaseSchema> data = listSchemas(databaseFullyQualifiedName, limit);
        return new OpenMetadataPage<>(data, data.size(), null);
    }

    /**
     * Lists non-deleted tables for one schema. The 2.0.4 contract uses the
     * fields query parameter to request columns and table constraints.
     */
    List<OpenMetadataTable> listTables(
            String schemaFullyQualifiedName, boolean includeColumns, int limit);

    /** Reads one cursor page from the OpenMetadata 2.0.4 table collection. */
    default OpenMetadataPage<OpenMetadataTable> listTablesPage(
            String schemaFullyQualifiedName, boolean includeColumns, int limit, String after) {
        List<OpenMetadataTable> data = listTables(schemaFullyQualifiedName, includeColumns, limit);
        return new OpenMetadataPage<>(data, data.size(), null);
    }

    /** Reads tables directly under one Database, matching the OM extension ER endpoint. */
    OpenMetadataPage<OpenMetadataTable> listTablesByDatabasePage(
            String databaseFullyQualifiedName, boolean includeColumns, int limit, String after);

    /** Gets a table entity by its OpenMetadata UUID. */
    OpenMetadataTable getTable(String tableId);

    /** Gets a table entity by its OpenMetadata fully qualified name. */
    OpenMetadataTable getTableByName(String fullyQualifiedName);

    /** Reads the latest sample rows for one table through the official SDK. */
    JsonNode getTableSampleData(String tableId);

    /** Applies an OpenMetadata JSON Patch through the official SDK table service. */
    OpenMetadataTable patchTable(String tableId, JsonNode patchDocument);

    /**
     * Reads the latest table profile. The OpenMetadata endpoint is FQN based,
     * even though the local facade addresses tables by table id.
     */
    OpenMetadataTableProfile getLatestTableProfile(String tableFullyQualifiedName);

    /** Reads column profiles in the timestamp range required by OpenMetadata 2.0.4. */
    List<OpenMetadataColumnProfile> listColumnProfiles(
            String columnOrTableFullyQualifiedName, long startTs, long endTs);

    /** Convenience projection of the column profiles embedded in latest table profile. */
    default List<OpenMetadataColumnProfile> getLatestColumnProfiles(String tableFullyQualifiedName) {
        OpenMetadataTableProfile profile = getLatestTableProfile(tableFullyQualifiedName);
        return profile == null || profile.getColumns() == null
                ? List.of()
                : profile.getColumns();
    }

    /** Compatibility alias matching the entity resource terminology. */
    default List<OpenMetadataDatabaseSchema> listDatabaseSchemas(
            String databaseFullyQualifiedName, int limit) {
        return listSchemas(databaseFullyQualifiedName, limit);
    }

    /** Compatibility alias for callers that call the table-by-id operation a detail read. */
    default OpenMetadataTable getTableDetail(String tableId) {
        return getTable(tableId);
    }

    /** Reads the OpenMetadata tableProfilerConfig extension by table UUID. */
    JsonNode getTableProfilerConfig(String tableId);

    /** Updates the OpenMetadata tableProfilerConfig extension by table UUID. */
    JsonNode updateTableProfilerConfig(String tableId, JsonNode profilerConfig);

    /** Compatibility aliases for callers that use the shorter product term. */
    default JsonNode getProfilerConfig(String tableId) {
        return getTableProfilerConfig(tableId);
    }

    /** Compatibility aliases for callers that use the shorter product term. */
    default JsonNode updateProfilerConfig(String tableId, JsonNode profilerConfig) {
        return updateTableProfilerConfig(tableId, profilerConfig);
    }

    OpenMetadataEntity upsertDatabaseService(JsonNode request);

    OpenMetadataEntity upsertService(MetadataServiceCategory category, JsonNode request);

    Optional<OpenMetadataEntity> findIngestionPipeline(String fullyQualifiedName);

    Optional<OpenMetadataPipelineConfig> findIngestionPipelineConfig(String fullyQualifiedName);

    void patchIngestionPipeline(String id, JsonNode patchDocument);

    OpenMetadataEntity upsertIngestionPipeline(JsonNode request);

    void deployIngestionPipeline(String id);

    /**
     * Ensures the managed Airflow DAG is enabled through OpenMetadata 2.0.4.
     * This is deliberately not an Airflow client operation.
     */
    void enableIngestionPipeline(String id);

    /** OpenMetadata 2.0.4 trigger endpoint; it intentionally has no request body. */
    void triggerIngestionPipeline(String id);

    /** Reads PipelineStatus from OpenMetadata, never from an Airflow endpoint. */
    List<OpenMetadataPipelineRun> listIngestionPipelineRuns(String fullyQualifiedName, int limit);

    /**
     * Reads the log of the last run of one ingestion pipeline from OpenMetadata. The
     * 2.0.4 endpoint only exposes the latest run, keyed by the task instance name.
     */
    Map<String, String> listIngestionPipelineLogs(String fullyQualifiedName, int limit);

    /** OpenMetadata 2.0.4 kill endpoint; it intentionally has no request body. */
    void killIngestionPipeline(String id);

    /** OM 404 is already the desired state and returns normally. */
    void deleteIngestionPipeline(String id);

    /** OM 404 is already the desired state and returns normally. */
    void deleteDatabaseServiceRecursively(String id);

    /** OM 404 is already the desired state and returns normally. */
    void deleteServiceRecursively(MetadataServiceCategory category, String id);
}
