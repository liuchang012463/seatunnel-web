package org.apache.seatunnel.web.api.service.impl;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import org.apache.seatunnel.web.api.governance.CloudEdgeTaskService;
import org.apache.seatunnel.web.api.metadata.OpenMetadataConfigResolver;
import org.apache.seatunnel.web.common.enums.MetadataDesiredState;
import org.apache.seatunnel.web.common.enums.MetadataSyncStatus;
import org.apache.seatunnel.web.dao.entity.MetadataSourceBinding;
import org.apache.seatunnel.web.dao.repository.OfflineImportTaskDao;
import org.apache.seatunnel.web.api.metadata.adapter.MetadataConnectorAdapter;
import org.apache.seatunnel.web.api.metadata.adapter.MetadataConnectorRegistry;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.api.lake.LakeErrorCode;
import org.apache.seatunnel.web.api.lake.LakeServiceException;
import org.apache.seatunnel.web.api.service.MetadataBindingCommandService;
import org.apache.seatunnel.web.common.enums.DataSourceLifecycleStatus;
import org.apache.seatunnel.web.dao.entity.BusinessSystem;
import org.apache.seatunnel.web.dao.entity.DataSource;
import org.apache.seatunnel.web.dao.entity.DataSourceUnit;
import org.apache.seatunnel.web.dao.repository.BusinessSystemDao;
import org.apache.seatunnel.web.dao.repository.DataSourceDao;
import org.apache.seatunnel.web.dao.repository.DataSourceUnitDao;
import org.apache.seatunnel.web.dao.repository.JobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.LakeOdsDatabaseBindingDao;
import org.apache.seatunnel.web.dao.repository.MetadataBindingDao;
import org.apache.seatunnel.web.dao.repository.StreamingJobDefinitionDao;
import org.apache.seatunnel.web.spi.bean.dto.DataSourceDTO;
import org.apache.seatunnel.web.spi.bean.entity.PaginationResult;
import org.apache.seatunnel.web.spi.bean.vo.DataSourceVO;
import org.apache.seatunnel.web.spi.datasource.BaseConnectionParam;
import org.apache.seatunnel.web.spi.enums.DbType;
import org.apache.seatunnel.web.spi.enums.Status;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import org.mockito.ArgumentCaptor;

@ExtendWith(MockitoExtension.class)
class DataSourceServiceMasterDataTest {

    @Mock
    private DataSourceDao dataSourceDao;

    @Mock
    private BusinessSystemDao businessSystemDao;

    @Mock
    private DataSourceUnitDao dataSourceUnitDao;

    @Mock
    private MetadataBindingCommandService metadataBindingCommandService;

    @Mock
    private MetadataBindingDao metadataBindingDao;

    @Mock
    private OpenMetadataConfigResolver metadataConfigResolver;

    @Mock
    private OfflineImportTaskDao offlineImportTaskDao;

    @Mock
    private CloudEdgeTaskService cloudEdgeTasks;

    @Mock
    private JobDefinitionDao jobDefinitionDao;

    @Mock
    private StreamingJobDefinitionDao streamingJobDefinitionDao;

    @Mock
    private LakeOdsDatabaseBindingDao lakeOdsDatabaseBindingDao;

    @Mock
    private CurrentUserProvider currentUserProvider;

    @Mock
    private MetadataConnectorRegistry metadataConnectorRegistry;

    @InjectMocks
    private DataSourceServiceImpl service;

