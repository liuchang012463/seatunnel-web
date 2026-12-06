package org.apache.seatunnel.web.api.metadata.client;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.apache.seatunnel.web.api.metadata.OpenMetadataFqn;
import org.apache.seatunnel.web.api.metadata.MetadataErrorCode;
import org.apache.seatunnel.web.api.metadata.MetadataExplorationPipelinePolicy;
import org.apache.seatunnel.web.api.metadata.MetadataIntegrationException;
import org.apache.seatunnel.web.api.metadata.MetadataServiceCategory;
import org.apache.seatunnel.web.api.metadata.ExplorationAssetType;
import org.apache.seatunnel.web.api.metadata.OpenMetadataConfigResolver;
import org.apache.seatunnel.web.api.metadata.OpenMetadataProperties;
import org.apache.seatunnel.web.api.metadata.OpenMetadataRuntimeConfig;
import org.antlr.v4.runtime.BailErrorStrategy;
import org.antlr.v4.runtime.CharStreams;
import org.antlr.v4.runtime.CommonTokenStream;
import org.antlr.v4.runtime.ParserRuleContext;
import org.antlr.v4.runtime.misc.ParseCancellationException;
import org.openmetadata.schema.api.lineage.EsLineageData;
import org.openmetadata.schema.api.lineage.RelationshipRef;
import org.openmetadata.schema.FqnLexer;
import org.openmetadata.schema.FqnParser;
import org.openmetadata.schema.entity.data.APICollection;
import org.openmetadata.schema.entity.data.APIEndpoint;
import org.openmetadata.schema.entity.data.Container;
import org.openmetadata.schema.entity.data.Database;
import org.openmetadata.schema.entity.data.DatabaseSchema;
import org.openmetadata.schema.entity.data.Directory;
import org.openmetadata.schema.entity.data.File;
import org.openmetadata.schema.entity.data.SearchIndex;
import org.openmetadata.schema.entity.data.Topic;
import org.openmetadata.schema.entity.domains.Domain;
import org.openmetadata.schema.entity.teams.User;
import org.openmetadata.schema.api.services.CreateApiService;
import org.openmetadata.schema.api.services.CreateDatabaseService;
import org.openmetadata.schema.api.services.CreateDriveService;
import org.openmetadata.schema.api.services.CreateMessagingService;
import org.openmetadata.schema.api.services.CreateSearchService;
import org.openmetadata.schema.api.services.CreateStorageService;
import org.openmetadata.schema.api.services.ingestionPipelines.CreateIngestionPipeline;
import org.openmetadata.schema.type.APISchema;
import org.openmetadata.schema.type.Column;
import org.openmetadata.schema.type.ColumnProfile;
import org.openmetadata.schema.type.ContainerDataModel;
import org.openmetadata.schema.type.ContainerFileFormat;
import org.openmetadata.schema.type.EntityLineage;
import org.openmetadata.schema.type.EntityReference;
import org.openmetadata.schema.type.MessageSchema;
import org.openmetadata.schema.type.SearchIndexField;
import org.openmetadata.schema.type.TableConstraint;
import org.openmetadata.schema.type.TableData;
import org.openmetadata.schema.type.TableProfile;
import org.openmetadata.schema.type.TagLabel;
import org.openmetadata.schema.type.topic.CleanupPolicy;
import org.openmetadata.sdk.config.OpenMetadataConfig;
import org.openmetadata.sdk.exceptions.OpenMetadataException;
import org.openmetadata.sdk.models.ListParams;
import org.openmetadata.sdk.models.ListResponse;
import org.openmetadata.sdk.network.HttpMethod;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import lombok.extern.slf4j.Slf4j;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.HexFormat;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;

/**
 * OpenMetadata 2.0.4 boundary backed exclusively by the official
 * {@code org.open-metadata:openmetadata-sdk:2.0.4} Java SDK.
 *
 * <p>The SDK exposes typed entity services for normal CRUD and collection
 * operations. A few 2.0.4 control-plane operations (version, pipeline
 * deploy/trigger/status and the latest-profile extension) are not surfaced as
 * typed methods by that SDK release; those calls still use the SDK's official
 * {@link org.openmetadata.sdk.network.HttpClient}, never a second HTTP client
 * and never an Airflow endpoint.</p>
 *
 * <p>Connection settings come from {@link OpenMetadataConfigResolver} (DB
 * singleton after seed). When {@code config_version} changes, the SDK client
 * is rebuilt without restarting the process.</p>
 */
@Slf4j
@Component
public class OpenMetadataRestClient implements OpenMetadataClient {

    private static final int DOMAIN_PAGE_SIZE = 100;

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper()
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

    private final OpenMetadataConfigResolver configResolver;
    private final AtomicReference<org.openmetadata.sdk.client.OpenMetadataClient> sdkHolder;
    private final AtomicLong cachedConfigVersion = new AtomicLong(Long.MIN_VALUE);
    private final AtomicBoolean versionVerified = new AtomicBoolean(false);
    private final boolean pinnedSdk;

    /** Production wiring: resolve connection from DB-backed config. */
    @Autowired
    public OpenMetadataRestClient(OpenMetadataConfigResolver configResolver) {
        this.configResolver = configResolver;
        this.pinnedSdk = false;
        OpenMetadataRuntimeConfig initial = configResolver.resolve();
        this.sdkHolder = new AtomicReference<>(createSdkClient(initial));
        this.cachedConfigVersion.set(initial.getConfigVersion());
    }

    /** Unit-test helper that pins env-style properties as a fixed resolver. */
    public OpenMetadataRestClient(OpenMetadataProperties properties) {
        this(OpenMetadataConfigResolver.fixed(properties));
    }

    /** Unit-test helper that injects a pre-built SDK client. */
    OpenMetadataRestClient(
            OpenMetadataProperties properties,
            org.openmetadata.sdk.client.OpenMetadataClient sdkClient) {
        this.configResolver = OpenMetadataConfigResolver.fixed(properties);
        this.pinnedSdk = true;
        this.sdkHolder = new AtomicReference<>(sdkClient);
        this.cachedConfigVersion.set(configResolver.resolve().getConfigVersion());
    }

    private OpenMetadataRuntimeConfig current() {
        return configResolver.resolve();
    }

    private org.openmetadata.sdk.client.OpenMetadataClient sdk() {
        if (pinnedSdk) {
            return sdkHolder.get();
        }
        OpenMetadataRuntimeConfig config = current();
        long version = config.getConfigVersion();
        if (cachedConfigVersion.get() != version) {
            synchronized (this) {
                if (cachedConfigVersion.get() != version) {
                    sdkHolder.set(createSdkClient(config));
                    versionVerified.set(false);
                    cachedConfigVersion.set(version);
                }
            }
        }
        return sdkHolder.get();
    }

    @Override
    public String cacheScopeKey() {
        OpenMetadataRuntimeConfig runtime = current();
        String identity = sanitizeBaseUrl(runtime.getBaseUrl()) + "|"
                + runtime.getConfigVersion() + "|"
                + (blank(runtime.getDefaultDomainFqn()) ? "*" : runtime.getDefaultDomainFqn());
        return digest(identity);
    }

    private static org.openmetadata.sdk.client.OpenMetadataClient createSdkClient(
            OpenMetadataRuntimeConfig runtime) {
        String baseUrl = runtime == null ? null : runtime.getBaseUrl();
        if (baseUrl == null || baseUrl.isBlank()) {
            // Disabled installations must still be able to start. Calls fail
            // through validateBaseUrl() until an /api endpoint is configured.
            baseUrl = "http://127.0.0.1:8585/api";
        }
        OpenMetadataConfig config = OpenMetadataConfig.builder()
                .baseUrl(baseUrl)
                .accessToken(runtime == null ? null : runtime.getToken())
                .connectTimeout(runtime == null ? 2000 : runtime.getConnectTimeoutMs())
                .readTimeout(runtime == null ? 10000 : runtime.getReadTimeoutMs())
                .writeTimeout(runtime == null ? 10000 : runtime.getReadTimeoutMs())
                .build();
        return new org.openmetadata.sdk.client.OpenMetadataClient(config);
    }

