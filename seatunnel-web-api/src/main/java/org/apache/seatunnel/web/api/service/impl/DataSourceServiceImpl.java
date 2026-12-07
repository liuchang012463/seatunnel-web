package org.apache.seatunnel.web.api.service.impl;

import com.baomidou.mybatisplus.core.metadata.IPage;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.seatunnel.plugin.datasource.api.jdbc.DataSourceProcessor;
import org.apache.seatunnel.plugin.datasource.api.jdbc.JdbcDriverDirectoryResolver;
import org.apache.seatunnel.plugin.datasource.api.utils.DataSourceUtils;
import org.apache.seatunnel.web.api.governance.CloudEdgeTaskService;
import org.apache.seatunnel.web.api.metadata.MetadataErrorCode;
import org.apache.seatunnel.web.api.metadata.MetadataInventoryCache;
import org.apache.seatunnel.web.api.metadata.OpenMetadataConfigResolver;
import org.apache.seatunnel.web.api.metadata.MetadataSyncStatusView;
import org.apache.seatunnel.web.api.metadata.adapter.MetadataConnectorAdapter;
import org.apache.seatunnel.web.api.metadata.adapter.MetadataConnectorRegistry;
import org.apache.seatunnel.web.api.service.DataSourceService;
import org.apache.seatunnel.web.api.service.DataSourceSecretSupport;
import org.apache.seatunnel.web.api.service.DataSourceUsageValidator;
import org.apache.seatunnel.web.api.service.MetadataBindingCommandService;
import org.apache.seatunnel.web.api.lake.LakeErrorCode;
import org.apache.seatunnel.web.api.lake.LakeServiceException;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.common.enums.ConnStatus;
import org.apache.seatunnel.web.common.enums.DataSourceLifecycleStatus;
import org.apache.seatunnel.web.common.enums.JobDefinitionMode;
import org.apache.seatunnel.web.common.enums.MetadataDesiredState;
import org.apache.seatunnel.web.common.enums.MetadataSyncStatus;
import org.apache.seatunnel.web.common.enums.DataSourceUsage;
import org.apache.seatunnel.web.common.utils.ConvertUtil;
import org.apache.seatunnel.web.common.utils.JSONUtils;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.core.job.handler.script.ScriptJobDefinitionParser;
import org.apache.seatunnel.web.dao.entity.DataSource;
import org.apache.seatunnel.web.dao.entity.DataSourceUnit;
import org.apache.seatunnel.web.dao.entity.BusinessSystem;
import org.apache.seatunnel.web.dao.entity.JobDefinitionEntity;
import org.apache.seatunnel.web.dao.entity.JobDefinitionContentEntity;
import org.apache.seatunnel.web.dao.entity.MetadataSourceBinding;
import org.apache.seatunnel.web.dao.entity.StreamingJobDefinitionEntity;
import org.apache.seatunnel.web.dao.entity.StreamingJobDefinitionContentEntity;
import org.apache.seatunnel.web.dao.repository.BusinessSystemDao;
import org.apache.seatunnel.web.dao.repository.DataSourceDao;
import org.apache.seatunnel.web.dao.repository.DataSourceUnitDao;
import org.apache.seatunnel.web.dao.repository.JobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.JobDefinitionContentDao;
import org.apache.seatunnel.web.dao.repository.LakeOdsDatabaseBindingDao;
import org.apache.seatunnel.web.dao.repository.LakeExternalCatalogBindingDao;
import org.apache.seatunnel.web.dao.repository.LakeSourceObjectRefDao;
import org.apache.seatunnel.web.dao.repository.MetadataBindingDao;
import org.apache.seatunnel.web.dao.repository.OfflineImportTaskDao;
import org.apache.seatunnel.web.dao.repository.StreamingJobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.StreamingJobDefinitionContentDao;
import org.apache.seatunnel.web.spi.bean.dto.DataSourceDTO;
import org.apache.seatunnel.web.spi.bean.dto.config.ScriptJobContent;
import org.apache.seatunnel.web.spi.bean.entity.PaginationResult;
import org.apache.seatunnel.web.spi.bean.vo.DBOptionVO;
import org.apache.seatunnel.web.spi.bean.vo.DataSourceVO;
import org.apache.seatunnel.web.spi.datasource.ConnectionParam;
import org.apache.seatunnel.web.spi.enums.DbType;
import org.apache.seatunnel.web.spi.enums.Status;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;
import org.apache.seatunnel.web.common.utils.NonNullFunctions;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.*;
import java.util.Collections;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

@Slf4j
@Service
public class DataSourceServiceImpl extends BaseServiceImpl implements DataSourceService {

    private static final String UNASSIGNED_LABEL = "待归属";

    private static final long MAX_JDBC_DRIVER_SIZE = 200L * 1024 * 1024;
    private static final String JDBC_JAR_SUFFIX = ".jar";

    @Resource
    private DataSourceDao dataSourceDao;

    @Resource
    private BusinessSystemDao businessSystemDao;

    @Resource
    private DataSourceUnitDao dataSourceUnitDao;

    @Resource
    private MetadataBindingCommandService metadataBindingCommandService;

    @Resource
    private MetadataBindingDao metadataBindingDao;

    @Resource
    private OpenMetadataConfigResolver metadataConfigResolver;

    // Cloud-edge is available only on the MySQL deployment profile.
    @Autowired(required = false)
    private CloudEdgeTaskService cloudEdgeTasks;

    /** The connector registry is the single source of truth for the supported agents. */
    @Resource
    private MetadataConnectorRegistry metadataConnectorRegistry;

    @Resource
    private JobDefinitionDao jobDefinitionDao;

    @Resource
    private StreamingJobDefinitionDao streamingJobDefinitionDao;

    @Resource
    private JobDefinitionContentDao jobDefinitionContentDao;

    @Resource
    private StreamingJobDefinitionContentDao streamingJobDefinitionContentDao;

    @Resource
    private ScriptJobDefinitionParser scriptJobDefinitionParser;

    @Resource
    private LakeOdsDatabaseBindingDao lakeOdsDatabaseBindingDao;

    @Resource
    private LakeExternalCatalogBindingDao lakeExternalCatalogBindingDao;

    @Resource
    private LakeSourceObjectRefDao lakeSourceObjectRefDao;

    @Resource
    private OfflineImportTaskDao offlineImportTaskDao;

    @Resource
    private CurrentUserProvider currentUserProvider;

    /** Optional to keep existing unit-test constructors and lightweight deployments compatible. */
    @Autowired(required = false)
    private MetadataInventoryCache metadataInventoryCache;

    /**
     * The inventory aggregates embed data-source master data, so a source change has to drop the
     * cached snapshots; otherwise the ingestion dashboard keeps serving the pre-change aggregate
     * until its soft TTL expires.
     */
    private void invalidateInventorySnapshots() {
        if (metadataInventoryCache == null) {
            return;
        }

        /*
         * These calls run inside the write transaction. Invalidating before commit lets a
         * concurrent dashboard read the old rows and store them under the new epoch, which then
         * survives the commit. Drop the snapshots only after the data is visible to readers.
         */
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(
                    new TransactionSynchronization() {
                        @Override
                        public void afterCommit() {
                            doInvalidateInventorySnapshots();
                        }
                    });
            return;
        }