    @Test
    void reportsWhichOpenMetadataAgentsEachConnectorTypeSupports() {
        DataSource database = new DataSource();
        database.setId(1L);
        database.setName("orders");
        database.setStatus(DataSourceLifecycleStatus.ENABLED);
        database.setDbType(DbType.MYSQL);

        DataSource api = new DataSource();
        api.setId(2L);
        api.setName("openapi");
        api.setStatus(DataSourceLifecycleStatus.ENABLED);
        api.setDbType(DbType.HTTP);

        Page<DataSource> page = new Page<>(1, 10);
        page.setRecords(List.of(database, api));
        page.setTotal(2);
        when(dataSourceDao.queryPage(any(DataSourceDTO.class), isNull())).thenReturn(page);
        when(metadataBindingDao.queryByDataSourceIds(List.of(1L, 2L))).thenReturn(List.of());
        MetadataConnectorAdapter databaseAdapter = agentAdapter(true, true, true);
        MetadataConnectorAdapter apiAdapter = agentAdapter(false, false, false);
        when(metadataConnectorRegistry.find(DbType.MYSQL)).thenReturn(Optional.of(databaseAdapter));
        when(metadataConnectorRegistry.find(DbType.HTTP)).thenReturn(Optional.of(apiAdapter));

        PaginationResult<DataSourceVO> result = service.queryDataSourceListPaging(new DataSourceDTO());

        DataSourceVO databaseVo = result.getData().getBizData().get(0);
        assertTrue(databaseVo.getSampleDataSupported());
        assertTrue(databaseVo.getSampleAgentSupported());
        assertTrue(databaseVo.getProfilerSupported());
        DataSourceVO apiVo = result.getData().getBizData().get(1);
        assertFalse(apiVo.getSampleDataSupported());
        assertFalse(apiVo.getSampleAgentSupported());
        assertFalse(apiVo.getProfilerSupported());
    }

    private static MetadataConnectorAdapter agentAdapter(
            boolean sampleCollection, boolean sampleAgent, boolean profiler) {
        MetadataConnectorAdapter adapter = mock(MetadataConnectorAdapter.class);
        when(adapter.supportsSampleCollection()).thenReturn(sampleCollection);
        when(adapter.hasDedicatedSampleAgent()).thenReturn(sampleAgent);
        when(adapter.supportsProfiler()).thenReturn(profiler);
        return adapter;
    }

    @Test
    void rejectsCreateWithoutCanonicalBusinessSystem() {
        DataSourceDTO dto = new DataSourceDTO();
        dto.setName("orders");
        dto.setDataSourceUnit("free text must not satisfy ownership");
        dto.setDbType(DbType.MYSQL);
        dto.setConnectionParams("{}");

        assertThrows(ServiceException.class, () -> service.createDataSource(dto));
        verify(dataSourceDao, never()).insert(any(DataSource.class));
    }

    @ParameterizedTest
    @EnumSource(value = DbType.class, names = {"KINGBASE", "POSTGRE_SQL"})
    void validatesSchemaBeforeSavingAndRequeuesMetadataAfterCorrection(DbType dbType) {
        DataSource existing = new DataSource();
        existing.setId(42L);
        existing.setDbType(dbType);
        existing.setStatus(DataSourceLifecycleStatus.ENABLED);
        when(dataSourceDao.queryById(42L)).thenReturn(existing);

        BusinessSystem system = new BusinessSystem();
        system.setId(9L);
        system.setUnitId(7L);
        system.setStatus(1);
        when(businessSystemDao.queryById(9L)).thenReturn(system);
        DataSourceUnit unit = new DataSourceUnit();
        unit.setId(7L);
        unit.setStatus(1);
        when(dataSourceUnitDao.queryById(7L)).thenReturn(unit);

        DataSourceServiceImpl validatingService = spy(service);
        doThrow(new ServiceException(Status.DATASOURCE_CONNECT_TEST_ERROR, "模式名称大小写不匹配"))
                .when(validatingService).checkConnection(eq(dbType), argThat(param ->
                        param instanceof BaseConnectionParam jdbc && "ORDERS".equals(jdbc.getSchemaName())));
        doReturn(true).when(validatingService).checkConnection(eq(dbType), argThat(param ->
                param instanceof BaseConnectionParam jdbc && "orders".equals(jdbc.getSchemaName())));

        DataSourceDTO dto = new DataSourceDTO();
        dto.setName("orders");
        dto.setBusinessSystemId(9L);
        dto.setDbType(dbType);
        dto.setConnectionParams("{\"schemaName\":\"ORDERS\"}");

        ServiceException failure = assertThrows(ServiceException.class,
                () -> validatingService.updateDataSource(42L, dto));
        assertEquals(Status.DATASOURCE_CONNECT_TEST_ERROR.getCode(), failure.getCode());
        assertTrue(failure.getMessage().contains("模式名称大小写不匹配"));
        verify(dataSourceDao, never()).updateById(any(DataSource.class));
        verify(metadataBindingCommandService, never()).markConfigurationChanged(42L);

        dto.setConnectionParams("{\"schemaName\":\"orders\"}");
        when(dataSourceDao.queryByIdForUpdate(42L)).thenReturn(existing);
        validatingService.updateDataSource(42L, dto);

        verify(dataSourceDao).updateById(any(DataSource.class));
        verify(metadataBindingCommandService).markConfigurationChanged(42L);

        DataSource revokedDuringValidation = new DataSource();
        revokedDuringValidation.setId(42L);
        revokedDuringValidation.setStatus(DataSourceLifecycleStatus.REVOKED);
        when(dataSourceDao.queryByIdForUpdate(42L)).thenReturn(revokedDuringValidation);
        ServiceException concurrentDelete = assertThrows(ServiceException.class,
                () -> validatingService.updateDataSource(42L, dto));
        assertTrue(concurrentDelete.getMessage().contains("已注销"));
        verify(dataSourceDao).updateById(any(DataSource.class));
        verify(metadataBindingCommandService).markConfigurationChanged(42L);
    }