    /**
     * Verifies the fixed OpenMetadata 2.0.4 server and managed ingestion patch.
     * Throws {@link MetadataIntegrationException} with {@code OM_CONNECTION_ERROR}
     * when the remote version or PipelineServiceClient health does not match.
     */
    @Override
    public void assertFixedVersion() {
        if (versionVerified.get()) {
            return;
        }
        OpenMetadataRuntimeConfig runtime = current();
        log.info("OpenMetadata version check starting: baseUrl={}, expectedServer={}, expectedIngestion={}",
                sanitizeBaseUrl(runtime.getBaseUrl()),
                runtime.getExpectedServerVersion(),
                runtime.getExpectedIngestionPatch());
        JsonNode response = sdkRequest("GET", "/v1/system/version", null, false);
        String actualVersion = response.path("version").asText();
        if (!runtime.getExpectedServerVersion().equals(actualVersion)) {
            log.warn("OpenMetadata server version mismatch: baseUrl={}, expected={}, actual={}",
                    sanitizeBaseUrl(runtime.getBaseUrl()),
                    runtime.getExpectedServerVersion(),
                    actualVersion);
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_CONNECTION_ERROR,
                    "OpenMetadata Server version does not match the fixed 2.0.4 contract");
        }
        JsonNode ingestionServiceStatus = sdkRequest(
                "GET", "/v1/services/ingestionPipelines/status", null, false);
        int managedStatusCode = ingestionServiceStatus.path("code").asInt(-1);
        if (managedStatusCode < 200 || managedStatusCode >= 300) {
            log.warn("OpenMetadata PipelineServiceClient unhealthy: baseUrl={}, statusCode={}",
                    sanitizeBaseUrl(runtime.getBaseUrl()), managedStatusCode);
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_CONNECTION_ERROR,
                    "OpenMetadata PipelineServiceClient is not healthy");
        }
        String actualIngestionVersion = ingestionServiceStatus.path("version").asText();
        if (!runtime.getExpectedIngestionPatch().equals(actualIngestionVersion)) {
            log.warn("OpenMetadata ingestion patch mismatch: baseUrl={}, expected={}, actual={}",
                    sanitizeBaseUrl(runtime.getBaseUrl()),
                    runtime.getExpectedIngestionPatch(),
                    actualIngestionVersion);
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_CONNECTION_ERROR,
                    "OpenMetadata IngestionPipeline managed build does not match the fixed 2.0.4.0 contract");
        }
        versionVerified.set(true);
        log.info("OpenMetadata version check passed: server={}, ingestion={}",
                actualVersion, actualIngestionVersion);
    }

    /**
     * Best-effort health probe used by ops pages. Never throws; DOWN states are
     * returned instead so callers can render a stable operator response.
     */
    @Override
    public OpenMetadataHealth health() {
        String serverVersion = null;
        boolean openMetadataUp = false;
        try {
            JsonNode versionResponse = sdkRequest("GET", "/v1/system/version", null, false);
            serverVersion = versionResponse.path("version").asText(null);
            openMetadataUp = true;
        } catch (Exception error) {
            log.warn("OpenMetadata health version probe failed: baseUrl={}, type={}, message={}",
                    sanitizeBaseUrl(current().getBaseUrl()),
                    error.getClass().getSimpleName(),
                    error.getMessage());
            return new OpenMetadataHealth(false, false, null, null);
        }
        try {
            JsonNode status = sdkRequest(
                    "GET", "/v1/services/ingestionPipelines/status", null, false);
            int code = status.path("code").asInt(-1);
            boolean orchestratorUp = code >= 200 && code < 300;
            if (!orchestratorUp) {
                log.warn("OpenMetadata orchestrator health DOWN: baseUrl={}, statusCode={}",
                        sanitizeBaseUrl(current().getBaseUrl()), code);
            }
            return new OpenMetadataHealth(
                    openMetadataUp,
                    orchestratorUp,
                    serverVersion,
                    status.path("version").asText(null));
        } catch (Exception error) {
            log.warn("OpenMetadata orchestrator health probe failed: baseUrl={}, type={}, message={}",
                    sanitizeBaseUrl(current().getBaseUrl()),
                    error.getClass().getSimpleName(),
                    error.getMessage());
            return new OpenMetadataHealth(openMetadataUp, false, serverVersion, null);
        }
    }

    @Override
    public Optional<OpenMetadataEntity> findDatabaseService(String fullyQualifiedName) {
        return findService(MetadataServiceCategory.DATABASE, fullyQualifiedName);
    }

    @Override
    public Optional<OpenMetadataEntity> findService(MetadataServiceCategory category, String fullyQualifiedName) {
        validateBaseUrl();
        try {
            org.openmetadata.schema.EntityInterface service = findServiceEntity(category, fullyQualifiedName);
            return service == null || !isInConfiguredDomain(service, null)
                    ? Optional.empty() : Optional.of(entity(service));
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return Optional.empty();
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata service lookup failed", error);
        }
    }

    @Override
    public List<OpenMetadataDomain> listDomains() {
        validateBaseUrl();
        try {
            List<OpenMetadataDomain> domains = new ArrayList<>();
            Set<String> cursors = new HashSet<>();
            String after = null;
            while (true) {
                ListParams params = new ListParams().setLimit(DOMAIN_PAGE_SIZE);
                if (after != null) {
                    params.setAfter(after);
                }
                ListResponse<Domain> response = sdk().domains().list(params);
                for (Domain domain : safeList(response.getData())) {
                    OpenMetadataDomain projected = toDomain(domain);
                    if (projected != null) {
                        domains.add(projected);
                    }
                }
                String next = response.getPaging() == null ? null : response.getPaging().getAfter();
                if (next == null || next.isBlank() || !cursors.add(next)) {
                    break;
                }
                after = next;
            }
            return List.copyOf(domains);
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_CONNECTION_ERROR,
                    "OpenMetadata Domain list could not be read", error);
        }
    }

    @Override
    public List<String> getBotDomainFqns() {
        validateBaseUrl();
        long started = System.currentTimeMillis();
        String path = "/v1/users/loggedInUser?fields=domains";
        log.debug("OpenMetadata SDK request start: method=GET, path={}, baseUrl={}",
                path, sanitizeBaseUrl(current().getBaseUrl()));
        User bot;
        try {
            // UserService in SDK 2.0.4 has no logged-in-user method. Use its
            // typed network client so the authenticated identity and schema
            // come from the server's /v1 resource.
            bot = sdk().getHttpClient().execute(HttpMethod.GET, path, null, User.class);
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_CONNECTION_ERROR,
                    "OpenMetadata Bot Domain scope could not be read", error);
        } catch (RuntimeException error) {
            log.warn("OpenMetadata Bot Domain response could not be decoded: baseUrl={}, type={}, message={}, elapsedMs={}",
                    sanitizeBaseUrl(current().getBaseUrl()),
                    error.getClass().getSimpleName(),
                    error.getMessage(),
                    System.currentTimeMillis() - started);
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_CONNECTION_ERROR,
                    "OpenMetadata Bot Domain scope could not be read", error);
        }
        if (bot == null || bot.getId() == null || bot.getDomains() == null) {
            log.warn("OpenMetadata Bot Domain response is incomplete: baseUrl={}, hasUser={}, hasId={}, hasDomains={}, elapsedMs={}",
                    sanitizeBaseUrl(current().getBaseUrl()),
                    bot != null,
                    bot != null && bot.getId() != null,
                    bot != null && bot.getDomains() != null,
                    System.currentTimeMillis() - started);
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_CONNECTION_ERROR,
                    "OpenMetadata Bot Domain scope could not be read");
        }
        Set<String> domains = new LinkedHashSet<>();
        for (EntityReference reference : bot.getDomains()) {
            if (reference == null || blank(reference.getFullyQualifiedName())) {
                log.warn("OpenMetadata Bot Domain response contains an incomplete reference: baseUrl={}, elapsedMs={}",
                        sanitizeBaseUrl(current().getBaseUrl()),
                        System.currentTimeMillis() - started);
                throw new MetadataIntegrationException(
                        MetadataErrorCode.OM_CONNECTION_ERROR,
                        "OpenMetadata Bot Domain scope could not be read");
            }
            domains.add(reference.getFullyQualifiedName());
        }
        log.debug("OpenMetadata Bot Domain lookup succeeded: baseUrl={}, domainCount={}, elapsedMs={}",
                sanitizeBaseUrl(current().getBaseUrl()), domains.size(), System.currentTimeMillis() - started);
        return List.copyOf(domains);
    }

    @Override
    public Optional<OpenMetadataDomain> findDomain(String fullyQualifiedName) {
        if (blank(fullyQualifiedName)) {
            return Optional.empty();
        }
        validateBaseUrl();
        try {
            return Optional.ofNullable(toDomain(sdk().domains().getByName(fullyQualifiedName.trim())));
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return Optional.empty();
            }
            throw sdkFailure(MetadataErrorCode.OM_CONNECTION_ERROR,
                    "OpenMetadata Domain lookup failed", error);
        }
    }

    @Override
    public Optional<OpenMetadataDatabase> findDatabase(String fullyQualifiedName) {
        validateBaseUrl();
        try {
            Database database = sdk().databases().getByName(fullyQualifiedName, "domains,service");
            if (database == null || !fullyQualifiedName.equals(database.getFullyQualifiedName())
                    || !isInConfiguredDomain(database, OpenMetadataFqn.firstPart(fullyQualifiedName))) {
                return Optional.empty();
            }
            return Optional.ofNullable(toDatabase(database));
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return Optional.empty();
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata database lookup failed", error);
        }
    }

    @Override
    public void requireExplorationServiceDomain(String serviceFqn) {
        validateBaseUrl();
        if (!isServiceInConfiguredDomain(serviceFqn)) {
            throw new MetadataIntegrationException(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "数据源的 OpenMetadata 服务尚未同步到当前配置的 Domain，请检查探查引擎和数据源的元数据同步状态。");
        }
    }

    @Override
    public List<OpenMetadataDatabase> listDatabases(String serviceFullyQualifiedName, int limit) {
        return listDatabasesPage(serviceFullyQualifiedName, limit, null).data();
    }

    @Override
    public OpenMetadataPage<OpenMetadataDatabase> listDatabasesPage(
            String serviceFullyQualifiedName, int limit, String after) {
        validateBaseUrl();
        if (!isServiceInConfiguredDomain(serviceFullyQualifiedName)) {
            return emptyPage();
        }
        int safeLimit = safeLimit(limit, 1000);
        ListParams params = new ListParams()
                .setService(serviceFullyQualifiedName)
                .setFields("domains,service")
                .setLimit(safeLimit)
                .addQueryParam("include", "non-deleted");
        if (after != null && !after.isBlank()) {
            params.setAfter(after);
        }
        try {
            ListResponse<Database> response = sdk().databases().list(params);
            List<OpenMetadataDatabase> data = new ArrayList<>();
            for (Database database : safeList(response == null ? null : response.getData())) {
                // The collection response in some OpenMetadata 2.0.4 deployments
                // omits the service reference even though the request is filtered
                // by service. Keep the requested service as the ownership context.
                OpenMetadataDatabase parsed = toDatabase(database, serviceFullyQualifiedName);
                if (parsed != null && serviceFullyQualifiedName.equals(parsed.serviceFullyQualifiedName())
                        && serviceFullyQualifiedName.equals(OpenMetadataFqn.firstPart(parsed.fullyQualifiedName()))
                        && isInConfiguredDomain(database, serviceFullyQualifiedName, true)) {
                    data.add(parsed);
                }
            }
            return page(response, data);
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata database collection lookup failed", error);
        }
    }

    @Override
    public List<OpenMetadataDatabaseSchema> listSchemas(String databaseFullyQualifiedName, int limit) {
        return listSchemasPage(databaseFullyQualifiedName, limit, null).data();
    }

    @Override
    public OpenMetadataPage<OpenMetadataDatabaseSchema> listSchemasPage(
            String databaseFullyQualifiedName, int limit, String after) {
        validateBaseUrl();
        Database parentDatabase = getDatabaseEntity(databaseFullyQualifiedName);
        String serviceFqn = OpenMetadataFqn.firstPart(databaseFullyQualifiedName);
        boolean serviceAllowed = isServiceInConfiguredDomain(serviceFqn);
        if (parentDatabase == null || !serviceAllowed || !isInConfiguredDomain(parentDatabase, serviceFqn, true)) {
            return emptyPage();
        }
        int safeLimit = safeLimit(limit, 1000);
        ListParams params = new ListParams()
                .setDatabase(databaseFullyQualifiedName)
                .setFields("domains,service,database")
                .setLimit(safeLimit)
                .addQueryParam("include", "non-deleted");
        if (after != null && !after.isBlank()) {
            params.setAfter(after);
        }
        try {
            ListResponse<DatabaseSchema> response = sdk().databaseSchemas().list(params);
            List<OpenMetadataDatabaseSchema> data = new ArrayList<>();
            for (DatabaseSchema schema : safeList(response == null ? null : response.getData())) {
                // The collection response is already filtered by database. Some
                // OpenMetadata 2.0.4 deployments omit the database reference.
                OpenMetadataDatabaseSchema parsed = toSchema(schema, databaseFullyQualifiedName);
                if (parsed != null && serviceFqn.equals(parsed.getServiceFullyQualifiedName())
                        && databaseFullyQualifiedName.equals(OpenMetadataFqn.parent(parsed.getFullyQualifiedName()))
                        && isInConfiguredDomain(schema, serviceFqn, serviceAllowed)) {
                    data.add(parsed);
                }
            }
            return page(response, data);
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata schema collection lookup failed", error);
        }
    }

    @Override
    public List<OpenMetadataTable> listTables(
            String schemaFullyQualifiedName, boolean includeColumns, int limit) {
        return listTablesPage(schemaFullyQualifiedName, includeColumns, limit, null).data();
    }

    @Override
    public OpenMetadataPage<OpenMetadataTable> listTablesPage(
            String schemaFullyQualifiedName, boolean includeColumns, int limit, String after) {
        validateBaseUrl();
        DatabaseSchema parentSchema = getSchemaEntity(schemaFullyQualifiedName);
        String serviceFqn = OpenMetadataFqn.firstPart(schemaFullyQualifiedName);
        boolean serviceAllowed = isServiceInConfiguredDomain(serviceFqn);
        if (parentSchema == null || !serviceAllowed || !isInConfiguredDomain(parentSchema, serviceFqn, true)) {
            return emptyPage();
        }
        int safeLimit = safeLimit(limit, 1000);
        ListParams params = new ListParams()
                .setDatabaseSchema(schemaFullyQualifiedName)
                .setFields(includeColumns ? "columns,tableConstraints,domains,service" : "tableConstraints,domains,service")
                .setLimit(safeLimit)
                .addQueryParam("include", "non-deleted");
        if (after != null && !after.isBlank()) {
            params.setAfter(after);
        }
        return listTables(params, "OpenMetadata table collection lookup failed", serviceFqn, serviceAllowed);
    }

    @Override
    public OpenMetadataPage<OpenMetadataTable> listTablesByDatabasePage(
            String databaseFullyQualifiedName, boolean includeColumns, int limit, String after) {
        validateBaseUrl();
        Database parentDatabase = getDatabaseEntity(databaseFullyQualifiedName);
        String serviceFqn = OpenMetadataFqn.firstPart(databaseFullyQualifiedName);
        boolean serviceAllowed = isServiceInConfiguredDomain(serviceFqn);
        if (parentDatabase == null || !serviceAllowed || !isInConfiguredDomain(parentDatabase, serviceFqn, true)) {
            return emptyPage();
        }
        int safeLimit = safeLimit(limit, 1000);
        ListParams params = new ListParams()
                .setDatabase(databaseFullyQualifiedName)
                .setFields(includeColumns ? "columns,tableConstraints,domains,service" : "tableConstraints,domains,service")
                .setLimit(safeLimit)
                .addQueryParam("include", "non-deleted");
        if (after != null && !after.isBlank()) {
            params.setAfter(after);
        }
        return listTables(params, "OpenMetadata database table collection lookup failed", serviceFqn, serviceAllowed);
    }

    private OpenMetadataPage<OpenMetadataTable> listTables(
            ListParams params, String failureMessage, String serviceFqn, boolean serviceAllowed) {
        try {
            ListResponse<org.openmetadata.schema.entity.data.Table> response = sdk().tables().list(params);
            List<OpenMetadataTable> data = new ArrayList<>();
            for (org.openmetadata.schema.entity.data.Table table
                    : safeList(response == null ? null : response.getData())) {
                OpenMetadataTable parsed = toTable(table);
                if (parsed != null && serviceFqn.equals(parsed.getServiceFullyQualifiedName())
                        && serviceFqn.equals(OpenMetadataFqn.firstPart(parsed.getFullyQualifiedName()))
                        && isInConfiguredDomain(table, serviceFqn, serviceAllowed)) {
                    data.add(parsed);
                }
            }
            return page(response, data);
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR, failureMessage, error);
        }
    }

    @Override
    public OpenMetadataPage<OpenMetadataAsset> listAssetsPage(
            ExplorationAssetType type,
            String serviceFullyQualifiedName,
            String parentFullyQualifiedName,
            boolean root,
            int limit,
            String after) {
        validateBaseUrl();
        if (!isServiceInConfiguredDomain(serviceFullyQualifiedName)) {
            return emptyPage();
        }
        int safeLimit = safeLimit(limit, 1000);
        ListParams params = new ListParams()
                .setService(serviceFullyQualifiedName)
                .setFields(withDomains(type.listFields()))
                .setLimit(safeLimit)
                .addQueryParam("include", "non-deleted");
        if (root) {
            params.setRoot("true");
        }
        if (after != null && !after.isBlank()) {
            params.setAfter(after);
        }
        try {
            ListResponse<?> response = listAssetEntities(type, params);
            List<OpenMetadataAsset> data = new ArrayList<>();
            for (Object entity : safeList(response == null ? null : response.getData())) {
                OpenMetadataAsset parsed = toAsset(type, entity, serviceFullyQualifiedName);
                if (parsed != null && isInConfiguredDomain(entity, serviceFullyQualifiedName, true)) {
                    data.add(parsed);
                }
            }
            if (type == ExplorationAssetType.API_ENDPOINT && !blank(parentFullyQualifiedName)) {
                // OpenMetadata 2.0.4 does not apply the apiCollection list filter, so the
                // endpoints of the service are narrowed down to the requested collection.
                String prefix = parentFullyQualifiedName + ".";
                data.removeIf(asset -> asset.fullyQualifiedName() == null
                        || !asset.fullyQualifiedName().startsWith(prefix));
            }
            return page(response, data);
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata " + type.entityType() + " collection lookup failed", error);
        }
    }

    @Override
    public OpenMetadataPage<OpenMetadataAsset> listContainerChildren(
            String parentFullyQualifiedName, int limit, int offset) {
        validateBaseUrl();
        Container parent = getContainerEntity(parentFullyQualifiedName, "domains,service");
        if (parent == null || !isInConfiguredDomain(parent, null)) {
            return emptyPage();
        }
        String serviceFqn = referenceFqn(parent.getService());
        boolean serviceAllowed = blank(serviceFqn) || isServiceInConfiguredDomain(serviceFqn);
        if (!serviceAllowed) {
            return emptyPage();
        }
        int safeLimit = safeLimit(limit, 1000);
        ListParams params = new ListParams()
                .setFields("domains,service,parent")
                .setLimit(safeLimit)
                .setOffset(Math.max(0, offset))
                .addQueryParam("include", "non-deleted");
        try {
            ListResponse<Container> response =
                    sdk().containers().listChildren(parentFullyQualifiedName, params);
            List<OpenMetadataAsset> data = new ArrayList<>();
            for (Container container : safeList(response == null ? null : response.getData())) {
                OpenMetadataAsset parsed =
                        toAsset(ExplorationAssetType.CONTAINER, container, null);
                if (parsed != null && isInConfiguredDomain(container, serviceFqn, serviceAllowed)) {
                    data.add(parsed);
                }
            }
            return page(response, data);
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata container children lookup failed", error);
        }
    }

    @Override
    public OpenMetadataPage<OpenMetadataAsset> listFilesInDirectory(
            String directoryFullyQualifiedName, int limit, String after) {
        validateBaseUrl();
        Directory parent = getDirectoryEntity(directoryFullyQualifiedName, "domains,service");
        if (parent == null || !isInConfiguredDomain(parent, null)) {
            return emptyPage();
        }
        String serviceFqn = referenceFqn(parent.getService());
        boolean serviceAllowed = blank(serviceFqn) || isServiceInConfiguredDomain(serviceFqn);
        if (!serviceAllowed) {
            return emptyPage();
        }
        int safeLimit = safeLimit(limit, 1000);
        ListParams params = new ListParams()
                .setDirectory(directoryFullyQualifiedName)
                .setFields(withDomains(ExplorationAssetType.FILE.listFields()))
                .setLimit(safeLimit)
                .addQueryParam("include", "non-deleted");
        if (after != null && !after.isBlank()) {
            params.setAfter(after);
        }
        try {
            ListResponse<File> response = sdk().files().list(params);
            List<OpenMetadataAsset> data = new ArrayList<>();
            for (File file : safeList(response == null ? null : response.getData())) {
                OpenMetadataAsset parsed = toAsset(ExplorationAssetType.FILE, file, null);
                if (parsed != null && isInConfiguredDomain(file, serviceFqn, serviceAllowed)) {
                    data.add(parsed);
                }
            }
            return page(response, data);
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata file collection lookup failed", error);
        }
    }

    @Override
    public OpenMetadataAssetDetail getAssetDetail(
            ExplorationAssetType type, String resourceId, boolean includeSample) {
        return getAssetDetail(type, resourceId, includeSample, type.detailFields());
    }

    @Override
    public OpenMetadataAssetDetail getAssetDetail(
            ExplorationAssetType type, String resourceId, boolean includeSample, String fields) {
        validateBaseUrl();
        Object entity;
        try {
            entity = getAssetEntity(
                    type, resourceId,
                    withDomains(fields == null || fields.isBlank() ? type.detailFields() : fields));
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata " + type.entityType() + " detail lookup failed", error);
        }
        if (entity != null && !isInConfiguredDomain(entity, null)) {
            return null;
        }
        SampleResult sample = includeSample
                ? readSample(type, resourceId, entity)
                : new SampleResult(null, false, false);
        return toAssetDetail(type, entity, sample);
    }

    /**
     * Sample payloads live on dedicated endpoints whose response is the full entity.
     * A 403 is a permission outcome, not "no sample"; a 5xx is an error; 404 after a
     * successful detail read is treated as no sample because the entity may have been
     * deleted between the two calls.
     */
    private SampleResult readSample(
            ExplorationAssetType type, String resourceId, Object entity) {
        if (type.sampleKind() == ExplorationAssetType.SampleKind.NONE) {
            return new SampleResult(null, false, false);
        }
        if (type == ExplorationAssetType.CONTAINER
                && ((Container) entity).getDataModel() == null) {
            // OpenMetadata can only sample structured containers. Skip the endpoint so
            // the UI can explain that a manifest is required instead of showing an error.
            return new SampleResult(null, false, false);
        }
        if (type == ExplorationAssetType.FILE && !isTabularFile((File) entity)) {
            return new SampleResult(null, false, false);
        }
        String path = switch (type) {
            case TOPIC -> "/v1/topics/" + encode(resourceId) + "/sampleData";
            case SEARCH_INDEX -> "/v1/searchIndexes/" + encode(resourceId) + "/sampleData";
            case CONTAINER -> "/v1/containers/" + encode(resourceId) + "/sampleData";
            case FILE -> "/v1/drives/files/" + encode(resourceId) + "/sampleData";
            default -> null;
        };
        if (path == null) {
            return new SampleResult(null, false, false);
        }
        try {
            JsonNode response = sdkRequest(
                    "GET", path, null, true, MetadataErrorCode.OM_SERVICE_SYNC_ERROR);
            JsonNode sample = response == null ? null : response.get("sampleData");
            if (sample == null || sample.isNull()) {
                return new SampleResult(null, false, false);
            }
            if (type == ExplorationAssetType.TOPIC
                    || type == ExplorationAssetType.SEARCH_INDEX) {
                List<String> messages = new ArrayList<>();
                JsonNode messageNodes = sample.get("messages");
                if (messageNodes != null && messageNodes.isArray()) {
                    for (JsonNode message : messageNodes) {
                        if (message != null && !message.isNull()) {
                            messages.add(message.asText());
                        }
                    }
                }
                return new SampleResult(
                        messages.isEmpty()
                                ? null : OpenMetadataAssetSample.messages(messages),
                        false,
                        false);
            }
            TableData table = OBJECT_MAPPER.treeToValue(sample, TableData.class);
            return new SampleResult(
                    hasRows(table)
                            ? OpenMetadataAssetSample.rows(sampleColumns(table), sampleRows(table))
                            : null,
                    false,
                    false);
        } catch (MetadataIntegrationException error) {
            boolean denied = error.getHttpStatusCode() != null
                    && (error.getHttpStatusCode() == 401 || error.getHttpStatusCode() == 403);
            return new SampleResult(null, denied, !denied);
        } catch (Exception error) {
            log.debug("OpenMetadata sample data read failed: type={}, id={}, type={}",
                    type.entityType(), resourceId, error.getClass().getSimpleName());
            return new SampleResult(null, false, true);
        }
    }

    private static boolean isTabularFile(File file) {
        if (file.getFileType() != null) {
            String fileType = file.getFileType().value();
            if ("CSV".equalsIgnoreCase(fileType) || "TSV".equalsIgnoreCase(fileType)) {
                return true;
            }
        }
        String mime = file.getMimeType();
        return "text/csv".equalsIgnoreCase(mime)
                || "text/tab-separated-values".equalsIgnoreCase(mime);
    }

    private ListResponse<?> listAssetEntities(ExplorationAssetType type, ListParams params)
            throws OpenMetadataException {
        return switch (type) {
            case TOPIC -> sdk().topics().list(params);
            case CONTAINER -> sdk().containers().list(params);
            case DIRECTORY -> sdk().directories().list(params);
            case FILE -> sdk().files().list(params);
            case API_COLLECTION -> sdk().apiCollections().list(params);
            case API_ENDPOINT -> sdk().apiEndpoints().list(params);
            case SEARCH_INDEX -> sdk().searchIndexes().list(params);
        };
    }

    private Object getAssetEntity(
            ExplorationAssetType type, String resourceId, String fields)
            throws OpenMetadataException {
        return switch (type) {
            case TOPIC -> sdk().topics().get(resourceId, fields, "non-deleted");
            case CONTAINER -> sdk().containers().get(resourceId, fields, "non-deleted");
            case DIRECTORY -> sdk().directories().get(resourceId, fields, "non-deleted");
            case FILE -> sdk().files().get(resourceId, fields, "non-deleted");
            case API_COLLECTION -> sdk().apiCollections().get(resourceId, fields, "non-deleted");
            case API_ENDPOINT -> sdk().apiEndpoints().get(resourceId, fields, "non-deleted");
            case SEARCH_INDEX -> sdk().searchIndexes().get(resourceId, fields, "non-deleted");
        };
    }

    private static OpenMetadataAsset toAsset(
            ExplorationAssetType type, Object entity, String serviceFallback) {
        if (entity instanceof Topic topic) {
            return new OpenMetadataAsset(
                    uuid(topic.getId()), topic.getName(), topic.getDisplayName(),
                    topic.getFullyQualifiedName(), type.entityType(), topic.getDescription(),
                    fieldCount(topic.getMessageSchema()), null, tagNames(topic.getTags()),
                    referenceFqn(topic.getService(), serviceFallback),
                    null, null, null, null, epochMillis(topic.getUpdatedAt()), null, null);
        }
        if (entity instanceof Container container) {
            return new OpenMetadataAsset(
                    uuid(container.getId()), container.getName(), container.getDisplayName(),
                    container.getFullyQualifiedName(), type.entityType(), container.getDescription(),
                    columnCount(container.getDataModel()), null, tagNames(container.getTags()),
                    referenceFqn(container.getService(), serviceFallback),
                    referenceId(container.getParent()), referenceType(container.getParent()),
                    referenceFqn(container.getParent(), null), longValue(container.getSize()),
                    epochMillis(container.getUpdatedAt()), null, null);
        }
        if (entity instanceof Directory directory) {
            Integer childCount = null;
            if (directory.getNumberOfFiles() != null
                    || directory.getNumberOfSubDirectories() != null) {
                childCount = (directory.getNumberOfFiles() == null
                        ? 0 : directory.getNumberOfFiles())
                        + (directory.getNumberOfSubDirectories() == null
                        ? 0 : directory.getNumberOfSubDirectories());
            }
            return new OpenMetadataAsset(
                    uuid(directory.getId()), directory.getName(), directory.getDisplayName(),
                    directory.getFullyQualifiedName(), type.entityType(), directory.getDescription(),
                    null, childCount, tagNames(directory.getTags()),
                    referenceFqn(directory.getService(), serviceFallback),
                    referenceId(directory.getParent()), referenceType(directory.getParent()),
                    referenceFqn(directory.getParent(), null),
                    longValue(directory.getTotalSize()), epochMillis(directory.getUpdatedAt()), null, null);
        }
        if (entity instanceof File file) {
            return new OpenMetadataAsset(
                    uuid(file.getId()), file.getName(), file.getDisplayName(),
                    file.getFullyQualifiedName(), type.entityType(), file.getDescription(),
                    size(file.getColumns()), null, tagNames(file.getTags()),
                    referenceFqn(file.getService(), serviceFallback),
                    referenceId(file.getDirectory()), referenceType(file.getDirectory()),
                    referenceFqn(file.getDirectory(), null), longValue(file.getSize()),
                    epochMillis(file.getUpdatedAt()), null, null);
        }
        if (entity instanceof APICollection collection) {
            return new OpenMetadataAsset(
                    uuid(collection.getId()), collection.getName(), collection.getDisplayName(),
                    collection.getFullyQualifiedName(), type.entityType(),
                    collection.getDescription(), null, null,
                    tagNames(collection.getTags()),
                    referenceFqn(collection.getService(), serviceFallback),
                    null, null, null, null, epochMillis(collection.getUpdatedAt()), null,
                    collection.getEndpointURL() == null ? null : collection.getEndpointURL().toString());
        }
        if (entity instanceof APIEndpoint endpoint) {
            return new OpenMetadataAsset(
                    uuid(endpoint.getId()), endpoint.getName(), endpoint.getDisplayName(),
                    endpoint.getFullyQualifiedName(), type.entityType(), endpoint.getDescription(),
                    fieldCount(endpoint.getRequestSchema())
                            + fieldCount(endpoint.getResponseSchema()),
                    null, tagNames(endpoint.getTags()),
                    referenceFqn(endpoint.getService(), serviceFallback),
                    referenceId(endpoint.getApiCollection()),
                    referenceType(endpoint.getApiCollection()),
                    referenceFqn(endpoint.getApiCollection(), null), null,
                    epochMillis(endpoint.getUpdatedAt()),
                    endpoint.getRequestMethod() == null ? null : endpoint.getRequestMethod().value(),
                    endpoint.getEndpointURL() == null ? null : endpoint.getEndpointURL().toString());
        }
        if (entity instanceof SearchIndex searchIndex) {
            return new OpenMetadataAsset(
                    uuid(searchIndex.getId()), searchIndex.getName(),
                    searchIndex.getDisplayName(), searchIndex.getFullyQualifiedName(),
                    type.entityType(), searchIndex.getDescription(), size(searchIndex.getFields()),
                    null, tagNames(searchIndex.getTags()),
                    referenceFqn(searchIndex.getService(), serviceFallback),
                    null, null, null, null, epochMillis(searchIndex.getUpdatedAt()), null, null);
        }
        return null;
    }

    private OpenMetadataAssetDetail toAssetDetail(
            ExplorationAssetType type, Object entity, SampleResult sample) {
        OpenMetadataAsset asset = toAsset(type, entity, null);
        if (asset == null) {
            return null;
        }
        List<OpenMetadataAssetField> fields = List.of();
        List<OpenMetadataAssetField> requestFields = List.of();
        List<OpenMetadataAssetField> responseFields = List.of();
        List<OpenMetadataAsset> children = List.of();
        Map<String, Object> properties = new LinkedHashMap<>();
        if (entity instanceof Topic topic) {
            fields = messageFields(topic.getMessageSchema());
            properties.put("partitions", topic.getPartitions());
            properties.put("replicationFactor", topic.getReplicationFactor());
            properties.put("retentionTime", topic.getRetentionTime());
            properties.put("retentionSize", topic.getRetentionSize());
            properties.put("maximumMessageSize", topic.getMaximumMessageSize());
            properties.put("minimumInSyncReplicas", topic.getMinimumInSyncReplicas());
            properties.put("cleanupPolicies", cleanupPolicies(topic.getCleanupPolicies()));
        } else if (entity instanceof SearchIndex searchIndex) {
            fields = searchIndexFields(searchIndex.getFields());
            properties.put("indexType", searchIndex.getIndexType() == null
                    ? null : searchIndex.getIndexType().value());
            properties.put("fieldCount", size(searchIndex.getFields()));
            properties.put("searchIndexSettings", searchIndex.getSearchIndexSettings());
        } else if (entity instanceof Container container) {
            fields = columns(container.getDataModel() == null
                    ? null : container.getDataModel().getColumns());
            properties.put("dataModelAvailable", container.getDataModel() != null);
            properties.put("prefix", container.getPrefix());
            properties.put("numberOfObjects", container.getNumberOfObjects());
            properties.put("size", container.getSize());
            properties.put("fileFormats", containerFileFormats(container.getFileFormats()));
            properties.put("fullPath", container.getFullPath());
            properties.put("parent", referenceFqn(container.getParent(), null));
        } else if (entity instanceof Directory directory) {
            properties.put("path", directory.getPath());
            properties.put("numberOfFiles", directory.getNumberOfFiles());
            properties.put("numberOfSubDirectories", directory.getNumberOfSubDirectories());
            properties.put("totalSize", directory.getTotalSize());
            properties.put("parent", referenceFqn(directory.getParent(), null));
            children = directoryChildren(directory);
        } else if (entity instanceof File file) {
            fields = columns(file.getColumns());
            properties.put("fileType", file.getFileType() == null
                    ? null : file.getFileType().value());
            properties.put("mimeType", file.getMimeType());
            properties.put("size", file.getSize());
            properties.put("path", file.getPath());
            properties.put("directory", referenceFqn(file.getDirectory(), null));
        } else if (entity instanceof APICollection collection) {
            properties.put("endpointURL", collection.getEndpointURL() == null
                    ? null : collection.getEndpointURL().toString());
        } else if (entity instanceof APIEndpoint endpoint) {
            requestFields = apiFields(endpoint.getRequestSchema());
            responseFields = apiFields(endpoint.getResponseSchema());
            properties.put("requestMethod", endpoint.getRequestMethod() == null
                    ? null : endpoint.getRequestMethod().value());
            properties.put("endpointURL", endpoint.getEndpointURL() == null
                    ? null : endpoint.getEndpointURL().toString());
            properties.put("apiCollection", referenceFqn(endpoint.getApiCollection(), null));
        }
        return new OpenMetadataAssetDetail(
                asset, fields, requestFields, responseFields, sample.sample(),
                sample.permissionDenied(), sample.error(), children, properties);
    }

    /**
     * Directory children are direct references. Spreadsheets and any future family are
     * filtered out because this product only explores directories and files.
     */
    private List<OpenMetadataAsset> directoryChildren(Directory directory) {
        List<OpenMetadataAsset> children = new ArrayList<>();
        for (EntityReference reference : safeList(directory.getChildren())) {
            if (reference == null) {
                continue;
            }
            ExplorationAssetType childType = ExplorationAssetType.fromValue(reference.getType());
            if (childType != ExplorationAssetType.DIRECTORY
                    && childType != ExplorationAssetType.FILE) {
                continue;
            }
            if (hasDomainScope()) {
                if (reference.getId() == null) {
                    continue;
                }
                String serviceFqn = referenceFqn(directory.getService());
                Boolean serviceAllowed = blank(serviceFqn)
                        ? null : isServiceInConfiguredDomain(serviceFqn);
                try {
                    Object child = getAssetEntity(
                            childType,
                            reference.getId().toString(),
                            withDomains(childType.listFields()));
                    if (child == null || !isInConfiguredDomain(child, serviceFqn, serviceAllowed)) {
                        continue;
                    }
                    OpenMetadataAsset parsed = toAsset(childType, child, serviceFqn);
                    if (parsed != null) {
                        children.add(parsed);
                    }
                } catch (OpenMetadataException error) {
                    if (!isNotFound(error)) {
                        throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                                "OpenMetadata directory child lookup failed", error);
                    }
                }
                continue;
            }
            children.add(new OpenMetadataAsset(
                    uuid(reference.getId()), reference.getName(), reference.getDisplayName(),
                    reference.getFullyQualifiedName(), childType.entityType(),
                    reference.getDescription(), null, null, List.of(), null,
                    uuid(directory.getId()), ExplorationAssetType.DIRECTORY.entityType(),
                    directory.getFullyQualifiedName(), null, null, null, null));
        }
        return children;
    }

    private static List<OpenMetadataAssetField> messageFields(MessageSchema schema) {
        return assetFields(
                schema == null ? null : schema.getSchemaFields(),
                org.openmetadata.schema.type.Field::getName,
                field -> field.getDataTypeDisplay() != null
                        ? field.getDataTypeDisplay() : enumValue(field.getDataType()),
                org.openmetadata.schema.type.Field::getDescription,
                org.openmetadata.schema.type.Field::getTags,
                org.openmetadata.schema.type.Field::getChildren);
    }

    private static List<OpenMetadataAssetField> apiFields(APISchema schema) {
        return assetFields(
                schema == null ? null : schema.getSchemaFields(),
                org.openmetadata.schema.type.Field::getName,
                field -> field.getDataTypeDisplay() != null
                        ? field.getDataTypeDisplay() : enumValue(field.getDataType()),
                org.openmetadata.schema.type.Field::getDescription,
                org.openmetadata.schema.type.Field::getTags,
                org.openmetadata.schema.type.Field::getChildren);
    }

    private static List<OpenMetadataAssetField> searchIndexFields(
            List<SearchIndexField> source) {
        return assetFields(
                source,
                SearchIndexField::getName,
                field -> field.getDataTypeDisplay() != null
                        ? field.getDataTypeDisplay()
                        : field.getDataType() == null ? null : field.getDataType().value(),
                SearchIndexField::getDescription,
                SearchIndexField::getTags,
                SearchIndexField::getChildren);
    }

    private static List<OpenMetadataAssetField> columns(List<Column> source) {
        return assetFields(
                source,
                Column::getName,
                column -> column.getDataTypeDisplay() != null
                        ? column.getDataTypeDisplay() : enumValue(column.getDataType()),
                Column::getDescription,
                Column::getTags,
                Column::getChildren);
    }

    /**
     * Recursive mapper shared by message schemas, OpenAPI schemas, search index fields
     * and tabular columns so nested structures are never dropped.
     */
    private static <T> List<OpenMetadataAssetField> assetFields(
            List<T> source,
            Function<T, String> name,
            Function<T, String> dataType,
            Function<T, String> description,
            Function<T, List<TagLabel>> tags,
            Function<T, List<T>> children) {
        List<OpenMetadataAssetField> fields = new ArrayList<>();
        for (T field : safeList(source)) {
            if (field == null) {
                continue;
            }
            fields.add(new OpenMetadataAssetField(
                    name.apply(field),
                    dataType.apply(field),
                    description.apply(field),
                    tagNames(tags.apply(field)),
                    assetFields(children.apply(field), name, dataType, description, tags, children)));
        }
        return fields;
    }

    private static List<String> cleanupPolicies(List<CleanupPolicy> policies) {
        List<String> values = new ArrayList<>();
        for (CleanupPolicy policy : safeList(policies)) {
            if (policy != null) {
                values.add(policy.value());
            }
        }
        return values;
    }

    private static List<String> containerFileFormats(List<ContainerFileFormat> formats) {
        List<String> values = new ArrayList<>();
        for (ContainerFileFormat format : safeList(formats)) {
            if (format != null) {
                values.add(format.value());
            }
        }
        return values;
    }

    private static Long epochMillis(Long value) {
        return value;
    }

    private record SampleResult(
            OpenMetadataAssetSample sample, boolean permissionDenied, boolean error) {
    }

    private static List<String> tagNames(List<TagLabel> tags) {
        List<String> names = new ArrayList<>();
        for (TagLabel tag : safeList(tags)) {
            if (tag != null && !blank(tag.getTagFQN())) {
                names.add(tag.getTagFQN());
            }
        }
        return names;
    }

    private static List<String> sampleColumns(TableData sample) {
        return sample == null ? List.of() : safeList(sample.getColumns());
    }

    private static List<List<String>> sampleRows(TableData sample) {
        List<List<String>> rows = new ArrayList<>();
        if (sample == null) {
            return rows;
        }
        for (List<Object> row : safeList(sample.getRows())) {
            List<String> cells = new ArrayList<>();
            for (Object cell : safeList(row)) {
                cells.add(cell == null ? null : String.valueOf(cell));
            }
            rows.add(cells);
        }
        return rows;
    }

    private static boolean hasRows(TableData sample) {
        return sample != null && sample.getRows() != null && !sample.getRows().isEmpty();
    }

    private static Integer fieldCount(MessageSchema schema) {
        return schema == null ? null : size(schema.getSchemaFields());
    }

    /** API endpoints always carry both schemas, so an absent list counts as zero. */
    private static int fieldCount(APISchema schema) {
        Integer count = schema == null ? null : size(schema.getSchemaFields());
        return count == null ? 0 : count;
    }

    private static Integer columnCount(ContainerDataModel dataModel) {
        return dataModel == null ? null : size(dataModel.getColumns());
    }

    private static Integer size(List<?> values) {
        return values == null ? null : values.size();
    }

    private static String uuid(java.util.UUID value) {
        return value == null ? null : value.toString();
    }

    private static String referenceId(EntityReference reference) {
        return reference == null ? null : uuid(reference.getId());
    }

    private static String referenceType(EntityReference reference) {
        return reference == null ? null : reference.getType();
    }

    private static String referenceFqn(EntityReference reference, String fallback) {
        return reference == null || blank(reference.getFullyQualifiedName())
                ? fallback : reference.getFullyQualifiedName();
    }

    private static String enumValue(Enum<?> value) {
        if (value == null) {
            return null;
        }
        return value instanceof org.openmetadata.schema.type.FieldDataType fieldDataType
                ? fieldDataType.value()
                : value instanceof org.openmetadata.schema.type.ColumnDataType columnDataType
                        ? columnDataType.value()
                        : value.toString();
    }

    @Override
    public List<EsLineageData> getAssetLineage(List<String> serviceFqns) {
        List<String> scopedServices = safeList(serviceFqns).stream()
                .filter(this::isServiceInConfiguredDomain)
                .toList();
        if (scopedServices.isEmpty()) {
            return List.of();
        }
        // OM indexes each directed edge on its target. Search only related assets and page
        // past the platform overview limit without loading their columns or unrelated metadata.
        int size = 250;
        String scope = OBJECT_MAPPER.valueToTree(Map.of("query", Map.of("bool", Map.of("filter", List.of(
                Map.of("terms", Map.of("service.fullyQualifiedName", scopedServices)),
                Map.of("exists", Map.of("field", "upstreamLineage.fromEntity.id"))))))).toString();
        String path = "/v1/search/query?index=all&q=*&size=" + size
                + "&sort_field=fullyQualifiedName&sort_order=asc&include_aggregations=false"
                + "&include_source_fields=id&include_source_fields=entityType&include_source_fields=fullyQualifiedName"
                + "&include_source_fields=domains&include_source_fields=service"
                + "&include_source_fields=upstreamLineage.fromEntity&include_source_fields=upstreamLineage.description"
                + "&query_filter=" + encode(scope);
        List<EsLineageData> result = new ArrayList<>();
        String cursor = "";
        try {
            while (true) {
                JsonNode hits = sdkRequest("GET", path + cursor, null, false).path("hits").path("hits");
                if (!hits.isArray()) {
                    throw invalidLineageSearch();
                }
                for (JsonNode hit : hits) {
                    JsonNode asset = hit.path("_source");
                    if (!isLineageAssetJsonInConfiguredDomain(asset, scopedServices)) {
                        continue;
                    }
                    var target = new RelationshipRef()
                            .withId(UUID.fromString(asset.path("id").asText()))
                            .withType(asset.path("entityType").asText(null))
                            .withFullyQualifiedName(asset.path("fullyQualifiedName").asText(null));
                    for (JsonNode edge : asset.path("upstreamLineage")) {
                        if (hasDomainScope()) {
                            EntityReference source = OBJECT_MAPPER.treeToValue(
                                    edge.path("fromEntity"), EntityReference.class);
                            if (!lineageReferenceInScope(source)) {
                                continue;
                            }
                        }
                        result.add(OBJECT_MAPPER.treeToValue(edge, EsLineageData.class).withToEntity(target));
                    }
                }
                if (hits.size() < size) {
                    return result;
                }
                StringBuilder next = new StringBuilder();
                for (JsonNode value : hits.path(hits.size() - 1).path("sort")) {
                    next.append("&search_after=").append(encode(value.asText()));
                }
                if (next.isEmpty() || next.toString().equals(cursor)) {
                    throw invalidLineageSearch();
                }
                cursor = next.toString();
            }
        } catch (JsonProcessingException | IllegalArgumentException error) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_CONNECTION_ERROR, "OpenMetadata asset lineage search response is invalid", error);
        }
    }

    private static MetadataIntegrationException invalidLineageSearch() {
        return new MetadataIntegrationException(
                MetadataErrorCode.OM_CONNECTION_ERROR, "OpenMetadata asset lineage search response is invalid");
    }

    @Override
    public EntityLineage getEntityLineage(String entityType, UUID entityId) {
        validateBaseUrl();
        try {
            String response = sdk().lineage().getEntityLineage(entityType, entityId.toString(), "1", "1");
            EntityLineage lineage = OBJECT_MAPPER.readValue(response, EntityLineage.class);
            if (lineage == null || lineage.getEntity() == null) {
                throw new MetadataIntegrationException(
                        MetadataErrorCode.OM_CONNECTION_ERROR, "OpenMetadata asset lineage response is invalid");
            }
            if (hasDomainScope()) {
                if (!lineageReferenceInScope(lineage.getEntity())) {
                    return null;
                }
                List<EntityReference> visibleNodes = new ArrayList<>();
                for (EntityReference node : safeList(lineage.getNodes())) {
                    if (node != null && lineageReferenceInScope(node)) {
                        visibleNodes.add(node);
                    }
                }
                lineage.setNodes(visibleNodes);
            }
            return lineage;
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw sdkFailure(MetadataErrorCode.OM_CONNECTION_ERROR, "OpenMetadata asset lineage lookup failed", error);
        } catch (JsonProcessingException | IllegalArgumentException error) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_CONNECTION_ERROR, "OpenMetadata asset lineage response is invalid", error);
        }
    }

    @Override
    public OpenMetadataTable getTable(String tableId) {
        validateBaseUrl();
        try {
            org.openmetadata.schema.entity.data.Table table = sdk().tables().get(
                    tableId, "columns,tableConstraints,tags,domains,service", "non-deleted");
            return table == null || !isInConfiguredDomain(table, OpenMetadataFqn.firstPart(table.getFullyQualifiedName())) ? null : toTable(table);
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata table lookup failed", error);
        }
    }

    @Override
    public OpenMetadataTable getTableByName(String fullyQualifiedName) {
        validateBaseUrl();
        try {
            org.openmetadata.schema.entity.data.Table table = sdk().tables().getByName(
                    fullyQualifiedName, "columns,tableConstraints,tags,domains,service");
            return table == null || !isInConfiguredDomain(table, OpenMetadataFqn.firstPart(table.getFullyQualifiedName())) ? null : toTable(table);
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata table lookup by name failed", error);
        }
    }

    @Override
    public JsonNode getTableSampleData(String tableId) {
        validateBaseUrl();
        if (hasDomainScope() && getTable(tableId) == null) {
            return null;
        }
        try {
            org.openmetadata.schema.entity.data.Table response = sdk().tables().getSampleData(tableId);
            return response == null ? null : OBJECT_MAPPER.valueToTree(response);
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata table sample lookup failed", error);
        }
    }

    @Override
    public OpenMetadataTable patchTable(String tableId, JsonNode patchDocument) {
        validateBaseUrl();
        if (patchDocument == null || !patchDocument.isArray()) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata table patch must be a JSON array");
        }
        if (hasDomainScope()) {
            org.openmetadata.schema.entity.data.Table currentTable = getTableEntity(tableId);
            if (currentTable == null || !isInConfiguredDomain(currentTable, null)) {
                throw domainScopeViolation("table update");
            }
            validateTableDomainPatch(patchDocument);
        }
        try {
            org.openmetadata.schema.entity.data.Table updated = sdk().tables().patch(tableId, patchDocument);
            if (hasDomainScope()) {
                updated = getTableEntity(tableId);
            }
            if (updated != null && !isInConfiguredDomain(updated, null)) {
                throw domainScopeViolation("table update");
            }
            return toTable(updated);
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata table metadata update failed", error);
        }
    }

    @Override
    public OpenMetadataTableProfile getLatestTableProfile(String tableFullyQualifiedName) {
        if (hasDomainScope() && getTableByName(tableFullyQualifiedName) == null) {
            return null;
        }
        JsonNode response = sdkRequest(
                "GET", "/v1/tables/" + encode(tableFullyQualifiedName)
                        + "/tableProfile/latest?includeColumnProfile=true", null, true);
        return response == null ? null : parseLatestProfile(response);
    }

    @Override
    public List<OpenMetadataColumnProfile> listColumnProfiles(
            String columnOrTableFullyQualifiedName, long startTs, long endTs) {
        if (hasDomainScope() && getTableByName(tableOrParentFqn(columnOrTableFullyQualifiedName)) == null) {
            return List.of();
        }
        JsonNode response = sdkRequest(
                "GET", "/v1/tables/" + encode(columnOrTableFullyQualifiedName)
                        + "/columnProfile?startTs=" + startTs + "&endTs=" + endTs,
                null,
                false);
        List<OpenMetadataColumnProfile> profiles = new ArrayList<>();
        for (JsonNode profile : response.path("data")) {
            OpenMetadataColumnProfile parsed = parseColumnProfile(profile);
            if (parsed != null) {
                profiles.add(parsed);
            }
        }
        return profiles;
    }

    @Override
    public JsonNode getTableProfilerConfig(String tableId) {
        if (hasDomainScope() && getTable(tableId) == null) {
            return null;
        }
        // 2.0.4's official SDK exposes the typed update operation but not
        // the corresponding GET extension, so use its own HttpClient for this
        // exact server path rather than introducing a second HTTP client.
        return sdkRequest(
                "GET", "/v1/tables/" + encode(tableId) + "/tableProfilerConfig", null, true);
    }

    @Override
    public JsonNode updateTableProfilerConfig(String tableId, JsonNode profilerConfig) {
        if (profilerConfig == null || profilerConfig.isNull()) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata table profiler config cannot be empty");
        }
        if (hasDomainScope() && getTable(tableId) == null) {
            throw domainScopeViolation("table profiler update");
        }
        // The GET/PUT extension is not modelled as a dedicated typed method in
        // SDK 2.0.4. The request is still executed by the SDK client and
        // therefore inherits its authentication, timeout and error handling.
        return sdkRequest(
                "PUT", "/v1/tables/" + encode(tableId) + "/tableProfilerConfig",
                profilerConfig, false);
    }

    @Override
    public OpenMetadataEntity upsertDatabaseService(JsonNode request) {
        return upsertService(MetadataServiceCategory.DATABASE, request);
    }

    @Override
    public OpenMetadataEntity upsertService(MetadataServiceCategory category, JsonNode request) {
        validateBaseUrl();
        try {
            // SDK 2.0.4's generic upsert accepts an entity, whose generated
            // defaults include read-only fields (version/deleted/entityStatus).
            // The Server PUT contract deserializes Create*Service and rejects
            // those fields. Resolve by name, then use the SDK's typed create/
            // update methods so no hand-built HTTP request is needed.
            return switch (category) {
                case DATABASE -> upsertDatabaseServiceInternal(request);
                case MESSAGING -> upsertMessagingServiceInternal(request);
                case SEARCH -> upsertSearchServiceInternal(request);
                case STORAGE -> upsertStorageServiceInternal(request);
                case API -> upsertApiServiceInternal(request);
                case DRIVE -> upsertDriveServiceInternal(request);
            };
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata service upsert failed", error);
        } catch (MetadataIntegrationException error) {
            throw error;
        } catch (Exception error) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata service request is invalid", error);
        }
    }

    @Override
    public Optional<OpenMetadataEntity> findIngestionPipeline(String fullyQualifiedName) {
        return findIngestionPipelineEntity(fullyQualifiedName)
                .filter(this::isPipelineInConfiguredDomain)
                .map(OpenMetadataRestClient::entity);
    }

    @Override
    public Optional<OpenMetadataPipelineConfig> findIngestionPipelineConfig(String fullyQualifiedName) {
        return findIngestionPipelineEntity(fullyQualifiedName)
                .filter(this::isPipelineInConfiguredDomain)
                .map(pipeline -> new OpenMetadataPipelineConfig(
                pipeline.getId().toString(),
                pipeline.getService() == null || pipeline.getService().getId() == null
                        ? null : pipeline.getService().getId().toString(),
                pipeline.getPipelineType() == null ? null : pipeline.getPipelineType().value(),
                pipeline.getAirflowConfig() == null ? null : pipeline.getAirflowConfig().getScheduleInterval(),
                pipeline.getSourceConfig() == null ? null : OBJECT_MAPPER.valueToTree(pipeline.getSourceConfig().getConfig()),
                Boolean.TRUE.equals(pipeline.getDeployed())));
    }

    @Override
    public void patchIngestionPipeline(String id, JsonNode patchDocument) {
        validateBaseUrl();
        var pipeline = getPipelineEntity(id);
        if (pipeline == null || !isPipelineInConfiguredDomain(pipeline)) {
            throw domainScopeViolation("ingestion pipeline update");
        }
        rejectPipelineServicePatch(patchDocument);
        try {
            sdk().ingestionPipelines().patch(id, patchDocument);
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata ingestion pipeline configuration update failed", error);
        }
    }

    private Optional<org.openmetadata.schema.entity.services.ingestionPipelines.IngestionPipeline>
            findIngestionPipelineEntity(String fullyQualifiedName) {
        validateBaseUrl();
        try {
            return Optional.ofNullable(sdk().ingestionPipelines().getByName(fullyQualifiedName, "service"));
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return Optional.empty();
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata ingestion pipeline lookup failed", error);
        }
    }

    @Override
    public OpenMetadataEntity upsertIngestionPipeline(JsonNode request) {
        validateBaseUrl();
        try {
            // As with DatabaseService, use the SDK's create request for the
            // create path. The entity upsert serializer includes server-only
            // fields that OpenMetadata 2.0.4 does not accept on create.
            CreateIngestionPipeline createRequest =
                    OBJECT_MAPPER.treeToValue(request, CreateIngestionPipeline.class);
            String serviceFqn = createRequest.getService() == null
                    ? null : createRequest.getService().getFullyQualifiedName();
            requireServiceInConfiguredDomain(serviceFqn, "ingestion pipeline create/update");
            org.openmetadata.schema.entity.services.ingestionPipelines.IngestionPipeline existing =
                    findIngestionPipelineEntity(createRequest);
            if (existing == null) {
                return entity(sdk().ingestionPipelines().create(createRequest));
            }
            if (!isPipelineInConfiguredDomain(existing)) {
                throw domainScopeViolation("ingestion pipeline update");
            }
            org.openmetadata.schema.entity.services.ingestionPipelines.IngestionPipeline desired =
                    mergeIngestionPipeline(existing, createRequest);
            return entity(sdk().ingestionPipelines().update(existing.getId().toString(), desired));
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata ingestion pipeline upsert failed", error);
        } catch (Exception error) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata ingestion pipeline request is invalid", error);
        }
    }

    private org.openmetadata.schema.entity.services.DatabaseService findDatabaseServiceEntity(
            String name) {
        return (org.openmetadata.schema.entity.services.DatabaseService)
                findServiceEntity(MetadataServiceCategory.DATABASE, name);
    }

    private org.openmetadata.schema.EntityInterface findServiceEntity(
            MetadataServiceCategory category, String name) {
        try {
            return switch (category) {
                case DATABASE -> sdk().databaseServices().getByName(name, "domains");
                case MESSAGING -> sdk().messagingServices().getByName(name, "domains");
                case SEARCH -> sdk().searchServices().getByName(name, "domains");
                case STORAGE -> sdk().storageServices().getByName(name, "domains");
                case API -> sdk().apiServices().getByName(name, "domains");
                case DRIVE -> sdk().driveServices().getByName(name, "domains");
            };
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw error;
        }
    }

    private OpenMetadataEntity upsertDatabaseServiceInternal(JsonNode request) throws Exception {
        CreateDatabaseService createRequest =
                OBJECT_MAPPER.treeToValue(request, CreateDatabaseService.class);
        org.openmetadata.schema.entity.services.DatabaseService existing =
                findDatabaseServiceEntity(createRequest.getName());
        if (existing == null) {
            return entity(sdk().databaseServices().create(
                    addDefaultDomain(createRequest, CreateDatabaseService.class)));
        }
        requireInConfiguredDomain(existing, "service update");
        org.openmetadata.schema.entity.services.DatabaseService desired =
                mergeDatabaseService(existing, createRequest);
        return entity(sdk().databaseServices().update(existing.getId().toString(), desired));
    }

    private OpenMetadataEntity upsertMessagingServiceInternal(JsonNode request) throws Exception {
        CreateMessagingService createRequest =
                OBJECT_MAPPER.treeToValue(request, CreateMessagingService.class);
        org.openmetadata.schema.entity.services.MessagingService existing =
                (org.openmetadata.schema.entity.services.MessagingService)
                        findServiceEntity(MetadataServiceCategory.MESSAGING, createRequest.getName());
        if (existing == null) {
            return entity(sdk().messagingServices().create(
                    addDefaultDomain(createRequest, CreateMessagingService.class)));
        }
        requireInConfiguredDomain(existing, "service update");
        org.openmetadata.schema.entity.services.MessagingService desired =
                mergeMessagingService(existing, createRequest);
        return entity(sdk().messagingServices().update(existing.getId().toString(), desired));
    }

    private OpenMetadataEntity upsertSearchServiceInternal(JsonNode request) throws Exception {
        CreateSearchService createRequest =
                OBJECT_MAPPER.treeToValue(request, CreateSearchService.class);
        org.openmetadata.schema.entity.services.SearchService existing =
                (org.openmetadata.schema.entity.services.SearchService)
                        findServiceEntity(MetadataServiceCategory.SEARCH, createRequest.getName());
        if (existing == null) {
            return entity(sdk().searchServices().create(
                    addDefaultDomain(createRequest, CreateSearchService.class)));
        }
        requireInConfiguredDomain(existing, "service update");
        org.openmetadata.schema.entity.services.SearchService desired =
                mergeSearchService(existing, createRequest);
        return entity(sdk().searchServices().update(existing.getId().toString(), desired));
    }

    private OpenMetadataEntity upsertStorageServiceInternal(JsonNode request) throws Exception {
        CreateStorageService createRequest =
                OBJECT_MAPPER.treeToValue(request, CreateStorageService.class);
        org.openmetadata.schema.entity.services.StorageService existing =
                (org.openmetadata.schema.entity.services.StorageService)
                        findServiceEntity(MetadataServiceCategory.STORAGE, createRequest.getName());
        if (existing == null) {
            return entity(sdk().storageServices().create(
                    addDefaultDomain(createRequest, CreateStorageService.class)));
        }
        requireInConfiguredDomain(existing, "service update");
        org.openmetadata.schema.entity.services.StorageService desired =
                mergeStorageService(existing, createRequest);
        return entity(sdk().storageServices().update(existing.getId().toString(), desired));
    }

    private OpenMetadataEntity upsertApiServiceInternal(JsonNode request) throws Exception {
        CreateApiService createRequest =
                OBJECT_MAPPER.treeToValue(request, CreateApiService.class);
        org.openmetadata.schema.entity.services.ApiService existing =
                (org.openmetadata.schema.entity.services.ApiService)
                        findServiceEntity(MetadataServiceCategory.API, createRequest.getName());
        if (existing == null) {
            return entity(sdk().apiServices().create(
                    addDefaultDomain(createRequest, CreateApiService.class)));
        }
        requireInConfiguredDomain(existing, "service update");
        org.openmetadata.schema.entity.services.ApiService desired =
                mergeApiService(existing, createRequest);
        return entity(sdk().apiServices().update(existing.getId().toString(), desired));
    }

    private OpenMetadataEntity upsertDriveServiceInternal(JsonNode request) throws Exception {
        CreateDriveService createRequest =
                OBJECT_MAPPER.treeToValue(request, CreateDriveService.class);
        org.openmetadata.schema.entity.services.DriveService existing =
                (org.openmetadata.schema.entity.services.DriveService)
                        findServiceEntity(MetadataServiceCategory.DRIVE, createRequest.getName());
        if (existing == null) {
            return entity(sdk().driveServices().create(
                    addDefaultDomain(createRequest, CreateDriveService.class)));
        }
        requireInConfiguredDomain(existing, "service update");
        org.openmetadata.schema.entity.services.DriveService desired =
                mergeDriveService(existing, createRequest);
        return entity(sdk().driveServices().update(existing.getId().toString(), desired));
    }

    /** Adds the configured Domain only to a newly created service; blank scope stays unassigned. */
    private <T> T addDefaultDomain(T request, Class<T> requestType) throws JsonProcessingException {
        String domainFqn = current().getDefaultDomainFqn();
        if (blank(domainFqn)) {
            return request;
        }
        JsonNode serialized = OBJECT_MAPPER.valueToTree(request);
        if (!(serialized instanceof ObjectNode object)) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata service create request is invalid");
        }
        object.putArray("domains").add(domainFqn);
        log.info("OpenMetadata service create will use Domain FQN {}", domainFqn);
        return OBJECT_MAPPER.treeToValue(object, requestType);
    }

    private static org.openmetadata.schema.entity.services.DatabaseService mergeDatabaseService(
            org.openmetadata.schema.entity.services.DatabaseService existing,
            CreateDatabaseService desired) {
        existing.setName(desired.getName());
        existing.setDisplayName(desired.getDisplayName());
        existing.setDescription(desired.getDescription());
        existing.setServiceType(desired.getServiceType());
        existing.setConnection(desired.getConnection());
        existing.setOwners(desired.getOwners());
        existing.setIngestionRunner(desired.getIngestionRunner());
        return existing;
    }

    private static org.openmetadata.schema.entity.services.MessagingService mergeMessagingService(
            org.openmetadata.schema.entity.services.MessagingService existing,
            CreateMessagingService desired) {
        existing.setName(desired.getName());
        existing.setDisplayName(desired.getDisplayName());
        existing.setDescription(desired.getDescription());
        existing.setServiceType(desired.getServiceType());
        existing.setConnection(desired.getConnection());
        existing.setOwners(desired.getOwners());
        existing.setIngestionRunner(desired.getIngestionRunner());
        return existing;
    }

    private static org.openmetadata.schema.entity.services.SearchService mergeSearchService(
            org.openmetadata.schema.entity.services.SearchService existing,
            CreateSearchService desired) {
        existing.setName(desired.getName());
        existing.setDisplayName(desired.getDisplayName());
        existing.setDescription(desired.getDescription());
        existing.setServiceType(desired.getServiceType());
        existing.setConnection(desired.getConnection());
        existing.setOwners(desired.getOwners());
        existing.setIngestionRunner(desired.getIngestionRunner());
        return existing;
    }

    private static org.openmetadata.schema.entity.services.StorageService mergeStorageService(
            org.openmetadata.schema.entity.services.StorageService existing,
            CreateStorageService desired) {
        existing.setName(desired.getName());
        existing.setDisplayName(desired.getDisplayName());
        existing.setDescription(desired.getDescription());
        existing.setServiceType(desired.getServiceType());
        existing.setConnection(desired.getConnection());
        existing.setOwners(desired.getOwners());
        existing.setIngestionRunner(desired.getIngestionRunner());
        return existing;
    }

    private static org.openmetadata.schema.entity.services.ApiService mergeApiService(
            org.openmetadata.schema.entity.services.ApiService existing,
            CreateApiService desired) {
        existing.setName(desired.getName());
        existing.setDisplayName(desired.getDisplayName());
        existing.setDescription(desired.getDescription());
        existing.setServiceType(desired.getServiceType());
        existing.setConnection(desired.getConnection());
        existing.setOwners(desired.getOwners());
        existing.setIngestionRunner(desired.getIngestionRunner());
        return existing;
    }

    private static org.openmetadata.schema.entity.services.DriveService mergeDriveService(
            org.openmetadata.schema.entity.services.DriveService existing,
            CreateDriveService desired) {
        existing.setName(desired.getName());
        existing.setDisplayName(desired.getDisplayName());
        existing.setDescription(desired.getDescription());
        existing.setServiceType(desired.getServiceType());
        existing.setConnection(desired.getConnection());
        existing.setOwners(desired.getOwners());
        existing.setIngestionRunner(desired.getIngestionRunner());
        return existing;
    }

    private org.openmetadata.schema.entity.services.ingestionPipelines.IngestionPipeline
            findIngestionPipelineEntity(CreateIngestionPipeline desired) {
        String name = desired.getName();
        // IngestionPipeline FQNs are scoped by their service in OpenMetadata
        // 2.0.4 (serviceFqn.pipelineName).  The generated create DTO keeps
        // the short name, so resolving by that short name would always miss an
        // existing pipeline and attempt a duplicate create on every reconcile.
        // Fall back to the short name for callers that intentionally omit the
        // service reference (and for backwards-compatible test fixtures).
        if (desired.getService() != null
                && desired.getService().getFullyQualifiedName() != null
                && !desired.getService().getFullyQualifiedName().isBlank()
                && name != null
                && !name.isBlank()) {
            name = desired.getService().getFullyQualifiedName() + "." + name;
        }
        try {
            return sdk().ingestionPipelines().getByName(name, "service");
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw error;
        }
    }

    private static org.openmetadata.schema.entity.services.ingestionPipelines.IngestionPipeline
            mergeIngestionPipeline(
                    org.openmetadata.schema.entity.services.ingestionPipelines.IngestionPipeline existing,
                    CreateIngestionPipeline desired) {
        existing.setName(desired.getName());
        existing.setDisplayName(desired.getDisplayName());
        existing.setDescription(desired.getDescription());
        existing.setPipelineType(desired.getPipelineType());
        existing.setSourceConfig(desired.getSourceConfig());
        // Manual triggers also upsert the agent. Preserve custom and on-demand schedules on those paths.
        String type = desired.getPipelineType() == null ? null : desired.getPipelineType().value();
        if (MetadataExplorationPipelinePolicy.isExplorationAgent(type)
                && existing.getAirflowConfig() != null && desired.getAirflowConfig() != null) {
            String currentSchedule = existing.getAirflowConfig().getScheduleInterval();
            if (!MetadataExplorationPipelinePolicy.isLegacySchedule(type, currentSchedule)) {
                desired.getAirflowConfig().setScheduleInterval(currentSchedule);
            }
        }
        existing.setAirflowConfig(desired.getAirflowConfig());
        existing.setLoggerLevel(desired.getLoggerLevel());
        existing.setRaiseOnError(desired.getRaiseOnError());
        existing.setService(desired.getService());
        existing.setOwners(desired.getOwners());
        existing.setProvider(desired.getProvider());
        existing.setProcessingEngine(desired.getProcessingEngine());
        existing.setEnableStreamableLogs(desired.getEnableStreamableLogs());
        return existing;
    }

    private boolean hasDomainScope() {
        return !blank(current().getDefaultDomainFqn());
    }

    private boolean isInConfiguredDomain(Object entity, String fallbackServiceFqn) {
        return isInConfiguredDomain(entity, fallbackServiceFqn, null);
    }

    /** Uses an entity's explicit Domains first and its owning service when none are assigned. */
    private boolean isInConfiguredDomain(
            Object entity, String fallbackServiceFqn, Boolean fallbackServiceAllowed) {
        String selectedDomain = current().getDefaultDomainFqn();
        if (blank(selectedDomain)) {
            return true;
        }
        if (entity == null) {
            return false;
        }
        JsonNode json = entity instanceof JsonNode node ? node : OBJECT_MAPPER.valueToTree(entity);
        String ownerServiceFqn = serviceFqn(json.path("service"));
        if (!blank(ownerServiceFqn) && !blank(fallbackServiceFqn)
                && !fallbackServiceFqn.equals(ownerServiceFqn)) {
            return false;
        }
        Set<String> entityDomains = domainFqns(json.path("domains"));
        if (!entityDomains.isEmpty()) {
            return entityDomains.contains(selectedDomain);
        }
        if (blank(ownerServiceFqn)) {
            ownerServiceFqn = fallbackServiceFqn;
        }
        if (blank(ownerServiceFqn)) {
            return false;
        }
        if (fallbackServiceAllowed != null && ownerServiceFqn.equals(fallbackServiceFqn)) {
            return fallbackServiceAllowed;
        }
        return isServiceInConfiguredDomain(ownerServiceFqn);
    }

    private boolean isServiceInConfiguredDomain(String fullyQualifiedName) {
        if (!hasDomainScope()) {
            return true;
        }
        if (blank(fullyQualifiedName)) {
            return false;
        }
        String selectedDomain = current().getDefaultDomainFqn();
        for (MetadataServiceCategory category : MetadataServiceCategory.values()) {
            try {
                org.openmetadata.schema.EntityInterface service =
                        findServiceEntity(category, fullyQualifiedName);
                if (service != null) {
                    return domainFqns(OBJECT_MAPPER.valueToTree(service).path("domains"))
                            .contains(selectedDomain);
                }
            } catch (OpenMetadataException error) {
                throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                        "OpenMetadata service Domain lookup failed", error);
            }
        }
        return false;
    }

    private void requireInConfiguredDomain(Object entity, String operation) {
        if (hasDomainScope() && !isInConfiguredDomain(entity, null)) {
            throw domainScopeViolation(operation);
        }
    }

    private void requireServiceInConfiguredDomain(String serviceFqn, String operation) {
        if (hasDomainScope() && !isServiceInConfiguredDomain(serviceFqn)) {
            throw domainScopeViolation(operation);
        }
    }

    private boolean isPipelineInConfiguredDomain(
            org.openmetadata.schema.entity.services.ingestionPipelines.IngestionPipeline pipeline) {
        return pipeline != null && isInConfiguredDomain(pipeline, null);
    }

    private void requirePipelineIdInConfiguredDomain(String id, String operation) {
        if (!hasDomainScope()) {
            return;
        }
        var pipeline = getPipelineEntity(id);
        if (!isPipelineInConfiguredDomain(pipeline)) {
            throw domainScopeViolation(operation);
        }
    }

    private boolean pipelineNameInConfiguredDomain(String fullyQualifiedName) {
        if (!hasDomainScope()) {
            return true;
        }
        return findIngestionPipelineEntity(fullyQualifiedName)
                .map(this::isPipelineInConfiguredDomain)
                .orElse(false);
    }

    private org.openmetadata.schema.entity.services.ingestionPipelines.IngestionPipeline
            getPipelineEntity(String id) {
        try {
            return sdk().ingestionPipelines().get(id, "service");
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata ingestion pipeline lookup failed", error);
        }
    }

    private void rejectPipelineServicePatch(JsonNode patchDocument) {
        if (!hasDomainScope() || patchDocument == null || !patchDocument.isArray()) {
            return;
        }
        for (JsonNode operation : patchDocument) {
            String path = operation.path("path").asText();
            if ("/service".equals(path) || path.startsWith("/service/")) {
                throw domainScopeViolation("ingestion pipeline service change");
            }
        }
    }

    private void validateTableDomainPatch(JsonNode patchDocument) {
        String selectedDomain = current().getDefaultDomainFqn();
        String selectedId;
        try {
            Domain domain = sdk().domains().getByName(selectedDomain);
            selectedId = domain == null || domain.getId() == null ? null : domain.getId().toString();
        } catch (OpenMetadataException error) {
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "Configured OpenMetadata Domain lookup failed", error);
        }
        if (blank(selectedId)) {
            throw domainScopeViolation("table Domain change");
        }
        for (JsonNode operation : patchDocument) {
            String path = operation.path("path").asText();
            if (!"/domains".equals(path) && !path.startsWith("/domains/")) {
                continue;
            }
            if ("remove".equalsIgnoreCase(operation.path("op").asText())) {
                throw domainScopeViolation("table Domain removal");
            }
            JsonNode value = operation.get("value");
            if (value == null || !value.isArray() || value.isEmpty()) {
                throw domainScopeViolation("table Domain change");
            }
            for (JsonNode reference : value) {
                String fqn = reference.path("fullyQualifiedName").asText(null);
                String id = reference.path("id").asText(null);
                if (reference.isTextual()) {
                    fqn = reference.asText();
                }
                if (!selectedDomain.equals(fqn) && !selectedId.equals(id)) {
                    throw domainScopeViolation("table Domain change");
                }
            }
        }
    }

    private void requireServiceIdInConfiguredDomain(
            MetadataServiceCategory category, String id, String operation) {
        if (!hasDomainScope()) {
            return;
        }
        try {
            org.openmetadata.schema.EntityInterface service = serviceEntityById(category, id);
            if (service == null || !domainFqns(OBJECT_MAPPER.valueToTree(service).path("domains"))
                    .contains(current().getDefaultDomainFqn())) {
                throw domainScopeViolation(operation);
            }
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return;
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata service Domain lookup failed", error);
        }
    }

    private org.openmetadata.schema.EntityInterface serviceEntityById(
            MetadataServiceCategory category, String id) throws OpenMetadataException {
        return switch (category) {
            case DATABASE -> sdk().databaseServices().get(id, "domains");
            case MESSAGING -> sdk().messagingServices().get(id, "domains");
            case SEARCH -> sdk().searchServices().get(id, "domains");
            case STORAGE -> sdk().storageServices().get(id, "domains");
            case API -> sdk().apiServices().get(id, "domains");
            case DRIVE -> sdk().driveServices().get(id, "domains");
        };
    }

    private boolean isLineageAssetJsonInConfiguredDomain(JsonNode asset, List<String> serviceFqns) {
        if (!hasDomainScope()) {
            return true;
        }
        String serviceFqn = serviceFqn(asset.path("service"));
        if (blank(serviceFqn) || !serviceFqns.contains(serviceFqn)) {
            return false;
        }
        Set<String> domains = domainFqns(asset.path("domains"));
        return domains.isEmpty()
                ? isServiceInConfiguredDomain(serviceFqn)
                : domains.contains(current().getDefaultDomainFqn());
    }

    private boolean lineageReferenceInScope(EntityReference reference) {
        if (!hasDomainScope()) {
            return true;
        }
        if (reference == null || reference.getId() == null || blank(reference.getType())) {
            return false;
        }
        try {
            Object entity = lineageEntity(reference.getType(), reference.getId().toString());
            return entity != null && isInConfiguredDomain(entity, null);
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return false;
            }
            throw sdkFailure(MetadataErrorCode.OM_CONNECTION_ERROR,
                    "OpenMetadata lineage Domain lookup failed", error);
        }
    }

    private Object lineageEntity(String entityType, String id) throws OpenMetadataException {
        if ("table".equalsIgnoreCase(entityType)) {
            return sdk().tables().get(id, "domains,service", "non-deleted");
        }
        if ("database".equalsIgnoreCase(entityType)) {
            return sdk().databases().get(id, "domains,service", "non-deleted");
        }
        if ("databaseSchema".equalsIgnoreCase(entityType)) {
            return sdk().databaseSchemas().get(id, "domains,service,database", "non-deleted");
        }
        ExplorationAssetType type = ExplorationAssetType.fromValue(entityType);
        return type == null ? null : getAssetEntity(type, id, "domains,service");
    }

    private Database getDatabaseEntity(String fullyQualifiedName) {
        try {
            return sdk().databases().getByName(fullyQualifiedName, "domains,service");
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata database lookup failed", error);
        }
    }

    private DatabaseSchema getSchemaEntity(String fullyQualifiedName) {
        try {
            return sdk().databaseSchemas().getByName(fullyQualifiedName, "domains,service,database");
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata schema lookup failed", error);
        }
    }

    private org.openmetadata.schema.entity.data.Table getTableEntity(String id) {
        try {
            return sdk().tables().get(id, "domains,service", "non-deleted");
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata table lookup failed", error);
        }
    }

    private Container getContainerEntity(String fullyQualifiedName, String fields) {
        try {
            return sdk().containers().getByName(fullyQualifiedName, fields);
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata container lookup failed", error);
        }
    }

    private Directory getDirectoryEntity(String fullyQualifiedName, String fields) {
        try {
            return sdk().directories().getByName(fullyQualifiedName, fields);
        } catch (OpenMetadataException error) {
            if (isNotFound(error)) {
                return null;
            }
            throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata directory lookup failed", error);
        }
    }

    private static Set<String> domainFqns(JsonNode domains) {
        Set<String> values = new LinkedHashSet<>();
        if (domains == null || !domains.isArray()) {
            return values;
        }
        for (JsonNode domain : domains) {
            String fqn = domain.isTextual() ? domain.asText()
                    : domain.path("fullyQualifiedName").asText(null);
            if (!blank(fqn)) {
                values.add(fqn);
            }
        }
        return values;
    }

    private static String serviceFqn(JsonNode service) {
        if (service == null || service.isMissingNode() || service.isNull()) {
            return null;
        }
        return service.isTextual()
                ? service.asText()
                : service.path("fullyQualifiedName").asText(null);
    }

    private static String withDomains(String fields) {
        if (blank(fields)) {
            return "domains";
        }
        for (String field : fields.split(",")) {
            if ("domains".equals(field.trim())) {
                return fields;
            }
        }
        return fields + ",domains";
    }

    private static String tableOrParentFqn(String fullyQualifiedName) {
        if (blank(fullyQualifiedName)) {
            return fullyQualifiedName;
        }
        FqnLexer lexer = new FqnLexer(CharStreams.fromString(fullyQualifiedName));
        lexer.removeErrorListeners();
        FqnParser parser = new FqnParser(new CommonTokenStream(lexer));
        parser.removeErrorListeners();
        parser.setErrorHandler(new BailErrorStrategy());
        try {
            List<String> names = parser.fqn().name().stream().map(ParserRuleContext::getText).toList();
            return names.size() > 4 ? String.join(".", names.subList(0, names.size() - 1))
                    : fullyQualifiedName;
        } catch (ParseCancellationException error) {
            return fullyQualifiedName;
        }
    }

    private static <T> OpenMetadataPage<T> emptyPage() {
        return new OpenMetadataPage<>(List.of(), 0L, null);
    }

    private MetadataIntegrationException domainScopeViolation(String operation) {
        log.warn("OpenMetadata Domain scope denied operation={}, configuredDomain={}",
                operation, current().getDefaultDomainFqn());
        return new MetadataIntegrationException(
                MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                "OpenMetadata 对象不属于当前配置的 Domain 读写范围");
    }

    @Override
    public void deployIngestionPipeline(String id) {
        requirePipelineIdInConfiguredDomain(id, "ingestion pipeline deploy");
        pipelineControl("/v1/services/ingestionPipelines/deploy/" + encode(id),
                MetadataErrorCode.OM_PIPELINE_DEPLOY_ERROR);
    }

    @Override
    public void enableIngestionPipeline(String id) {
        validateBaseUrl();
        try {
            org.openmetadata.schema.entity.services.ingestionPipelines.IngestionPipeline pipeline =
                    sdk().ingestionPipelines().get(id, "service");
            if (pipeline == null || !isPipelineInConfiguredDomain(pipeline)) {
                throw domainScopeViolation("ingestion pipeline enable");
            }
            // OpenMetadata 2.0.4's managed deploy creates a DAG with the
            // requested pause-on-creation value, but it does not unpause an
            // already existing DagModel. Toggle through the OM resource so
            // the official PipelineServiceClient calls its /enable operation.
            // Setting enabled=false first selects the enable branch in the
            // server-side toggle implementation; the response persists it
            // back as enabled=true after the managed call succeeds.
            if (!Boolean.FALSE.equals(pipeline.getEnabled())) {
                pipeline.setEnabled(false);
                sdk().ingestionPipelines().update(id, pipeline);
            }
            sdkRequest(
                    "POST",
                    "/v1/services/ingestionPipelines/toggleIngestion/" + encode(id),
                    null,
                    false);
        } catch (OpenMetadataException error) {
            throw sdkFailure(
                    MetadataErrorCode.OM_PIPELINE_DEPLOY_ERROR,
                    "OpenMetadata ingestion pipeline enable failed",
                    error);
        } catch (MetadataIntegrationException error) {
            throw error;
        } catch (Exception error) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_PIPELINE_DEPLOY_ERROR,
                    "OpenMetadata ingestion pipeline enable failed",
                    error);
        }
    }

    @Override
    public void triggerIngestionPipeline(String id) {
        requirePipelineIdInConfiguredDomain(id, "ingestion pipeline trigger");
        pipelineControl("/v1/services/ingestionPipelines/trigger/" + encode(id),
                MetadataErrorCode.OM_PIPELINE_TRIGGER_ERROR);
    }

    @Override
    public List<OpenMetadataPipelineRun> listIngestionPipelineRuns(String fullyQualifiedName, int limit) {
        if (!pipelineNameInConfiguredDomain(fullyQualifiedName)) {
            return List.of();
        }
        int safeLimit = Math.max(1, Math.min(limit, 100));
        JsonNode response = sdkRequest(
                "GET", "/v1/services/ingestionPipelines/" + encode(fullyQualifiedName)
                        + "/pipelineStatus?limit=" + safeLimit,
                null,
                true);
        if (response == null) {
            return List.of();
        }
        List<OpenMetadataPipelineRun> runs = new ArrayList<>();
        for (JsonNode run : response.path("data")) {
            runs.add(new OpenMetadataPipelineRun(
                    run.path("runId").asText(),
                    run.path("pipelineState").asText(),
                    nullableLong(run, "startDate"),
                    nullableLong(run, "timestamp"),
                    nullableLong(run, "endDate"),
                    warningCount(run)));
        }
        return runs;
    }

    @Override
    public Map<String, String> listIngestionPipelineLogs(String fullyQualifiedName, int limit) {
        if (!pipelineNameInConfiguredDomain(fullyQualifiedName)) {
            return Map.of();
        }
        int safeLimit = Math.max(1, Math.min(limit, 5000));
        JsonNode response = sdkRequest(
                "GET", "/v1/services/ingestionPipelines/logs/" + encode(fullyQualifiedName)
                        + "/last?limit=" + safeLimit,
                null,
                true);
        Map<String, String> logs = new LinkedHashMap<>();
        if (response == null) {
            return logs;
        }
        response.fields().forEachRemaining(entry -> {
            JsonNode value = entry.getValue();
            logs.put(entry.getKey(), value == null || value.isNull() ? "" : value.asText());
        });
        return logs;
    }

    @Override
    public void killIngestionPipeline(String id) {
        requirePipelineIdInConfiguredDomain(id, "ingestion pipeline kill");
        pipelineControl("/v1/services/ingestionPipelines/kill/" + encode(id),
                MetadataErrorCode.OM_PIPELINE_TRIGGER_ERROR);
    }

    @Override
    public void deleteIngestionPipeline(String id) {
        validateBaseUrl();
        requirePipelineIdInConfiguredDomain(id, "ingestion pipeline deletion");
        try {
            sdk().ingestionPipelines().delete(id, Map.of("hardDelete", "true"));
        } catch (OpenMetadataException error) {
            if (!isNotFound(error)) {
                throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                        "OpenMetadata ingestion pipeline deletion failed", error);
            }
        }
    }

    @Override
    public void deleteDatabaseServiceRecursively(String id) {
        deleteServiceRecursively(MetadataServiceCategory.DATABASE, id);
    }

    @Override
    public void deleteServiceRecursively(MetadataServiceCategory category, String id) {
        validateBaseUrl();
        requireServiceIdInConfiguredDomain(category, id, "service deletion");
        try {
            switch (category) {
                case DATABASE -> sdk().databaseServices().delete(id,
                        Map.of("recursive", "true", "hardDelete", "true"));
                case MESSAGING -> sdk().messagingServices().delete(id,
                        Map.of("recursive", "true", "hardDelete", "true"));
                case SEARCH -> sdk().searchServices().delete(id,
                        Map.of("recursive", "true", "hardDelete", "true"));
                case STORAGE -> sdk().storageServices().delete(id,
                        Map.of("recursive", "true", "hardDelete", "true"));
                case API -> sdk().apiServices().delete(id,
                        Map.of("recursive", "true", "hardDelete", "true"));
                case DRIVE -> sdk().driveServices().delete(id,
                        Map.of("recursive", "true", "hardDelete", "true"));
                default -> throw new MetadataIntegrationException(
                        MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                        "Unsupported OpenMetadata service category: " + category);
            }
        } catch (OpenMetadataException error) {
            if (!isNotFound(error)) {
                throw sdkFailure(MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                        "OpenMetadata service deletion failed", error);
            }
        }
    }

    private void pipelineControl(String path, MetadataErrorCode errorCode) {
        JsonNode response = sdkRequest("POST", path, null, false, errorCode);
        int code = response.path("code").asInt(-1);
        if (code < 200 || code >= 300) {
            throw new MetadataIntegrationException(
                    errorCode,
                    "OpenMetadata PipelineServiceClient did not accept the pipeline operation",
                    null,
                    code > 0 ? code : null);
        }
        // The 2.0.4 deploy/trigger/kill response contains code/platform and
        // does not consistently echo the managed-ingestion version.  The
        // version was already verified by assertFixedVersion before a
        // reconciliation or user operation.  If a response does echo a
        // version, still reject a mismatched patch explicitly.
        String version = response.path("version").asText("");
        if (!version.isBlank() && !current().getExpectedIngestionPatch().equals(version)) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_CONNECTION_ERROR,
                    "OpenMetadata IngestionPipeline managed build does not match the fixed 2.0.4.0 contract");
        }
    }

    /**
     * Execute an unsupported-by-2.0.4 operation through the SDK network client.
     * Logs method, path, duration and failure type; never logs tokens or auth headers.
     */
    private JsonNode sdkRequest(String method, String path, Object body, boolean absentOn404) {
        return sdkRequest(method, path, body, absentOn404, MetadataErrorCode.OM_CONNECTION_ERROR);
    }

    private JsonNode sdkRequest(
            String method,
            String path,
            Object body,
            boolean absentOn404,
            MetadataErrorCode failureCode) {
        validateBaseUrl();
        long started = System.currentTimeMillis();
        String safeBase = sanitizeBaseUrl(current().getBaseUrl());
        log.debug("OpenMetadata SDK request start: method={}, path={}, baseUrl={}",
                method, path, safeBase);
        try {
            String response = sdk().getHttpClient().executeForString(
                    HttpMethod.valueOf(method), path, body);
            log.debug("OpenMetadata SDK request ok: method={}, path={}, elapsedMs={}",
                    method, path, System.currentTimeMillis() - started);
            return response == null || response.isBlank()
                    ? OBJECT_MAPPER.createObjectNode()
                    : OBJECT_MAPPER.readTree(response);
        } catch (OpenMetadataException error) {
            if (absentOn404 && isNotFound(error)) {
                log.debug("OpenMetadata SDK request absent: method={}, path={}, status=404, elapsedMs={}",
                        method, path, System.currentTimeMillis() - started);
                return null;
            }
            log.warn("OpenMetadata SDK request failed: method={}, path={}, baseUrl={}, status={}, type={}, message={}, elapsedMs={}",
                    method,
                    path,
                    safeBase,
                    error.getStatusCode(),
                    error.getClass().getSimpleName(),
                    error.getMessage(),
                    System.currentTimeMillis() - started);
            throw new MetadataIntegrationException(
                    failureCode, "OpenMetadata SDK request failed", error, error.getStatusCode());
        } catch (Exception error) {
            log.warn("OpenMetadata SDK response unreadable: method={}, path={}, baseUrl={}, type={}, message={}, elapsedMs={}",
                    method,
                    path,
                    safeBase,
                    error.getClass().getSimpleName(),
                    error.getMessage(),
                    System.currentTimeMillis() - started);
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_CONNECTION_ERROR,
                    "OpenMetadata SDK response could not be read", error);
        }
    }

    private void validateBaseUrl() {
        OpenMetadataConfigResolver.validateBaseUrl(current().getBaseUrl());
    }

    /** Host + path only; strips query strings that might carry secrets. */
    static String sanitizeBaseUrl(String baseUrl) {
        if (baseUrl == null || baseUrl.isBlank()) {
            return "";
        }
        int query = baseUrl.indexOf('?');
        return query < 0 ? baseUrl : baseUrl.substring(0, query);
    }

    private static String digest(String value) {
        try {
            return HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception error) {
            return Integer.toHexString(value.hashCode());
        }
    }

    private static boolean isNotFound(OpenMetadataException error) {
        return error != null && error.getStatusCode() == 404;
    }

    private static MetadataIntegrationException sdkFailure(
            MetadataErrorCode code, String message, OpenMetadataException cause) {
        log.warn("OpenMetadata typed SDK call failed: code={}, status={}, type={}, message={}",
                code,
                cause == null ? -1 : cause.getStatusCode(),
                cause == null ? "null" : cause.getClass().getSimpleName(),
                cause == null ? null : cause.getMessage());
        return new MetadataIntegrationException(
                code, message, cause, cause == null ? null : cause.getStatusCode());
    }

    private static OpenMetadataDomain toDomain(Domain domain) {
        if (domain == null || domain.getId() == null
                || blank(domain.getFullyQualifiedName())) {
            return null;
        }
        return new OpenMetadataDomain(
                domain.getId().toString(),
                domain.getName(),
                domain.getFullyQualifiedName(),
                domain.getDisplayName());
    }

    private static OpenMetadataEntity entity(
            org.openmetadata.schema.EntityInterface value) {
        if (value == null || value.getId() == null
                || value.getFullyQualifiedName() == null
                || value.getFullyQualifiedName().isBlank()) {
            throw new MetadataIntegrationException(
                    MetadataErrorCode.OM_SERVICE_SYNC_ERROR,
                    "OpenMetadata response lacks the entity identity required for reconciliation");
        }
        return new OpenMetadataEntity(value.getId().toString(), value.getFullyQualifiedName());
    }

    private static OpenMetadataDatabase toDatabase(Database database) {
        return toDatabase(database, null);
    }

    private static OpenMetadataDatabase toDatabase(Database database, String fallbackServiceFqn) {
        if (database == null || database.getId() == null
                || blank(database.getFullyQualifiedName())) {
            return null;
        }
        String serviceFqn = referenceFqn(database.getService());
        if (serviceFqn.isBlank()) {
            serviceFqn = OpenMetadataFqn.firstPart(database.getFullyQualifiedName());
        }
        if (serviceFqn.isBlank() && !blank(fallbackServiceFqn)) {
            serviceFqn = fallbackServiceFqn;
        }
        if (serviceFqn.isBlank()) {
            return null;
        }
        return new OpenMetadataDatabase(
                database.getId().toString(), database.getFullyQualifiedName(), serviceFqn);
    }

    private static OpenMetadataDatabaseSchema toSchema(DatabaseSchema schema) {
        return toSchema(schema, null);
    }

    private static OpenMetadataDatabaseSchema toSchema(
            DatabaseSchema schema, String fallbackDatabaseFqn) {
        if (schema == null || schema.getId() == null
                || blank(schema.getFullyQualifiedName())) {
            return null;
        }
        OpenMetadataDatabaseSchema result = new OpenMetadataDatabaseSchema();
        result.setId(schema.getId().toString());
        result.setName(schema.getName());
        result.setFullyQualifiedName(schema.getFullyQualifiedName());
        String databaseFqn = referenceFqn(schema.getDatabase());
        result.setDatabaseFullyQualifiedName(databaseFqn.isBlank()
                ? (blank(fallbackDatabaseFqn) ? OpenMetadataFqn.parent(schema.getFullyQualifiedName()) : fallbackDatabaseFqn)
                : databaseFqn);
        String serviceFqn = referenceFqn(schema.getService());
        result.setServiceFullyQualifiedName(blank(serviceFqn)
                ? OpenMetadataFqn.firstPart(schema.getFullyQualifiedName()) : serviceFqn);
        return result;
    }

    private static OpenMetadataTable toTable(
            org.openmetadata.schema.entity.data.Table table) {
        if (table == null || table.getId() == null || blank(table.getFullyQualifiedName())) {
            return null;
        }
        OpenMetadataTable result = new OpenMetadataTable();
        result.setId(table.getId().toString());
        result.setName(table.getName());
        result.setDisplayName(table.getDisplayName());
        result.setFullyQualifiedName(table.getFullyQualifiedName());
        result.setTableType(table.getTableType() == null ? null : table.getTableType().toString());
        result.setDescription(table.getDescription());
        result.setRetentionPeriod(table.getRetentionPeriod());
        String serviceFqn = referenceFqn(table.getService());
        String schemaFqn = referenceFqn(table.getDatabaseSchema());
        String databaseFqn = referenceFqn(table.getDatabase());
        result.setServiceFullyQualifiedName(blank(serviceFqn)
                ? OpenMetadataFqn.firstPart(table.getFullyQualifiedName()) : serviceFqn);
        result.setSchemaFullyQualifiedName(blank(schemaFqn)
                ? OpenMetadataFqn.parent(table.getFullyQualifiedName()) : schemaFqn);
        result.setDatabaseFullyQualifiedName(blank(databaseFqn)
                ? OpenMetadataFqn.parent(result.getSchemaFullyQualifiedName()) : databaseFqn);
        // Keep SDK reference names intact: splitting FQNs loses quoted dots.
        result.setDatabaseName(table.getDatabase() == null ? null : table.getDatabase().getName());
        result.setSchemaName(table.getDatabaseSchema() == null ? null : table.getDatabaseSchema().getName());

        List<OpenMetadataColumn> columns = new ArrayList<>();
        for (Column column : safeList(table.getColumns())) {
            OpenMetadataColumn parsed = toColumn(column);
            if (parsed != null) {
                columns.add(parsed);
            }
        }
        result.setColumns(columns);

        List<OpenMetadataTableConstraint> constraints = new ArrayList<>();
        for (TableConstraint constraint : safeList(table.getTableConstraints())) {
            if (constraint == null) {
                continue;
            }
            OpenMetadataTableConstraint parsed = new OpenMetadataTableConstraint();
            parsed.setConstraintType(constraint.getConstraintType() == null
                    ? null : constraint.getConstraintType().toString());
            parsed.setRelationshipType(constraint.getRelationshipType() == null
                    ? null : constraint.getRelationshipType().toString());
            parsed.setColumns(constraint.getColumns() == null
                    ? new ArrayList<>() : new ArrayList<>(constraint.getColumns()));
            parsed.setReferredColumns(constraint.getReferredColumns() == null
                    ? new ArrayList<>() : new ArrayList<>(constraint.getReferredColumns()));
            constraints.add(parsed);
        }
        result.setTableConstraints(constraints);
        List<String> tags = new ArrayList<>();
        for (org.openmetadata.schema.type.TagLabel tag : safeList(table.getTags())) {
            if (tag != null) {
                String value = blank(tag.getTagFQN()) ? tag.getName() : tag.getTagFQN();
                if (!blank(value)) {
                    tags.add(value);
                }
            }
        }
        result.setTags(tags);
        List<String> domains = new ArrayList<>();
        for (org.openmetadata.schema.type.EntityReference domain : safeList(table.getDomains())) {
            String value = referenceFqn(domain);
            if (!blank(value)) {
                domains.add(value);
            }
        }
        result.setDomains(domains);
        if (table.getProfile() != null) {
            result.setProfile(toTableProfile(table));
        }
        return result;
    }

    private static OpenMetadataColumn toColumn(Column column) {
        if (column == null || blank(column.getName())) {
            return null;
        }
        OpenMetadataColumn result = new OpenMetadataColumn();
        result.setName(column.getName());
        result.setDisplayName(column.getDisplayName());
        result.setFullyQualifiedName(column.getFullyQualifiedName());
        result.setDataType(column.getDataType() == null ? null : column.getDataType().toString());
        result.setDataTypeDisplay(column.getDataTypeDisplay());
        result.setDataLength(longValue(column.getDataLength()));
        result.setPrecision(longValue(column.getPrecision()));
        result.setScale(longValue(column.getScale()));
        result.setDescription(column.getDescription());
        result.setConstraint(column.getConstraint() == null ? null : column.getConstraint().toString());
        result.setOrdinalPosition(column.getOrdinalPosition());
        if (column.getProfile() != null) {
            result.setProfile(toColumnProfile(column.getProfile()));
        }
        return result;
    }

    private static OpenMetadataTableProfile toTableProfile(
            org.openmetadata.schema.entity.data.Table table) {
        TableProfile profile = table.getProfile();
        OpenMetadataTableProfile result = new OpenMetadataTableProfile();
        result.setTableId(table.getId() == null ? null : table.getId().toString());
        result.setTableName(table.getName());
        result.setTableFullyQualifiedName(table.getFullyQualifiedName());
        result.setTimestamp(profile.getTimestamp());
        result.setProfileSample(longValue(profile.getProfileSample()));
        result.setProfileSampleType(profile.getProfileSampleType() == null
                ? null : profile.getProfileSampleType().toString());
        result.setRowCount(longValue(profile.getRowCount()));
        result.setColumnCount(longValue(profile.getColumnCount()));
        result.setSizeInByte(longValue(profile.getSizeInByte()));
        List<OpenMetadataColumnProfile> columns = new ArrayList<>();
        for (Column column : safeList(table.getColumns())) {
            if (column != null && column.getProfile() != null) {
                OpenMetadataColumnProfile parsed = toColumnProfile(column.getProfile());
                if (parsed != null) {
                    columns.add(parsed);
                }
            }
        }
        result.setColumns(columns);
        return result;
    }

    private static OpenMetadataColumnProfile toColumnProfile(ColumnProfile profile) {
        if (profile == null || blank(profile.getName())) {
            return null;
        }
        OpenMetadataColumnProfile result = new OpenMetadataColumnProfile();
        result.setName(profile.getName());
        result.setTimestamp(profile.getTimestamp());
        result.setValuesCount(longValue(profile.getValuesCount()));
        result.setValidCount(longValue(profile.getValidCount()));
        result.setDuplicateCount(longValue(profile.getDuplicateCount()));
        result.setNullCount(longValue(profile.getNullCount()));
        result.setMissingCount(longValue(profile.getMissingCount()));
        result.setUniqueCount(longValue(profile.getUniqueCount()));
        result.setDistinctCount(longValue(profile.getDistinctCount()));
        result.setMin(profile.getMin() == null ? null : OBJECT_MAPPER.valueToTree(profile.getMin()));
        result.setMax(profile.getMax() == null ? null : OBJECT_MAPPER.valueToTree(profile.getMax()));
        result.setMinLength(longValue(profile.getMinLength()));
        result.setMaxLength(longValue(profile.getMaxLength()));
        result.setMean(decimal(profile.getMean()));
        result.setNullProportion(decimal(profile.getNullProportion()));
        result.setDistinctProportion(decimal(profile.getDistinctProportion()));
        result.setUniqueProportion(decimal(profile.getUniqueProportion()));
        result.setValuesPercentage(decimal(profile.getValuesPercentage()));
        result.setMissingPercentage(decimal(profile.getMissingPercentage()));
        result.setSum(decimal(profile.getSum()));
        result.setStddev(decimal(profile.getStddev()));
        result.setVariance(decimal(profile.getVariance()));
        result.setMedian(decimal(profile.getMedian()));
        return result;
    }

    private static OpenMetadataTableProfile parseLatestProfile(JsonNode table) {
        JsonNode profile = table.get("profile");
        if (profile == null || profile.isNull()) {
            return null;
        }
        List<OpenMetadataColumnProfile> columns = new ArrayList<>();
        for (JsonNode column : table.path("columns")) {
            JsonNode columnProfile = column.get("profile");
            if (columnProfile != null && !columnProfile.isNull()) {
                OpenMetadataColumnProfile parsed = parseColumnProfile(columnProfile);
                if (parsed != null) {
                    columns.add(parsed);
                }
            }
        }
        OpenMetadataTableProfile result = new OpenMetadataTableProfile();
        result.setTableId(text(table, "id"));
        result.setTableName(text(table, "name"));
        result.setTableFullyQualifiedName(text(table, "fullyQualifiedName"));
        result.setTimestamp(nullableLong(profile, "timestamp"));
        result.setProfileSample(nullableLong(profile, "profileSample"));
        result.setProfileSampleType(text(profile, "profileSampleType"));
        result.setRowCount(nullableLong(profile, "rowCount"));
        result.setColumnCount(nullableLong(profile, "columnCount"));
        result.setSizeInByte(nullableLong(profile, "sizeInByte"));
        result.setColumns(columns);
        return result;
    }

    private static OpenMetadataColumnProfile parseColumnProfile(JsonNode json) {
        if (json == null || json.isNull() || text(json, "name").isBlank()) {
            return null;
        }
        OpenMetadataColumnProfile profile = new OpenMetadataColumnProfile();
        profile.setName(text(json, "name"));
        profile.setTimestamp(nullableLong(json, "timestamp"));
        profile.setValuesCount(nullableLong(json, "valuesCount"));
        profile.setValidCount(nullableLong(json, "validCount"));
        profile.setDuplicateCount(nullableLong(json, "duplicateCount"));
        profile.setNullCount(nullableLong(json, "nullCount"));
        profile.setMissingCount(nullableLong(json, "missingCount"));
        profile.setUniqueCount(nullableLong(json, "uniqueCount"));
        profile.setDistinctCount(nullableLong(json, "distinctCount"));
        profile.setMin(json.get("min"));
        profile.setMax(json.get("max"));
        profile.setMinLength(nullableLong(json, "minLength"));
        profile.setMaxLength(nullableLong(json, "maxLength"));
        profile.setMean(decimal(json, "mean"));
        profile.setNullProportion(decimal(json, "nullProportion"));
        profile.setDistinctProportion(decimal(json, "distinctProportion"));
        profile.setUniqueProportion(decimal(json, "uniqueProportion"));
        profile.setValuesPercentage(decimal(json, "valuesPercentage"));
        profile.setMissingPercentage(decimal(json, "missingPercentage"));
        profile.setSum(decimal(json, "sum"));
        profile.setStddev(decimal(json, "stddev"));
        profile.setVariance(decimal(json, "variance"));
        profile.setMedian(decimal(json, "median"));
        return profile;
    }

    private static <T> OpenMetadataPage<T> page(
            ListResponse<?> response, List<T> data) {
        int scannedCount = response == null || response.getData() == null
                ? data.size() : response.getData().size();
        if (response == null || response.getPaging() == null) {
            return new OpenMetadataPage<>(data, data.size(), null, scannedCount);
        }
        Integer total = response.getPaging().getTotal();
        return new OpenMetadataPage<>(
                data,
                total == null ? data.size() : total,
                response.getPaging().getAfter(),
                scannedCount);
    }

    private static String referenceFqn(org.openmetadata.schema.type.EntityReference reference) {
        if (reference == null) {
            return "";
        }
        if (!blank(reference.getFullyQualifiedName())) {
            return reference.getFullyQualifiedName();
        }
        return reference.getName() == null ? "" : reference.getName();
    }

    private static String text(JsonNode json, String field) {
        JsonNode value = json == null ? null : json.get(field);
        return value == null || value.isNull() ? "" : value.asText();
    }

    private static Long nullableLong(JsonNode json, String field) {
        JsonNode value = json == null ? null : json.get(field);
        return value == null || value.isNull() ? null : value.asLong();
    }

    private static BigDecimal decimal(JsonNode json, String field) {
        JsonNode value = json == null ? null : json.get(field);
        return value == null || value.isNull() || !value.isNumber()
                ? null : value.decimalValue();
    }

    private static BigDecimal decimal(Double value) {
        return value == null ? null : BigDecimal.valueOf(value);
    }

    private static Long longValue(Number value) {
        return value == null ? null : value.longValue();
    }

    private static int safeLimit(int value, int max) {
        return Math.max(1, Math.min(value, max));
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static <T> List<T> safeList(List<T> values) {
        return values == null ? Collections.emptyList() : values;
    }

    private static Integer warningCount(JsonNode run) {
        int warnings = 0;
        boolean present = false;
        for (JsonNode step : run.path("status")) {
            if (step.has("warnings")) {
                present = true;
                warnings += step.path("warnings").size();
            }
        }
        return present ? warnings : null;
    }

    private static String encode(String value) {
        return java.net.URLEncoder.encode(value, java.nio.charset.StandardCharsets.UTF_8)
                .replace("+", "%20");
    }
}