        doInvalidateInventorySnapshots();
    }

    private void doInvalidateInventorySnapshots() {
        try {
            metadataInventoryCache.invalidateAllSnapshots();
        } catch (Exception e) {
            log.warn("Invalidate metadata inventory snapshots failed", e);
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DataSource createDataSource(DataSourceDTO dto) {
        applyCreateUsageDefaults(dto);
        validateCreateRequest(dto);
        BusinessSystemOwnership ownership = resolveActiveBusinessSystem(dto.getBusinessSystemId());

        try {
            String connectionJson = dto.getConnectionParams();
            ConnectionParam connectionParam =
                    DataSourceUtils.buildConnectionParams(dto.getDbType(), connectionJson);

            DataSourceUtils.checkDatasourceParam(connectionParam);

            checkConnection(dto.getDbType(), connectionParam);

            DataSource entity = ConvertUtil.sourceToTarget(dto, DataSource.class);
            entity.setName(dto.getName().trim());
            entity.setBusinessSystemId(ownership.system().getId());
            // Legacy data_source_unit is nullable. Canonical ownership is kept only in business_system_id.
            entity.setDataSourceUnit(null);
            entity.setConnectionParams(JSONUtils.toJsonString(connectionParam));
            entity.setOriginalJson(connectionJson);

            entity.setConnStatus(ConnStatus.CONNECTED_SUCCESS);
            entity.setStatus(DataSourceLifecycleStatus.ENABLED);
            entity.setSystemManaged(false);
            entity.setSystemKey(null);

            Integer currentUserId = currentUserProvider.getCurrentUserId();
            entity.setCreateUserId(currentUserId);
            entity.setUpdateUserId(currentUserId);

            entity.initInsert();

            dataSourceDao.insert(entity);
            metadataBindingCommandService.createForDataSource(entity.getId());
            invalidateInventorySnapshots();
            return entity;
        } catch (DuplicateKeyException e) {
            log.warn("Create data source failed due to duplicate key, name={}", dto.getName(), e);
            throw new ServiceException(Status.DATASOURCE_EXIST);
        } catch (ServiceException e) {
            throw e;
        } catch (Exception e) {
            log.error("Create data source failed, name={}, dbType={}", dto.getName(), dto.getDbType(), e);
            throw new ServiceException(Status.INTERNAL_SERVER_ERROR_ARGS, e.getMessage());
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DataSource updateDataSource(Long id, DataSourceDTO dto) {
        validateId(id);

        DataSource existing = getDataSourceOrThrow(id);
        ensureUserManaged(existing);
        ensureNotRevokedOrDeleting(existing);
        applyUpdateUsageDefaults(existing, dto);
        validateUpdateRequest(id, dto);
        validateUsageChangeAllowed(existing, dto);
        BusinessSystemOwnership ownership = resolveActiveBusinessSystem(dto.getBusinessSystemId());

        try {
            String connectionJson = dto.getConnectionParams();
            if (java.util.Objects.equals(dto.getDbType(), existing.getDbType())) {
                connectionJson = DataSourceSecretSupport.mergeSecrets(
                        dto.getDbType(), connectionJson, existing.getOriginalJson(), existing.getConnectionParams());
            }
            ConnectionParam connectionParam =
                    DataSourceUtils.buildConnectionParams(dto.getDbType(), connectionJson);
            DataSourceUtils.checkDatasourceParam(connectionParam);

            // 修改也需要限制，离线任务下次运行时会导致任务被变更
            checkDataSourceNotUsed(id, "修改");

            // 连接配置变更时复用测试连接的检查，通过后再持久化并通知 OpenMetadata。
            String normalizedConnectionJson = JSONUtils.toJsonString(connectionParam);
            boolean verifyConnection = dto.getDbType() == DbType.DAMENG
                    || dto.getDbType() != existing.getDbType()
                    || !Objects.equals(normalizedConnectionJson, existing.getConnectionParams());
            if (verifyConnection) {
                checkConnection(dto.getDbType(), connectionParam);
            }

            // Connection validation ran without a row lock. Recheck after taking the lock
            // so an edit prepared before deletion cannot restore the source or its binding.
            DataSource current = lockUserManagedDataSource(id);
            ensureNotRevokedOrDeleting(current);

            DataSource entity = ConvertUtil.sourceToTarget(dto, DataSource.class);
            entity.setId(id);
            entity.setName(dto.getName().trim());
            entity.setBusinessSystemId(ownership.system().getId());
            // Do not mutate the legacy compatibility value on canonical updates.
            entity.setDataSourceUnit(current.getDataSourceUnit());
            entity.setSourceEnabled(dto.getSourceEnabled());
            entity.setSinkEnabled(dto.getSinkEnabled());
            entity.setConnectionParams(normalizedConnectionJson);
            entity.setOriginalJson(connectionJson);
            entity.setConnStatus(verifyConnection ? ConnStatus.CONNECTED_SUCCESS : current.getConnStatus());
            entity.setStatus(current.getStatus() == null
                    ? DataSourceLifecycleStatus.ENABLED
                    : current.getStatus());
            entity.initUpdate();
            entity.setCreateUserId(current.getCreateUserId());
            entity.setUpdateUserId(currentUserProvider.getCurrentUserId());
            entity.setCreateTime(current.getCreateTime());

            dataSourceDao.updateById(entity);
            metadataBindingCommandService.markConfigurationChanged(id);
            invalidateInventorySnapshots();
            return entity;
        } catch (DuplicateKeyException e) {
            log.warn("Update data source failed due to duplicate key, id={}, name={}", id, dto.getName(), e);
            throw new ServiceException(Status.DATASOURCE_EXIST);
        } catch (ServiceException e) {
            throw e;
        } catch (Exception e) {
            log.error("Update data source failed, id={}, name={}, dbType={}", id, dto.getName(), dto.getDbType(), e);
            throw new ServiceException(Status.INTERNAL_SERVER_ERROR_ARGS, e.getMessage());
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public boolean updateDataSourceUsage(Long id, Boolean sourceEnabled, Boolean sinkEnabled) {
        validateId(id);
        if (sourceEnabled == null || sinkEnabled == null
                || (!sourceEnabled && !sinkEnabled)) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "At least one data source usage must be enabled.");
        }

        DataSource existing = lockUserManagedDataSource(id);
        ensureNotRevokedOrDeleting(existing);
        if (sourceEnabled && !DataSourceUsageValidator.supportsConnector(
                existing.getDbType(), DataSourceUsage.SOURCE, null)) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "This connector cannot be used as a source.");
        }
        if (sinkEnabled && !DataSourceUsageValidator.supportsConnector(
                existing.getDbType(), DataSourceUsage.SINK, null)) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "This connector cannot be used as a target.");
        }

        DataSourceDTO usageUpdate = new DataSourceDTO();
        usageUpdate.setSourceEnabled(sourceEnabled);
        usageUpdate.setSinkEnabled(sinkEnabled);
        validateUsageChangeAllowed(existing, usageUpdate);

        DataSource entity = new DataSource();
        entity.setId(id);
        entity.setSourceEnabled(sourceEnabled);
        entity.setSinkEnabled(sinkEnabled);
        entity.setUpdateUserId(currentUserProvider.getCurrentUserId());
        entity.initUpdate();
        dataSourceDao.updateById(entity);
        invalidateInventorySnapshots();
        return true;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DataSource assignBusinessSystem(Long id, Long businessSystemId) {
        validateId(id);

        DataSource existing = lockUserManagedDataSource(id);
        if (existing.getStatus() == DataSourceLifecycleStatus.REVOKED) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "已注销的数据源无法重新归属。");
        }

        BusinessSystemOwnership ownership = resolveActiveBusinessSystem(businessSystemId);
        if (java.util.Objects.equals(existing.getBusinessSystemId(), ownership.system().getId())) {
            return existing;
        }

        DataSource entity = new DataSource();
        entity.setId(id);
        entity.setBusinessSystemId(ownership.system().getId());
        entity.setUpdateUserId(currentUserProvider.getCurrentUserId());
        entity.initUpdate();
        dataSourceDao.updateById(entity);
        metadataBindingCommandService.markConfigurationChanged(id);
        invalidateInventorySnapshots();
        return getDataSourceOrThrow(id);
    }

    @Override
    public DataSource selectById(Long id) {
        validateId(id);
        return getDataSourceOrThrow(id);
    }

    @Override
    public PaginationResult<DataSourceVO> queryDataSourceListPaging(DataSourceDTO dto) {
        try {
            if (dto == null) {
                dto = new DataSourceDTO();
            }
            normalizePage(dto);
            Collection<Long> systemIds = null;
            if (dto.getUnitId() != null) {
                systemIds = businessSystemDao.queryByUnitId(dto.getUnitId()).stream()
                        .map(NonNullFunctions.from(BusinessSystem::getId))
                        .filter(java.util.Objects::nonNull)
                        .collect(Collectors.toList());
            }

            IPage<DataSource> pageResult = dataSourceDao.queryPage(dto, systemIds);
            List<DataSourceVO> records =
                    ConvertUtil.sourceListToTarget(pageResult.getRecords(), DataSourceVO.class);

            Map<Long, BusinessSystem> systems = loadBusinessSystems(pageResult.getRecords());
            Map<Long, DataSourceUnit> units = loadUnits(systems);
            Map<Long, MetadataSourceBinding> bindings = loadMetadataBindings(pageResult.getRecords());
            boolean metadataEnabled = metadataConfigResolver != null && metadataConfigResolver.isEnabled();
            records.forEach(record -> {
                fillDerivedFields(record, systems, units);
                fillMetadataFields(record, bindings.get(record.getId()), metadataEnabled);
                fillAgentCapabilities(record);
                DataSourceSecretSupport.redact(record);
            });

            return PaginationResult.buildSuc(records, pageResult);
        } catch (ServiceException e) {
            throw e;
        } catch (Exception e) {
            // Do not log the DTO: it may contain the datasource connection JSON/password.
            log.error("Query data source list paging failed: pageNo={}, pageSize={}, dbType={}, unitId={}, businessSystemId={}",
                    dto == null ? null : dto.getPageNo(),
                    dto == null ? null : dto.getPageSize(),
                    dto == null ? null : dto.getDbType(),
                    dto == null ? null : dto.getUnitId(),
                    dto == null ? null : dto.getBusinessSystemId(),
                    e);
            throw new ServiceException(Status.INTERNAL_SERVER_ERROR_ARGS, e.getMessage());
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long datasourceId) {
        validateId(datasourceId);
        lockUserManagedDataSource(datasourceId);

        try {
            checkDataSourceNotUsedByAnyJob(datasourceId);
            checkDataSourceNotUsedByLake(datasourceId);
            requestDataSourceDeletion(datasourceId, metadataConfigResolver.isEnabled());
            invalidateInventorySnapshots();
        } catch (ServiceException e) {
            throw e;
        } catch (Exception e) {
            log.error("Delete data source failed, id={}", datasourceId, e);
            throw new ServiceException(Status.INTERNAL_SERVER_ERROR_ARGS, e.getMessage());
        }
    }

    @Override
    public boolean isDataSourceUsed(Long datasourceId) {
        validateId(datasourceId);
        getDataSourceOrThrow(datasourceId);
        return isReferencedByAnyJob(datasourceId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public boolean updateStatus(Long id, DataSourceLifecycleStatus status) {
        validateId(id);
        if (status == null) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "status");
        }

        DataSource existing = lockUserManagedDataSource(id);
        DataSourceLifecycleStatus currentStatus = existing.getStatus() == null
                ? DataSourceLifecycleStatus.ENABLED
                : existing.getStatus();

        if (currentStatus == DataSourceLifecycleStatus.REVOKED
                && status != DataSourceLifecycleStatus.REVOKED) {
            throw new ServiceException(
                    Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "已注销的数据源无法启用或停用。");
        }

        if (currentStatus == status) {
            return true;
        }

        try {
            if (status != DataSourceLifecycleStatus.ENABLED) {
                checkDataSourceNotUsed(id, status == DataSourceLifecycleStatus.REVOKED
                        ? "注销"
                        : "停用");
                if (status == DataSourceLifecycleStatus.REVOKED) {
                    checkDataSourceNotUsedByLake(id);
                }
            }

            DataSource entity = new DataSource();
            entity.setId(id);
            entity.setStatus(status);
            entity.initUpdate();
            boolean updated = dataSourceDao.updateById(entity);
            invalidateInventorySnapshots();
            return updated;
        } catch (ServiceException e) {
            throw e;
        } catch (Exception e) {
            log.error("Update data source status failed, id={}, status={}", id, status, e);
            throw new ServiceException(Status.INTERNAL_SERVER_ERROR_ARGS, e.getMessage());
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public boolean batchDelete(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "ids");
        }

        try {
            List<Long> distinctIds = ids.stream()
                    .filter(id -> id != null && id > 0)
                    .distinct()
                    .sorted()
                    .collect(Collectors.toList());

            if (distinctIds.isEmpty()) {
                throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "ids");
            }

            for (Long id : distinctIds) {
                lockUserManagedDataSource(id);
            }

            checkDataSourcesNotUsed(distinctIds);

            boolean metadataEnabled = metadataConfigResolver.isEnabled();
            for (Long id : distinctIds) {
                checkDataSourceNotUsedByLake(id);
                requestDataSourceDeletion(id, metadataEnabled);
            }
            invalidateInventorySnapshots();
            return true;
        } catch (ServiceException e) {
            throw e;
        } catch (Exception e) {
            log.error("Batch delete data sources failed, ids={}", ids, e);
            throw new ServiceException(Status.INTERNAL_SERVER_ERROR_ARGS, e.getMessage());
        }
    }

    @Override
    public Boolean connectionTest(Long id) {
        validateId(id);
        DataSource dataSource = getDataSourceOrThrow(id);
        return testConnection(dataSource);
    }

    @Override
    public Boolean batchConnectionTest(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "ids");
        }

        return ids.parallelStream().allMatch(this::connectionTest);
    }

    @Override
    public Boolean connectionTestWithParam(String connJson) {
        if (StringUtils.isBlank(connJson)) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "connectionParams");
        }

        String failureStage = "连接参数构建阶段";
        try {
            DbType dbType = extractDbType(connJson);
            ConnectionParam param = DataSourceUtils.buildConnectionParams(dbType, connJson);
            DataSourceUtils.checkDatasourceParam(param);
            failureStage = "连接验证阶段";
            return checkConnection(dbType, param);
        } catch (ServiceException e) {
            if ("连接参数构建阶段".equals(failureStage)) {
                throw connectionParameterBuildFailure(e);
            }
            throw e;
        } catch (Exception e) {
            if ("连接参数构建阶段".equals(failureStage)) {
                throw connectionParameterBuildFailure(e);
            }
            String detail = getConnectionFailureDetail(e);
            log.error("数据源连接验证阶段失败，causeType={}",
                    org.apache.seatunnel.web.api.utils.RedactedErrors.typeOf(e),
                    org.apache.seatunnel.web.api.utils.RedactedErrors.redacted(e, detail));
            throw new ServiceException(Status.DATASOURCE_CONNECT_TEST_ERROR,
                    "连接验证阶段失败：" + detail);
        }
    }

    @Override
    public Boolean connectionTestWithParam(Long id, String connJson) {
        if (id == null) {
            return connectionTestWithParam(connJson);
        }
        validateId(id);
        DataSource existing = getDataSourceOrThrow(id);
        ensureUserManaged(existing);
        String connectionJson;
        try {
            DbType editedType = extractDbType(connJson);
            connectionJson = connJson;
            if (java.util.Objects.equals(editedType, existing.getDbType())) {
                connectionJson = DataSourceSecretSupport.mergeSecrets(
                        editedType, connJson, existing.getOriginalJson(), existing.getConnectionParams());
            }
        } catch (ServiceException e) {
            throw connectionParameterBuildFailure(e);
        } catch (Exception e) {
            throw connectionParameterBuildFailure(e);
        }
        return connectionTestWithParam(connectionJson);
    }

    /** Converts parameter parsing failures into a useful, credential-safe connection-test error. */
    private ServiceException connectionParameterBuildFailure(Throwable error) {
        String detail = getConnectionFailureDetail(error);
        if (StringUtils.isBlank(detail)) {
            detail = error.getClass().getSimpleName();
        }
        String message = "连接参数构建阶段失败：" + detail;
        log.error("数据源连接参数构建阶段失败，causeType={}",
                org.apache.seatunnel.web.api.utils.RedactedErrors.typeOf(error),
                org.apache.seatunnel.web.api.utils.RedactedErrors.redacted(error, message));
        int code = error instanceof ServiceException serviceException
                ? serviceException.getCode()
                : Status.DATASOURCE_CONNECT_TEST_ERROR.getCode();
        return new ServiceException(code, message);
    }

    @Override
    public List<DataSourceVO> listAll() {
        try {
            List<DataSource> entities = dataSourceDao.queryAll();
            List<DataSourceVO> result = ConvertUtil.sourceListToTarget(entities, DataSourceVO.class);
            Map<Long, BusinessSystem> systems = loadBusinessSystems(entities);
            Map<Long, DataSourceUnit> units = loadUnits(systems);
            Map<Long, MetadataSourceBinding> bindings = loadMetadataBindings(entities);
            boolean metadataEnabled = metadataConfigResolver != null && metadataConfigResolver.isEnabled();
            result.forEach(record -> {
                fillDerivedFields(record, systems, units);
                fillMetadataFields(record, bindings.get(record.getId()), metadataEnabled);
                fillAgentCapabilities(record);
                DataSourceSecretSupport.redact(record);
            });
            return result;
        } catch (Exception e) {
            log.error("List all data sources failed", e);
            throw new ServiceException(Status.INTERNAL_SERVER_ERROR_ARGS, e.getMessage());
        }
    }

    @Override
    public List<String> listDataSourceUnits() {
        try {
            return dataSourceDao.queryDataSourceUnits();
        } catch (Exception e) {
            log.error("List data source units failed", e);
            throw new ServiceException(Status.INTERNAL_SERVER_ERROR_ARGS, e.getMessage());
        }
    }

    @Override
    public Map<String, Object> uploadJdbcDriver(MultipartFile file, String pluginType, boolean overwrite) {
        validateJdbcDriverFile(file);

        String originalFilename = file.getOriginalFilename();
        assert originalFilename != null;
        String filename = Paths.get(originalFilename).getFileName().toString();
        Path targetDir = JdbcDriverDirectoryResolver.resolveDirectory();

        try {
            Files.createDirectories(targetDir);

            Path targetFile = targetDir.resolve(filename).normalize();
            if (!targetFile.startsWith(targetDir)) {
                throw new ServiceException(Status.DATASOURCE_FILE_NAME_INVALID);
            }

            if (Files.exists(targetFile) && !overwrite) {
                throw new ServiceException(Status.DATASOURCE_FILE_EXIST);
            }

            Path tempFile = Files.createTempFile(targetDir, filename + ".", ".uploading");
            try (InputStream inputStream = file.getInputStream()) {
                Files.copy(inputStream, tempFile, StandardCopyOption.REPLACE_EXISTING);

                CopyOption[] moveOptions = overwrite
                        ? new CopyOption[]{StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE}
                        : new CopyOption[]{StandardCopyOption.ATOMIC_MOVE};

                Files.move(tempFile, targetFile, moveOptions);
            } finally {
                try {
                    Files.deleteIfExists(tempFile);
                } catch (IOException ex) {
                    log.warn("Delete temp jdbc driver file failed, tempFile={}", tempFile, ex);
                }
            }

            Map<String, Object> result = new HashMap<>(4);
            result.put("fileName", filename);
            result.put("absolutePath", targetFile.toAbsolutePath().toString());
            result.put("driverLocation", filename);
            result.put("pluginType", pluginType);

            return result;
        } catch (ServiceException e) {
            throw e;
        } catch (Exception e) {
            log.error("Upload jdbc driver failed, fileName={}", filename, e);
            throw new ServiceException(Status.DATASOURCE_UPLOAD_FAILED, e.getMessage());
        }
    }

    @Override
    public List<DBOptionVO> option(String dbType) {
        return option(dbType, null, null);
    }

    @Override
    public List<DBOptionVO> option(String dbType, DataSourceUsage usage, String pluginName) {
        try {
            List<DataSource> entities = dataSourceDao.queryByDbType(dbType);
            return entities.stream()
                    .filter(entity -> entity.getStatus() == null
                            || entity.getStatus() == DataSourceLifecycleStatus.ENABLED)
                    .filter(entity -> usage == null || isEnabledForUsage(entity, usage))
                    .filter(entity -> usage == null || DataSourceUsageValidator.supportsConnector(
                            entity.getDbType(), usage, pluginName))
                    .map(this::toOptionVO)
                    .collect(Collectors.toList());
        } catch (Exception e) {
            log.error("Query data source options failed, dbType={}", dbType, e);
            throw new ServiceException(Status.INTERNAL_SERVER_ERROR_ARGS, e.getMessage());
        }
    }

    private void applyUpdateUsageDefaults(DataSource existing, DataSourceDTO dto) {
        if (dto.getSourceEnabled() == null) {
            dto.setSourceEnabled(existing.getSourceEnabled() == null || existing.getSourceEnabled());
        }
        if (dto.getSinkEnabled() == null) {
            dto.setSinkEnabled(existing.getSinkEnabled() == null || existing.getSinkEnabled());
        }
    }

    private void validateUsageChangeAllowed(DataSource existing, DataSourceDTO dto) {
        if (isEnabledForUsage(existing, DataSourceUsage.SOURCE) && Boolean.FALSE.equals(dto.getSourceEnabled())
                && isReferencedOnSourceSide(existing.getId())) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "The source usage cannot be removed while a task uses this data source as a source.");
        }
        if (isEnabledForUsage(existing, DataSourceUsage.SINK) && Boolean.FALSE.equals(dto.getSinkEnabled())
                && isReferencedOnSinkSide(existing.getId())) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "The sink usage cannot be removed while a task uses this data source as a target.");
        }
    }

    private boolean isReferencedOnSourceSide(Long datasourceId) {
        return jobDefinitionDao.existsBySourceDatasourceId(datasourceId)
                || streamingJobDefinitionDao.existsBySourceDatasourceId(datasourceId)
                || (lakeOdsDatabaseBindingDao != null
                    && lakeOdsDatabaseBindingDao.existsActiveBySourceDataSourceId(datasourceId))
                || (lakeExternalCatalogBindingDao != null
                    && lakeExternalCatalogBindingDao.existsActiveBySourceDataSourceId(datasourceId))
                || (lakeSourceObjectRefDao != null
                    && lakeSourceObjectRefDao.existsActiveBySourceDataSourceId(datasourceId))
                || hasScriptDatasourceReference(datasourceId, DataSourceUsage.SOURCE);
    }

    private boolean isReferencedOnSinkSide(Long datasourceId) {
        return jobDefinitionDao.existsBySinkDatasourceId(datasourceId)
                || streamingJobDefinitionDao.existsBySinkDatasourceId(datasourceId)
                || offlineImportTaskDao.existsByTargetDatasourceId(datasourceId)
                || hasScriptDatasourceReference(datasourceId, DataSourceUsage.SINK);
    }

    private boolean hasScriptDatasourceReference(Long datasourceId, DataSourceUsage usage) {
        String section = usage == DataSourceUsage.SOURCE ? "source" : "sink";
        for (JobDefinitionContentEntity content : latestBatchContents()) {
            if (content.getMode() == JobDefinitionMode.SCRIPT
                    && scriptContainsDatasource(content.getDefinitionContent(), datasourceId, section,
                            content.getJobDefinitionId())) {
                return true;
            }
        }
        for (StreamingJobDefinitionContentEntity content : latestStreamingContents()) {
            if (content.getMode() == JobDefinitionMode.SCRIPT
                    && scriptContainsDatasource(content.getDefinitionContent(), datasourceId, section,
                            content.getJobDefinitionId())) {
                return true;
            }
        }
        return false;
    }

    private List<JobDefinitionContentEntity> latestBatchContents() {
        List<JobDefinitionContentEntity> all = jobDefinitionContentDao.queryAll();
        if (all == null || all.isEmpty()) {
            return Collections.emptyList();
        }
        Map<Long, Integer> currentVersions = new HashMap<>();
        List<JobDefinitionEntity> definitions = jobDefinitionDao.queryAll();
        if (definitions != null) {
            for (JobDefinitionEntity definition : definitions) {
                if (definition != null && definition.getId() != null && definition.getJobVersion() != null) {
                    currentVersions.put(definition.getId(), definition.getJobVersion());
                }
            }
        }
        List<JobDefinitionContentEntity> current = new java.util.ArrayList<>();
        for (JobDefinitionContentEntity content : all) {
            if (content == null || content.getJobDefinitionId() == null || content.getVersion() == null) {
                continue;
            }
            Integer currentVersion = currentVersions.get(content.getJobDefinitionId());
            if (Objects.equals(content.getVersion(), currentVersion)) {
                current.add(content);
            }
        }
        return List.copyOf(current);
    }

    private List<StreamingJobDefinitionContentEntity> latestStreamingContents() {
        List<StreamingJobDefinitionContentEntity> all = streamingJobDefinitionContentDao.queryAll();
        if (all == null || all.isEmpty()) {
            return Collections.emptyList();
        }
        Map<Long, Integer> currentVersions = new HashMap<>();
        List<StreamingJobDefinitionEntity> definitions = streamingJobDefinitionDao.queryAll();
        if (definitions != null) {
            for (StreamingJobDefinitionEntity definition : definitions) {
                if (definition != null && definition.getId() != null && definition.getJobVersion() != null) {
                    currentVersions.put(definition.getId(), definition.getJobVersion());
                }
            }
        }
        List<StreamingJobDefinitionContentEntity> current = new java.util.ArrayList<>();
        for (StreamingJobDefinitionContentEntity content : all) {
            if (content == null || content.getJobDefinitionId() == null || content.getVersion() == null) {
                continue;
            }
            Integer currentVersion = currentVersions.get(content.getJobDefinitionId());
            if (Objects.equals(content.getVersion(), currentVersion)) {
                current.add(content);
            }
        }
        return List.copyOf(current);
    }

    private boolean scriptContainsDatasource(
            String definitionContent, Long datasourceId, String section, Long jobDefinitionId) {
        try {
            String hocon = null;
            try {
                ScriptJobContent script = JSONUtils.parseObject(definitionContent, ScriptJobContent.class);
                hocon = script == null ? null : script.getHoconContent();
            } catch (Exception ignored) {
                // Older rows may contain raw HOCON rather than the JSON wrapper.
            }
            if (StringUtils.isBlank(hocon)) {
                // Compatibility with rows that stored raw HOCON before the content wrapper was added.
                hocon = definitionContent;
            }
            return scriptJobDefinitionParser.extractDatasourceIds(hocon, section).contains(datasourceId);
        } catch (Exception e) {
            // Stored scripts were validated when saved; fail closed if a historical row cannot be inspected.
            log.warn("Unable to inspect stored script datasource references, jobDefinitionId={}",
                    jobDefinitionId, e);
            return true;
        }
    }

    void applyCreateUsageDefaults(DataSourceDTO dto) {
        if (dto == null) {
            return;
        }
        if (dto.getSourceEnabled() == null) {
            dto.setSourceEnabled(DataSourceUsageValidator.supportsConnector(
                    dto.getDbType(), DataSourceUsage.SOURCE, null));
        }
        if (dto.getSinkEnabled() == null) {
            dto.setSinkEnabled(DataSourceUsageValidator.supportsConnector(
                    dto.getDbType(), DataSourceUsage.SINK, null));
        }
    }

    private static boolean isEnabledForUsage(DataSource dataSource, DataSourceUsage usage) {
        if (usage == DataSourceUsage.SOURCE) {
            return dataSource.getSourceEnabled() == null || dataSource.getSourceEnabled();
        }
        return dataSource.getSinkEnabled() == null || dataSource.getSinkEnabled();
    }



    private void checkDataSourceNotUsedByAnyJob(Long datasourceId) {
        if (isReferencedByAnyJob(datasourceId)) {
            throw new ServiceException("数据源正在被任务使用，无法删除。");
        }
    }

    private void checkDataSourceNotUsedByLake(Long datasourceId) {
        if (lakeOdsDatabaseBindingDao != null
                && (lakeOdsDatabaseBindingDao.existsActiveBySourceDataSourceId(datasourceId)
                || lakeOdsDatabaseBindingDao.existsActiveByLakeDataSourceId(datasourceId))) {
            throw new LakeServiceException(LakeErrorCode.LAKE_RESOURCE_CONFLICT,
                    "数据源正在被物理入湖的 ODS 库绑定使用。");
        }
        if ((lakeExternalCatalogBindingDao != null
                && lakeExternalCatalogBindingDao.existsActiveBySourceDataSourceId(datasourceId))
                || (lakeSourceObjectRefDao != null
                && lakeSourceObjectRefDao.existsActiveBySourceDataSourceId(datasourceId))) {
            throw new LakeServiceException(LakeErrorCode.LAKE_RESOURCE_CONFLICT,
                    "数据源正在被入湖目录或入湖源对象引用。");
        }
    }

    private boolean isReferencedByAnyJob(Long datasourceId) {
        List<Long> datasourceIds = Collections.singletonList(datasourceId);
        return !jobDefinitionDao.selectReferencedDatasourceIds(datasourceIds).isEmpty()
                || !streamingJobDefinitionDao.selectReferencedDatasourceIds(datasourceIds).isEmpty()
                || isReferencedByOtherJob(datasourceId);
    }

    private boolean isReferencedByOtherJob(Long datasourceId) {
        return isReferencedByOfflineImport(datasourceId)
                || (cloudEdgeTasks != null && cloudEdgeTasks.referencesSink(datasourceId))
                || (scriptJobDefinitionParser != null && (hasScriptDatasourceReference(datasourceId, DataSourceUsage.SOURCE)
                    || hasScriptDatasourceReference(datasourceId, DataSourceUsage.SINK)));
    }

    private boolean isReferencedByOfflineImport(Long datasourceId) {
        return offlineImportTaskDao != null && offlineImportTaskDao.existsByTargetDatasourceId(datasourceId);
    }

    private void checkDataSourceNotUsed(Long datasourceId, String operation) {
        boolean usedByBatchJob = jobDefinitionDao.existsByDatasourceId(datasourceId);
        boolean usedByStreamingJob = streamingJobDefinitionDao.existsByDatasourceId(datasourceId);

        if (usedByBatchJob || usedByStreamingJob || isReferencedByOfflineImport(datasourceId)) {
            throw new ServiceException("数据源正在被任务使用，无法" + operation + "。");
        }
    }

    private void checkDataSourcesNotUsed(List<Long> datasourceIds) {
        List<Long> batchReferencedIds = jobDefinitionDao.selectReferencedDatasourceIds(datasourceIds);
        List<Long> streamingReferencedIds = streamingJobDefinitionDao.selectReferencedDatasourceIds(datasourceIds);

        List<Long> referencedIds = java.util.stream.Stream
                .concat(java.util.stream.Stream.concat(batchReferencedIds.stream(), streamingReferencedIds.stream()),
                        datasourceIds.stream().filter(this::isReferencedByOtherJob))
                .distinct()
                .collect(Collectors.toList());

        if (!referencedIds.isEmpty()) {
            throw new ServiceException(
                    Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "以下数据源仍被批量、实时、文件导入或云边任务引用，无法删除。数据源 ID：" + referencedIds
            );
        }
    }

    public Boolean checkConnection(DbType dbType, ConnectionParam param) {
        boolean connected;
        try {
            DataSourceProcessor processor = DataSourceUtils.getDatasourceProcessor(dbType);
            connected = processor.getConnectivityVerifier().checkDataSourceConnectivity(param);
        } catch (ServiceException e) {
            String detail = getConnectionFailureDetail(e);
            log.error("数据源连接验证阶段失败，dbType={}，causeType={}",
                    dbType,
                    org.apache.seatunnel.web.api.utils.RedactedErrors.typeOf(e),
                    org.apache.seatunnel.web.api.utils.RedactedErrors.redacted(e, detail));
            throw new ServiceException(e.getCode(), "连接验证阶段失败：" + detail);
        } catch (Exception e) {
            String detail = getConnectionFailureDetail(e);
            log.error("数据源连接验证阶段失败，dbType={}，causeType={}",
                    dbType,
                    org.apache.seatunnel.web.api.utils.RedactedErrors.typeOf(e),
                    org.apache.seatunnel.web.api.utils.RedactedErrors.redacted(e, detail));
            throw new ServiceException(Status.DATASOURCE_CONNECT_TEST_ERROR, detail);
        }

        if (!connected) {
            // Some verifiers only expose a boolean; record the failed stage without logging parameters.
            log.warn("数据源连接验证未通过，dbType={}，connectorReason=unavailable", dbType);
            throw new ServiceException(Status.DATASOURCE_CONNECT_FAILED);
        }
        return true;
    }

    /** Extracts a useful connector reason while keeping credentials out of the API and logs. */
    private String getConnectionFailureDetail(Throwable error) {
        Throwable cause = error;
        while (cause.getCause() != null && cause.getCause() != cause) {
            cause = cause.getCause();
        }
        String detail = org.apache.commons.lang3.StringUtils.firstNonBlank(
                cause.getMessage(), error.getMessage(), cause.getClass().getSimpleName());
        return org.apache.seatunnel.web.api.utils.RedactedErrors.mask(detail);
    }

    private void validateCreateRequest(DataSourceDTO dto) {
        validateDto(dto);

        String name = dto.getName().trim();
        if (dataSourceDao.checkName(name)) {
            throw new ServiceException(Status.DATASOURCE_EXIST);
        }

        if (checkDescriptionLength(dto.getRemark())) {
            throw new ServiceException(Status.DESCRIPTION_TOO_LONG_ERROR);
        }
    }

    private void validateUpdateRequest(Long id, DataSourceDTO dto) {
        validateDto(dto);

        String name = dto.getName().trim();
        if (dataSourceDao.checkNameExcludeId(name, id)) {
            throw new ServiceException(Status.DATASOURCE_EXIST);
        }

        if (checkDescriptionLength(dto.getRemark())) {
            throw new ServiceException(Status.DESCRIPTION_TOO_LONG_ERROR);
        }
    }

    private void validateDto(DataSourceDTO dto) {
        if (dto == null) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "dataSourceDTO");
        }
        if (StringUtils.isBlank(dto.getName())) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "name");
        }
        if (dto.getBusinessSystemId() == null || dto.getBusinessSystemId() <= 0) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "businessSystemId");
        }
        if (dto.getDbType() == null) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "dbType");
        }
        if (StringUtils.isBlank(dto.getConnectionParams())) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "connectionParams");
        }
        if (Boolean.FALSE.equals(dto.getSourceEnabled()) && Boolean.FALSE.equals(dto.getSinkEnabled())) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "At least one data source usage must be enabled.");
        }
    }

    private void validateId(Long id) {
        if (id == null || id <= 0) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "id");
        }
    }

    private void normalizePage(DataSourceDTO dto) {
        if (dto.getPageNo() == null || dto.getPageNo() <= 0) {
            dto.setPageNo(1);
        }
        if (dto.getPageSize() == null || dto.getPageSize() <= 0) {
            dto.setPageSize(10);
        }
    }

    private BusinessSystemOwnership resolveActiveBusinessSystem(Long businessSystemId) {
        if (businessSystemId == null || businessSystemId <= 0) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "businessSystemId");
        }

        BusinessSystem system = businessSystemDao.queryById(businessSystemId);
        if (system == null) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "businessSystemId does not exist");
        }
        if (system.getStatus() != null && !Integer.valueOf(1).equals(system.getStatus())) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "businessSystemId is inactive");
        }

        DataSourceUnit unit = dataSourceUnitDao.queryById(system.getUnitId());
        if (unit == null) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "business system unit does not exist");
        }
        if (unit.getStatus() != null && !Integer.valueOf(1).equals(unit.getStatus())) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR,
                    "business system unit is inactive");
        }
        return new BusinessSystemOwnership(system, unit);
    }

    private void validateJdbcDriverFile(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ServiceException(Status.DATASOURCE_FILE_EMPTY);
        }

        String originalFilename = file.getOriginalFilename();
        if (StringUtils.isBlank(originalFilename)) {
            throw new ServiceException(Status.DATASOURCE_FILE_NAME_INVALID);
        }

        String safeFilename = Paths.get(originalFilename).getFileName().toString();
        if (StringUtils.isBlank(safeFilename)) {
            throw new ServiceException(Status.DATASOURCE_FILE_NAME_INVALID);
        }

        if (!StringUtils.endsWithIgnoreCase(safeFilename, JDBC_JAR_SUFFIX)) {
            throw new ServiceException(Status.DATASOURCE_FILE_TYPE_ERROR);
        }

        if (file.getSize() > MAX_JDBC_DRIVER_SIZE) {
            throw new ServiceException(Status.DATASOURCE_FILE_TOO_LARGE);
        }
    }

    private DataSource getDataSourceOrThrow(Long id) {
        DataSource entity = dataSourceDao.queryById(id);
        if (entity == null) {
            throw new ServiceException(Status.DATASOURCE_NOT_EXIST);
        }
        return entity;
    }

    /** System projections are task compatibility records and cannot be changed by users. */
    private void ensureUserManaged(DataSource entity) {
        if (entity != null && (Boolean.TRUE.equals(entity.getSystemManaged())
                || StringUtils.isNotBlank(entity.getSystemKey()))) {
            throw new LakeServiceException(LakeErrorCode.LAKE_SYSTEM_DATASOURCE_READ_ONLY,
                    "系统内置数据源为只读，请前往数据湖管理页面修改 Doris ODS 连接");
        }
    }

    private DataSource lockUserManagedDataSource(Long id) {
        // Match the editor's lock order: data source row first, then metadata binding.
        DataSource source = dataSourceDao.queryByIdForUpdate(id);
        if (source == null) {
            throw new ServiceException(Status.DATASOURCE_NOT_EXIST);
        }
        ensureUserManaged(source);
        return source;
    }

    private void ensureNotRevokedOrDeleting(DataSource source) {
        if (source.getStatus() != DataSourceLifecycleStatus.REVOKED) {
            return;
        }
        MetadataSourceBinding binding = metadataBindingDao.queryByDataSourceId(source.getId());
        if (binding != null && binding.getDesiredState() == MetadataDesiredState.DELETED
                && binding.getSyncStatus() != MetadataSyncStatus.ERROR) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "数据源正在等待元数据删除，无法修改。");
        }
        throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "数据源已注销，无法修改。");
    }

    private void requestDataSourceDeletion(Long id, boolean metadataEnabled) {
        // Reconciliation claims this same row before contacting OpenMetadata. Lock the binding
        // while choosing the local fast path so an unclaimed worker cannot start provisioning it.
        MetadataSourceBinding binding = metadataBindingDao.queryByDataSourceIdForUpdate(id);
        if (!metadataEnabled || hasNeverCreatedMetadata(binding)) {
            if (binding != null) {
                metadataBindingDao.deleteByDataSourceId(id);
            }
            dataSourceDao.deleteById(id);
            log.info("Deleted local data source, id={}, metadataEnabled={}", id, metadataEnabled);
            return;
        }
        if (binding.getDesiredState() == MetadataDesiredState.DELETED
                && (binding.getSyncStatus() == MetadataSyncStatus.DELETING
                    || binding.getSyncStatus() == MetadataSyncStatus.SYNCING)) {
            return; // An existing delete request already owns the cleanup.
        }
        if (binding.getSyncStatus() == MetadataSyncStatus.SYNCING) {
            // An active reconciler can be creating remote assets before it persists their IDs.
            // Do not release its claim and let a different worker delete those assets out of order.
            throw new ServiceException("数据源正在同步元数据，完成后请重试删除。");
        }
        metadataBindingCommandService.markDeleted(id);
        markDataSourcePendingDeletion(id);
        log.info("Requested OpenMetadata cleanup before deleting data source, id={}", id);
    }

    private boolean hasNeverCreatedMetadata(MetadataSourceBinding binding) {
        if (binding == null) {
            return true;
        }
        boolean noExternalIdentifiers = StringUtils.isAllBlank(binding.getOmServiceId(), binding.getOmServiceFqn(),
                binding.getOmMetadataPipelineId(), binding.getOmMetadataPipelineFqn(),
                binding.getOmProfilerPipelineId(), binding.getOmProfilerPipelineFqn());
        if (!noExternalIdentifiers || binding.getDesiredState() != MetadataDesiredState.ACTIVE
                || (binding.getSyncedConfigVersion() != null && binding.getSyncedConfigVersion() > 0L)) {
            return false;
        }
        // A failed or in-flight reconciliation may have created assets before persisting identifiers.
        // Preserve the stable-name cleanup unless this binding is new or explicitly unsupported.
        return (binding.getSyncStatus() == MetadataSyncStatus.PENDING && Long.valueOf(0L).equals(binding.getVersion()))
                || (binding.getSyncStatus() == MetadataSyncStatus.ERROR
                    && MetadataErrorCode.CONNECTOR_NOT_SUPPORTED.name().equals(binding.getLastSyncErrorCode()));
    }

    private void markDataSourcePendingDeletion(Long id) {
        DataSource entity = new DataSource();
        entity.setId(id);
        entity.setStatus(DataSourceLifecycleStatus.REVOKED);
        entity.setUpdateUserId(currentUserProvider.getCurrentUserId());
        entity.initUpdate();
        dataSourceDao.updateById(entity);
    }

    private DbType extractDbType(String connJson) {
        String type = JSONUtils.getNodeString(connJson, "type");
        if (StringUtils.isBlank(type)) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "type");
        }

        try {
            return DbType.valueOf(type);
        } catch (IllegalArgumentException e) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "type");
        }
    }

    private Boolean testConnection(DataSource dataSource) {
        updateConnectionStatus(dataSource.getId(), ConnStatus.CONNECTING);
        String failureStage = "连接参数构建阶段";
        try {
            ConnectionParam param = DataSourceUtils.buildConnectionParams(
                    dataSource.getDbType(),
                    dataSource.getConnectionParams()
            );
            DataSourceUtils.checkDatasourceParam(param);

            failureStage = "连接验证阶段";
            boolean connected = checkConnection(dataSource.getDbType(), param);
            updateConnectionStatus(
                    dataSource.getId(),
                    connected ? ConnStatus.CONNECTED_SUCCESS : ConnStatus.CONNECTED_FAILED
            );
            return connected;
        } catch (ServiceException e) {
            updateConnectionStatus(dataSource.getId(), ConnStatus.CONNECTED_FAILED);
            String detail = org.apache.seatunnel.web.api.utils.RedactedErrors.mask(e.getMessage());
            if (org.apache.commons.lang3.StringUtils.isBlank(detail)) {
                detail = e.getClass().getSimpleName();
            }
            if ("连接参数构建阶段".equals(failureStage)) {
                detail = "连接参数构建阶段失败：" + detail;
                log.error("数据源连接参数构建阶段失败，dataSourceId={}，causeType={}",
                        dataSource.getId(),
                        org.apache.seatunnel.web.api.utils.RedactedErrors.typeOf(e),
                        org.apache.seatunnel.web.api.utils.RedactedErrors.redacted(e, detail));
            }
            throw new ServiceException(e.getCode(), detail);
        } catch (Exception e) {
            String detail = org.apache.seatunnel.web.api.utils.RedactedErrors.mask(e.getMessage());
            if (org.apache.commons.lang3.StringUtils.isBlank(detail)) {
                detail = e.getClass().getSimpleName();
            }
            log.error("数据源{}失败，dataSourceId={}，causeType={}",
                    failureStage,
                    dataSource.getId(),
                    org.apache.seatunnel.web.api.utils.RedactedErrors.typeOf(e),
                    org.apache.seatunnel.web.api.utils.RedactedErrors.redacted(e, detail));
            updateConnectionStatus(dataSource.getId(), ConnStatus.CONNECTED_FAILED);
            throw new ServiceException(Status.DATASOURCE_CONNECT_TEST_ERROR,
                    failureStage + "失败：" + detail);
        }
    }

    private void updateConnectionStatus(Long id, ConnStatus status) {
        try {
            dataSourceDao.updateConnStatus(id, status);
        } catch (Exception e) {
            log.error("Update connection status failed, id={}, status={}", id, status, e);
        }
    }

    private void fillDerivedFields(
            DataSourceVO vo, Map<Long, BusinessSystem> systems, Map<Long, DataSourceUnit> units) {
        if (vo == null) {
            return;
        }

        BusinessSystem system = vo.getBusinessSystemId() == null
                ? null
                : systems.get(vo.getBusinessSystemId());
        DataSourceUnit unit = system == null ? null : units.get(system.getUnitId());
        if (system != null) {
            vo.setSystemCode(system.getSystemCode());
            vo.setBusinessSystemName(system.getSystemName());
            vo.setUnitId(system.getUnitId());
        }
        if (unit != null) {
            vo.setUnitCode(unit.getUnitCode());
            vo.setUnitName(unit.getUnitName());
            // The old string is a derived compatibility field for canonical rows.
            vo.setDataSourceUnit(unit.getUnitName());
        } else if (StringUtils.isBlank(vo.getDataSourceUnit())) {
            vo.setDataSourceUnit(UNASSIGNED_LABEL);
            vo.setUnitName(UNASSIGNED_LABEL);
        }

        try {
            String jdbcUrl = JSONUtils.getNodeString(vo.getConnectionParams(), "url");
            if (StringUtils.isBlank(jdbcUrl)) {
                jdbcUrl = JSONUtils.getNodeString(vo.getConnectionParams(), "baseUrl");
            }
            if (StringUtils.isBlank(jdbcUrl)) {
                // Object storage and API sources store their address under a
                // connector-specific key rather than url/baseUrl.
                jdbcUrl = JSONUtils.getNodeString(vo.getConnectionParams(), "endpoint");
            }
            if (StringUtils.isBlank(jdbcUrl)) {
                jdbcUrl = JSONUtils.getNodeString(vo.getConnectionParams(), "openApiSpecUrl");
            }
            if (StringUtils.isBlank(jdbcUrl)) {
                jdbcUrl = JSONUtils.getNodeString(vo.getConnectionParams(), "host");
            }
            vo.setJdbcUrl(jdbcUrl);
        } catch (Exception e) {
            log.warn("Parse jdbc url from connection params failed");
        }

        if (vo.getEnvironment() != null) {
            vo.setEnvironmentName(vo.getEnvironment().getDescription());
        }
    }

    private static void fillMetadataFields(DataSourceVO vo, MetadataSourceBinding binding, boolean metadataEnabled) {
        if (binding == null) {
            vo.setMetadataSyncStatus("NOT_INITIALIZED");
            vo.setScanStatus(org.apache.seatunnel.web.common.enums.MetadataRunStatus.NEVER);
            vo.setProfileStatus(org.apache.seatunnel.web.common.enums.MetadataRunStatus.NEVER);
            vo.setSampleStatus(org.apache.seatunnel.web.common.enums.MetadataRunStatus.NEVER);
            return;
        }
        String metadataStatus = MetadataSyncStatusView.project(binding);
        // A previously queued delete cannot progress while OpenMetadata is off. Let the user
        // retry via the local deletion path instead of presenting a permanent in-progress state.
        vo.setMetadataSyncStatus(!metadataEnabled && "DELETING".equals(metadataStatus) ? "DELETE_PAUSED" : metadataStatus);
        vo.setScanStatus(effectiveRunStatus(binding.getScanStatus(), binding.getScanLastError(), binding.getScanLastRunTime()));
        vo.setScanLastError(binding.getScanLastError());
        vo.setScanLastRunTime(binding.getScanLastRunTime());
        vo.setScanLastSuccessTime(binding.getScanLastSuccessTime());
        vo.setProfileStatus(effectiveRunStatus(
                binding.getProfileStatus(), binding.getProfileLastError(), binding.getProfileLastRunTime()));
        vo.setProfileLastError(binding.getProfileLastError());
        vo.setProfileLastRunTime(binding.getProfileLastRunTime());
        vo.setProfileLastSuccessTime(binding.getProfileLastSuccessTime());
        vo.setSampleStatus(effectiveRunStatus(
                binding.getSampleStatus(), binding.getSampleLastError(), binding.getSampleLastRunTime()));
        vo.setSampleLastError(binding.getSampleLastError());
        vo.setSampleLastRunTime(binding.getSampleLastRunTime());
        vo.setSampleLastSuccessTime(binding.getSampleLastSuccessTime());
    }

    /**
     * Resolves which OpenMetadata agents this data source type supports. The connector
     * registry is the single source of truth, so the UI never has to guess from a
     * hard-coded type list.
     */
    private void fillAgentCapabilities(DataSourceVO vo) {
        if (vo == null) {
            return;
        }
        MetadataConnectorAdapter adapter = vo.getDbType() == null
                ? null
                : metadataConnectorRegistry.find(vo.getDbType()).orElse(null);
        vo.setSampleDataSupported(adapter != null && adapter.supportsSampleCollection());
        vo.setSampleAgentSupported(adapter != null && adapter.hasDedicatedSampleAgent());
        vo.setProfilerSupported(adapter != null && adapter.supportsProfiler());
    }
    /**
     * Older status sync could wipe FAILED to NEVER while leaving lastError set.
     * Present that combination as FAILED so list/status UIs stay honest.
     */
    private static org.apache.seatunnel.web.common.enums.MetadataRunStatus effectiveRunStatus(
            org.apache.seatunnel.web.common.enums.MetadataRunStatus status,
            String lastError,
            java.util.Date lastRunTime) {
        if (status == org.apache.seatunnel.web.common.enums.MetadataRunStatus.NEVER
                && lastError != null && !lastError.isBlank()
                && lastRunTime != null) {
            return org.apache.seatunnel.web.common.enums.MetadataRunStatus.FAILED;
        }
        return status;
    }

    private DBOptionVO toOptionVO(DataSource entity) {
        DBOptionVO option = new DBOptionVO();
        option.setValue(entity.getId());
        option.setLabel(entity.getName());
        option.setDbType(entity.getDbType());
        option.setSystemManaged(Boolean.TRUE.equals(entity.getSystemManaged()));
        option.setSystemKey(entity.getSystemKey());
        return option;
    }

    private Map<Long, BusinessSystem> loadBusinessSystems(List<DataSource> entities) {
        List<Long> ids = entities.stream()
                .map(NonNullFunctions.from(DataSource::getBusinessSystemId))
                .filter(java.util.Objects::nonNull)
                .distinct()
                .collect(Collectors.toList());
        if (ids.isEmpty()) {
            return Collections.emptyMap();
        }
        return businessSystemDao.queryByIds(ids).stream()
                .filter(system -> system != null && system.getId() != null)
                .collect(Collectors.toMap(NonNullFunctions.from(BusinessSystem::getId), item -> item, (left, right) -> left));
    }

    private Map<Long, MetadataSourceBinding> loadMetadataBindings(List<DataSource> entities) {
        List<Long> ids = entities.stream()
                .map(NonNullFunctions.from(DataSource::getId))
                .filter(java.util.Objects::nonNull)
                .collect(Collectors.toList());
        if (ids.isEmpty()) {
            return Collections.emptyMap();
        }
        return metadataBindingDao.queryByDataSourceIds(ids).stream()
                .filter(binding -> binding != null && binding.getDataSourceId() != null)
                .collect(Collectors.toMap(NonNullFunctions.from(MetadataSourceBinding::getDataSourceId), item -> item, (left, right) -> left));
    }

    private Map<Long, DataSourceUnit> loadUnits(Map<Long, BusinessSystem> systems) {
        List<Long> ids = systems.values().stream()
                .map(NonNullFunctions.from(BusinessSystem::getUnitId))
                .filter(java.util.Objects::nonNull)
                .distinct()
                .collect(Collectors.toList());
        if (ids.isEmpty()) {
            return Collections.emptyMap();
        }
        return dataSourceUnitDao.queryByIds(ids).stream()
                .filter(unit -> unit != null && unit.getId() != null)
                .collect(Collectors.toMap(NonNullFunctions.from(DataSourceUnit::getId), item -> item, (left, right) -> left));
    }

    private record BusinessSystemOwnership(BusinessSystem system, DataSourceUnit unit) {
    }
}