    @Test
    void mapsCanonicalNamesAndHistoricalUnassignedRows() {
        DataSource canonical = new DataSource();
        canonical.setId(1L);
        canonical.setName("orders");
        canonical.setBusinessSystemId(9L);
        canonical.setStatus(DataSourceLifecycleStatus.ENABLED);
        canonical.setDbType(DbType.MYSQL);

        DataSource historical = new DataSource();
        historical.setId(2L);
        historical.setName("legacy");
        historical.setStatus(DataSourceLifecycleStatus.ENABLED);
        historical.setDbType(DbType.MYSQL);

        BusinessSystem system = new BusinessSystem();
        system.setId(9L);
        system.setUnitId(7L);
        system.setSystemCode("OMS");
        system.setSystemName("Order System");

        DataSourceUnit unit = new DataSourceUnit();
        unit.setId(7L);
        unit.setUnitCode("HQ");
        unit.setUnitName("Headquarters");

        Page<DataSource> page = new Page<>(1, 10);
        page.setRecords(List.of(canonical, historical));
        page.setTotal(2);
        when(dataSourceDao.queryPage(any(DataSourceDTO.class), isNull())).thenReturn(page);
        when(businessSystemDao.queryByIds(List.of(9L))).thenReturn(List.of(system));
        when(dataSourceUnitDao.queryByIds(List.of(7L))).thenReturn(List.of(unit));
        when(metadataBindingDao.queryByDataSourceIds(List.of(1L, 2L))).thenReturn(List.of());

        PaginationResult<DataSourceVO> result = service.queryDataSourceListPaging(new DataSourceDTO());

        assertEquals("Headquarters", result.getData().getBizData().get(0).getDataSourceUnit());
        assertEquals("Order System", result.getData().getBizData().get(0).getBusinessSystemName());
        assertEquals(7L, result.getData().getBizData().get(0).getUnitId());
        assertEquals("待归属", result.getData().getBizData().get(1).getDataSourceUnit());
        assertEquals("NOT_INITIALIZED", result.getData().getBizData().get(0).getMetadataSyncStatus());
    }

