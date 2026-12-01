package org.apache.seatunnel.web.api.metadata;

import org.apache.seatunnel.web.api.metadata.client.OpenMetadataClient;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataColumn;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataDatabase;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataDatabaseSchema;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataPage;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataTable;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataTableProfile;
import org.apache.seatunnel.web.common.enums.DataSourceLifecycleStatus;
import org.apache.seatunnel.web.common.enums.MetadataDesiredState;
import org.apache.seatunnel.web.common.enums.MetadataRunStatus;
import org.apache.seatunnel.web.common.enums.MetadataSyncStatus;
import org.apache.seatunnel.web.dao.entity.BusinessSystem;
import org.apache.seatunnel.web.dao.entity.DataSource;
import org.apache.seatunnel.web.dao.entity.DataSourceUnit;
import org.apache.seatunnel.web.dao.entity.MetadataSourceBinding;
import org.apache.seatunnel.web.dao.repository.BusinessSystemDao;
import org.apache.seatunnel.web.dao.repository.DataSourceDao;
import org.apache.seatunnel.web.dao.repository.DataSourceUnitDao;
import org.apache.seatunnel.web.dao.repository.MetadataBindingDao;
import org.apache.seatunnel.web.spi.bean.vo.DataInventorySummaryVO;
import org.apache.seatunnel.web.spi.bean.vo.DataInventoryOverviewVO;
import org.apache.seatunnel.web.spi.bean.dto.DataInventoryFilterDTO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DataInventoryServiceTest {

    @Mock private DataSourceDao dataSourceDao;
    @Mock private DataSourceUnitDao dataSourceUnitDao;
    @Mock private BusinessSystemDao businessSystemDao;
    @Mock private MetadataBindingDao metadataBindingDao;
    @Mock private OpenMetadataClient openMetadataClient;

    @Test
    void xlsxRowsKeepTheirOrderWhileEightProfileRequestsOverlap() {
        var owner = source(42L, org.apache.seatunnel.web.spi.enums.DbType.MYSQL);
        var other = source(43L, org.apache.seatunnel.web.spi.enums.DbType.MYSQL);
        String db = "st_ds_42.orders";
        String schemaFqn = db + ".public";
        var tables = IntStream.range(0, 8).mapToObj(index -> {
            var table = table();
            table.setName("table" + index);
            table.setFullyQualifiedName(schemaFqn + "." + index);
            return table;
        }).toList();
        when(dataSourceDao.queryAll()).thenReturn(List.of(owner, other));
        when(metadataBindingDao.queryAll()).thenReturn(List.of(binding(42L), binding(43L)));
        when(openMetadataClient.listDatabasesPage("st_ds_42", 1000, null))
                .thenReturn(new OpenMetadataPage<>(List.of(new OpenMetadataDatabase("db", db, "st_ds_42")), 1, null));
        when(openMetadataClient.listSchemasPage(db, 1000, null))
                .thenReturn(new OpenMetadataPage<>(List.of(schema(schemaFqn)), 1, null));
        when(openMetadataClient.listTablesPage(schemaFqn, true, 1000, null))
                .thenReturn(new OpenMetadataPage<>(tables, tables.size(), null));
        var arrived = new CountDownLatch(tables.size());
        when(openMetadataClient.getLatestTableProfile(anyString())).thenAnswer(call -> {
            arrived.countDown();
            assertTrue(arrived.await(5, TimeUnit.SECONDS), "the eight profile lookups must overlap");
            String fqn = call.getArgument(0);
            var profile = new OpenMetadataTableProfile();
            profile.setRowCount(Long.parseLong(fqn.substring(fqn.lastIndexOf('.') + 1)));
            return profile;
        });
        var filter = new DataInventoryFilterDTO();
        filter.setDataSourceId(42L);
        var rows = service().collectForExport(filter);
        assertEquals(1, rows.sources().size());
        assertEquals(tables.stream().map(OpenMetadataTable::getName).toList(),
                rows.tables().stream().map(DataInventoryService.InventoryExportTableRow::table).toList());
        assertEquals(List.of(0L, 1L, 2L, 3L, 4L, 5L, 6L, 7L),
                rows.tables().stream().map(DataInventoryService.InventoryExportTableRow::rowCount).toList());
    }

    @Test
    void aggregatesMasterDataAndOpenMetadataPagingProfileMetrics() {
        DataSource source = source(42L, org.apache.seatunnel.web.spi.enums.DbType.MYSQL);
        DataSourceUnit unit = new DataSourceUnit();
        unit.setId(7L);
        unit.setUnitName("市局");
        unit.setStatus(1);
        BusinessSystem system = new BusinessSystem();
        system.setId(9L);
        system.setUnitId(7L);
        system.setSystemName("订单系统");
        system.setStatus(1);
        MetadataSourceBinding binding = binding(42L);
        OpenMetadataDatabase database = new OpenMetadataDatabase("db", "st_ds_42.orders", "st_ds_42");
        OpenMetadataDatabaseSchema schema = schema("st_ds_42.orders.public");
        OpenMetadataTable table = table();
        OpenMetadataTableProfile profile = new OpenMetadataTableProfile();
        profile.setTimestamp(1700000000000L);
        profile.setRowCount(100L);
        profile.setSizeInByte(2048L);
        table.setProfile(profile);

        when(dataSourceDao.queryAll()).thenReturn(List.of(source));
        when(dataSourceUnitDao.queryAll()).thenReturn(List.of(unit));
        when(businessSystemDao.queryAll()).thenReturn(List.of(system));
        when(metadataBindingDao.queryAll()).thenReturn(List.of(binding));
        when(openMetadataClient.listDatabasesPage(eq("st_ds_42"), any(Integer.class), eq(null)))
                .thenReturn(new OpenMetadataPage<>(List.of(database), 2L, null));
        when(openMetadataClient.listSchemasPage(eq("st_ds_42.orders"), any(Integer.class), eq(null)))
                .thenReturn(new OpenMetadataPage<>(List.of(schema), 1L, null));
        when(openMetadataClient.listTablesPage(eq("st_ds_42.orders.public"), eq(true), any(Integer.class), eq(null)))
                .thenReturn(new OpenMetadataPage<>(List.of(table), 3L, null));

        DataInventorySummaryVO result = service().summary(new DataInventoryFilterDTO());

        assertEquals(1L, result.getUnitCount());
        assertEquals(1L, result.getBusinessSystemCount());
        assertEquals(1L, result.getDataSourceCount());
        assertEquals(2L, result.getDatabaseCount());
        assertEquals(1L, result.getSchemaCount());
        assertEquals(3L, result.getTableCount());
        assertEquals(1L, result.getColumnCount());
        assertEquals(1L, result.getProfiledDatabaseCount());
        assertEquals(1L, result.getProfiledTableCount());
        assertEquals(100L, result.getKnownRowCount());
        assertEquals(2048L, result.getKnownSizeInByte());
    }

    @Test
    void filtersBySchemaFqnAndSumsKnownSizeAcrossMatchedTables() {
        DataSource source = source(42L, org.apache.seatunnel.web.spi.enums.DbType.MYSQL);
        MetadataSourceBinding binding = binding(42L);
        OpenMetadataDatabase database = new OpenMetadataDatabase("db", "st_ds_42.orders", "st_ds_42");
        OpenMetadataDatabaseSchema publicSchema = schema("st_ds_42.orders.public");
        OpenMetadataDatabaseSchema otherSchema = schema("st_ds_42.orders.other");
        otherSchema.setName("other");
        otherSchema.setId("schema-other");

        OpenMetadataTable publicTable = table();
        OpenMetadataTableProfile publicProfile = new OpenMetadataTableProfile();
        publicProfile.setTimestamp(1700000000000L);
        publicProfile.setRowCount(10L);
        publicProfile.setSizeInByte(1024L);
        publicTable.setProfile(publicProfile);

        OpenMetadataTable otherTable = table();
        otherTable.setId("table-other");
        otherTable.setName("other_orders");
        otherTable.setFullyQualifiedName("st_ds_42.orders.other.other_orders");
        otherTable.setSchemaFullyQualifiedName("st_ds_42.orders.other");
        OpenMetadataTableProfile otherProfile = new OpenMetadataTableProfile();
        otherProfile.setTimestamp(1700000000000L);
        otherProfile.setRowCount(90L);
        otherProfile.setSizeInByte(4096L);
        otherTable.setProfile(otherProfile);

        when(dataSourceDao.queryAll()).thenReturn(List.of(source));
        when(dataSourceUnitDao.queryAll()).thenReturn(List.of());
        when(businessSystemDao.queryAll()).thenReturn(List.of());
        when(metadataBindingDao.queryAll()).thenReturn(List.of(binding));
        when(openMetadataClient.listDatabasesPage(eq("st_ds_42"), any(Integer.class), eq(null)))
                .thenReturn(new OpenMetadataPage<>(List.of(database), 1L, null));
        when(openMetadataClient.listSchemasPage(eq("st_ds_42.orders"), any(Integer.class), eq(null)))
                .thenReturn(new OpenMetadataPage<>(List.of(publicSchema, otherSchema), 2L, null));
        when(openMetadataClient.listTablesPage(eq("st_ds_42.orders.public"), eq(true), any(Integer.class), eq(null)))
                .thenReturn(new OpenMetadataPage<>(List.of(publicTable), 1L, null));

        DataInventoryFilterDTO filter = new DataInventoryFilterDTO();
        filter.setDataSourceId(42L);
        filter.setDatabaseFqn("st_ds_42.orders");
        filter.setSchemaFqn("st_ds_42.orders.public");

        DataInventorySummaryVO result = service().summary(filter);

        assertEquals(1L, result.getDatabaseCount());
        assertEquals(1L, result.getSchemaCount());
        assertEquals(1L, result.getTableCount());
        assertEquals(1L, result.getProfiledTableCount());
        assertEquals(10L, result.getKnownRowCount());
        assertEquals(1024L, result.getKnownSizeInByte());
    }

    @Test
    void includesOracleSourceAndUsesOpenMetadataWhenBindingIsReady() {
        when(dataSourceDao.queryAll()).thenReturn(List.of(source(42L, org.apache.seatunnel.web.spi.enums.DbType.ORACLE)));
        when(dataSourceUnitDao.queryAll()).thenReturn(List.of());
        when(businessSystemDao.queryAll()).thenReturn(List.of());
        when(metadataBindingDao.queryAll()).thenReturn(List.of(binding(42L)));
        when(openMetadataClient.listDatabasesPage(eq("st_ds_42"), any(Integer.class), eq(null)))
                .thenReturn(new OpenMetadataPage<>(List.of(), 0L, null));

        assertEquals(1L, service().summary(new DataInventoryFilterDTO()).getDataSourceCount());
        verify(openMetadataClient).listDatabasesPage(eq("st_ds_42"), any(Integer.class), eq(null));
    }

    @Test
    void overviewReturnsAllAggregateDimensionsAndSharesTheCachedSnapshot() {
        DataSource source = source(42L, org.apache.seatunnel.web.spi.enums.DbType.MYSQL);
        DataSourceUnit unit = new DataSourceUnit();
        unit.setId(7L);
        unit.setUnitName("市局");
        unit.setStatus(1);
        BusinessSystem system = new BusinessSystem();
        system.setId(9L);
        system.setUnitId(7L);
        system.setSystemName("订单系统");
        system.setStatus(1);

        when(dataSourceDao.queryAll()).thenReturn(List.of(source));
        when(dataSourceUnitDao.queryAll()).thenReturn(List.of(unit));
        when(businessSystemDao.queryAll()).thenReturn(List.of(system));
        when(metadataBindingDao.queryAll()).thenReturn(List.of());

        DataInventoryService service = service();
        DataInventoryOverviewVO result = service.overview(new DataInventoryFilterDTO());

        assertEquals(1L, result.getSummary().getDataSourceCount());
        assertEquals("MYSQL", result.getSourceTypes().get(0).getKey());
        assertEquals(1L, result.getSourceTypes().get(0).getCount());
        assertEquals("市局", result.getUnits().get(0).getName());
        assertEquals("订单系统", result.getBusinessSystems().get(0).getName());
        assertTrue(result.getCoverage() != null);
        assertTrue(result.getGeneratedAt() > 0L);

        // The exploration summary and dimensions must all come from the same
        // cached inventory build instead of triggering another OpenMetadata walk.
        service.summary(new DataInventoryFilterDTO());
        service.sourceTypeDistribution(new DataInventoryFilterDTO());
        service.unitDistribution(new DataInventoryFilterDTO());
        service.businessSystemDistribution(new DataInventoryFilterDTO());
        service.profileCoverage(new DataInventoryFilterDTO());
        verify(dataSourceDao, times(1)).queryAll();
    }

    @Test
    void inventoryAggregateCacheIsPartitionedByOpenMetadataDomainScope() {
        when(dataSourceDao.queryAll()).thenReturn(List.of());
        when(dataSourceUnitDao.queryAll()).thenReturn(List.of());
        when(businessSystemDao.queryAll()).thenReturn(List.of());
        when(metadataBindingDao.queryAll()).thenReturn(List.of());
        when(openMetadataClient.cacheScopeKey()).thenReturn("domain-a", "domain-b");
        DataInventoryService service = new DataInventoryService(
                dataSourceDao,
                dataSourceUnitDao,
                businessSystemDao,
                metadataBindingDao,
                openMetadataClient,
                new LocalMetadataInventoryCache(),
                OmReadCache.disabled());

        service.summary(new DataInventoryFilterDTO());
        service.summary(new DataInventoryFilterDTO());

        verify(dataSourceDao, times(2)).queryAll();
    }

    private DataInventoryService service() {
        return new DataInventoryService(dataSourceDao, dataSourceUnitDao, businessSystemDao,
                metadataBindingDao, openMetadataClient);
    }

    private static DataSource source(Long id, org.apache.seatunnel.web.spi.enums.DbType type) {
        DataSource source = new DataSource();
        source.setId(id);
        source.setName("Orders");
        source.setDbType(type);
        source.setBusinessSystemId(9L);
        source.setStatus(DataSourceLifecycleStatus.ENABLED);
        return source;
    }

    private static MetadataSourceBinding binding(Long dataSourceId) {
        MetadataSourceBinding binding = new MetadataSourceBinding();
        binding.setDataSourceId(dataSourceId);
        binding.setDesiredState(MetadataDesiredState.ACTIVE);
        binding.setSyncStatus(MetadataSyncStatus.READY);
        binding.setOmServiceFqn("st_ds_" + dataSourceId);
        binding.setProfileStatus(MetadataRunStatus.SUCCESS);
        return binding;
    }

    private static OpenMetadataDatabaseSchema schema(String fqn) {
        OpenMetadataDatabaseSchema schema = new OpenMetadataDatabaseSchema();
        schema.setId("schema");
        schema.setName("public");
        schema.setFullyQualifiedName(fqn);
        schema.setDatabaseFullyQualifiedName("st_ds_42.orders");
        schema.setServiceFullyQualifiedName("st_ds_42");
        return schema;
    }

    private static OpenMetadataTable table() {
        OpenMetadataTable table = new OpenMetadataTable();
        table.setId("table");
        table.setName("orders");
        table.setFullyQualifiedName("st_ds_42.orders.public.orders");
        table.setDatabaseFullyQualifiedName("st_ds_42.orders");
        table.setSchemaFullyQualifiedName("st_ds_42.orders.public");
        table.setServiceFullyQualifiedName("st_ds_42");
        OpenMetadataColumn column = new OpenMetadataColumn();
        column.setName("id");
        column.setDataType("BIGINT");
        table.setColumns(List.of(column));
        return table;
    }
}