    @Test
    void deletionKeepsTheLocalSourceUntilTheReconcilerCleansOpenMetadata() {
        DataSource source = new DataSource();
        source.setId(42L);
        source.setStatus(DataSourceLifecycleStatus.ENABLED);
        when(dataSourceDao.queryByIdForUpdate(42L)).thenReturn(source);
        when(jobDefinitionDao.selectReferencedDatasourceIds(List.of(42L))).thenReturn(List.of());
        when(streamingJobDefinitionDao.selectReferencedDatasourceIds(List.of(42L))).thenReturn(List.of());
        when(currentUserProvider.getCurrentUserId()).thenReturn(1);

        MetadataSourceBinding binding = new MetadataSourceBinding();
        binding.setOmServiceId("existing-service");
        when(metadataConfigResolver.isEnabled()).thenReturn(true);
        when(metadataBindingDao.queryByDataSourceIdForUpdate(42L)).thenReturn(binding);

        service.delete(42L);

        verify(metadataBindingCommandService).markDeleted(42L);
        verify(dataSourceDao, never()).deleteById(42L);
        ArgumentCaptor<DataSource> update = ArgumentCaptor.forClass(DataSource.class);
        verify(dataSourceDao).updateById(update.capture());
        assertEquals(DataSourceLifecycleStatus.REVOKED, update.getValue().getStatus());
    }

    @Test
    void removesRevokedSourceAndItsBindingImmediatelyWhenOpenMetadataIsDisabled() {
        DataSource source = new DataSource();
        source.setId(42L);
        source.setStatus(DataSourceLifecycleStatus.REVOKED);
        MetadataSourceBinding binding = new MetadataSourceBinding();
        binding.setOmServiceId("metadata-no-longer-enabled");
        when(dataSourceDao.queryByIdForUpdate(42L)).thenReturn(source);
        when(metadataBindingDao.queryByDataSourceIdForUpdate(42L)).thenReturn(binding);

        service.delete(42L);

        verify(metadataBindingDao).deleteByDataSourceId(42L);
        verify(dataSourceDao).deleteById(42L);
        verify(metadataBindingCommandService, never()).markDeleted(42L);
    }

    @Test
    void batchDeleteUsesLocalPathForFreshBindingAndSchedulesCleanupForExistingMetadata() {
        DataSource source = new DataSource();
        source.setStatus(DataSourceLifecycleStatus.REVOKED);
        when(dataSourceDao.queryByIdForUpdate(41L)).thenReturn(source);
        when(dataSourceDao.queryByIdForUpdate(42L)).thenReturn(source);
        when(metadataConfigResolver.isEnabled()).thenReturn(true);
        MetadataSourceBinding fresh = new MetadataSourceBinding();
        fresh.setDesiredState(MetadataDesiredState.ACTIVE);
        fresh.setSyncedConfigVersion(0L);
        fresh.setVersion(0L);
        fresh.setSyncStatus(MetadataSyncStatus.PENDING);
        MetadataSourceBinding claimed = new MetadataSourceBinding();
        claimed.setDesiredState(MetadataDesiredState.ACTIVE);
        claimed.setVersion(1L);
        claimed.setSyncStatus(MetadataSyncStatus.READY);
        when(metadataBindingDao.queryByDataSourceIdForUpdate(41L)).thenReturn(fresh);
        when(metadataBindingDao.queryByDataSourceIdForUpdate(42L)).thenReturn(claimed);

        assertTrue(service.batchDelete(List.of(42L, 41L)));

        verify(metadataBindingDao).deleteByDataSourceId(41L);
        verify(dataSourceDao).deleteById(41L);
        verify(dataSourceDao, never()).deleteById(42L);
        verify(metadataBindingCommandService).markDeleted(42L);
    }

    @Test
    void deletionCannotInvalidateAnActiveMetadataReconcilerClaim() {
        when(dataSourceDao.queryByIdForUpdate(42L)).thenReturn(new DataSource());
        when(metadataConfigResolver.isEnabled()).thenReturn(true);
        MetadataSourceBinding binding = new MetadataSourceBinding();
        binding.setDesiredState(MetadataDesiredState.ACTIVE);
        binding.setSyncStatus(MetadataSyncStatus.SYNCING);
        when(metadataBindingDao.queryByDataSourceIdForUpdate(42L)).thenReturn(binding);

        ServiceException error = assertThrows(ServiceException.class, () -> service.delete(42L));

        assertTrue(error.getMessage().contains("正在同步元数据"));
        verify(dataSourceDao, never()).deleteById(42L);
        verify(metadataBindingCommandService, never()).markDeleted(42L);
    }

    @Test
    void offlineImportReferencePreventsImmediateDeletion() {
        when(dataSourceDao.queryByIdForUpdate(42L)).thenReturn(new DataSource());
        when(offlineImportTaskDao.existsByTargetDatasourceId(42L)).thenReturn(true);

        assertThrows(ServiceException.class, () -> service.delete(42L));

        verify(dataSourceDao, never()).deleteById(42L);
        verify(metadataBindingCommandService, never()).markDeleted(42L);
    }

    @Test
    void cloudEdgeReferencePreventsImmediateDeletion() {
        when(dataSourceDao.queryByIdForUpdate(42L)).thenReturn(new DataSource());
        when(cloudEdgeTasks.referencesSink(42L)).thenReturn(true);

        assertThrows(ServiceException.class, () -> service.delete(42L));

        verify(dataSourceDao, never()).deleteById(42L);
        verify(metadataBindingCommandService, never()).markDeleted(42L);
    }

    @Test
    void deletionIsBlockedWhileSourceIsBoundToAnActiveLakeDatabase() {
        DataSource source = new DataSource();
        source.setId(42L);
        source.setStatus(DataSourceLifecycleStatus.ENABLED);
        when(dataSourceDao.queryByIdForUpdate(42L)).thenReturn(source);
        when(jobDefinitionDao.selectReferencedDatasourceIds(List.of(42L))).thenReturn(List.of());
        when(streamingJobDefinitionDao.selectReferencedDatasourceIds(List.of(42L))).thenReturn(List.of());
        when(lakeOdsDatabaseBindingDao.existsActiveBySourceDataSourceId(42L)).thenReturn(true);

        LakeServiceException exception = assertThrows(LakeServiceException.class,
                () -> service.delete(42L));

        assertEquals(LakeErrorCode.LAKE_RESOURCE_CONFLICT, exception.getLakeErrorCode());
        verify(metadataBindingCommandService, never()).markDeleted(42L);
        verify(dataSourceDao, never()).updateById(any(DataSource.class));
    }

    @Test
    void ownershipBackfillDoesNotRejectAJobReferencedSource() {
        DataSource source = new DataSource();
        source.setId(42L);
        source.setStatus(DataSourceLifecycleStatus.ENABLED);
        source.setBusinessSystemId(null);

        BusinessSystem system = new BusinessSystem();
        system.setId(9L);
        system.setUnitId(7L);
        system.setStatus(1);

        DataSourceUnit unit = new DataSourceUnit();
        unit.setId(7L);
        unit.setStatus(1);

        when(dataSourceDao.queryByIdForUpdate(42L)).thenReturn(source);
        when(dataSourceDao.queryById(42L)).thenReturn(source);
        when(businessSystemDao.queryById(9L)).thenReturn(system);
        when(dataSourceUnitDao.queryById(7L)).thenReturn(unit);
        when(currentUserProvider.getCurrentUserId()).thenReturn(1);
        when(dataSourceDao.updateById(any(DataSource.class))).thenAnswer(invocation -> {
            DataSource update = invocation.getArgument(0);
            source.setBusinessSystemId(update.getBusinessSystemId());
            return true;
        });

        DataSource assigned = service.assignBusinessSystem(42L, 9L);

        assertEquals(9L, assigned.getBusinessSystemId());
        verify(dataSourceDao).updateById(any(DataSource.class));
        verify(metadataBindingCommandService).markConfigurationChanged(42L);
        verify(jobDefinitionDao, never()).existsByDatasourceId(42L);
        verify(streamingJobDefinitionDao, never()).existsByDatasourceId(42L);
    }
}
