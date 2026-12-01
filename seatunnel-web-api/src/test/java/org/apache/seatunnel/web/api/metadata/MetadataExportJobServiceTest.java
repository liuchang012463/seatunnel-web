package org.apache.seatunnel.web.api.metadata;

import org.apache.seatunnel.web.api.metadata.MetadataExportJobService.Format;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataClient;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataColumn;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataDatabase;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataDatabaseSchema;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataPage;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataTable;
import org.apache.seatunnel.web.spi.bean.dto.DataInventoryFilterDTO;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;
import java.util.zip.ZipInputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MetadataExportJobServiceTest {

    private static final String SERVICE = "st_ds_42";
    private static final String DATABASE = SERVICE + ".\"贸易.数据\"";
    private static final String FIRST = DATABASE + ".a";
    private static final String SECOND = DATABASE + ".z";
    private final DataExplorationService exploration = mock(DataExplorationService.class);
    private final OpenMetadataClient client = mock(OpenMetadataClient.class);
    private final DataExplorationExportService xlsx = mock(DataExplorationExportService.class);
    private final MetadataExportJobService service =
            new MetadataExportJobService(exploration, new MetadataMarkdownExporter(client), xlsx);

    @AfterEach
    void closeService() {
        service.close();
    }

    @Test
    void exportsOwnedPagesConcurrentlyAndPublishesProgressBeforeZipIsReady() throws Exception {
        when(exploration.exportServiceFqn(42L)).thenReturn(SERVICE);
        String emptyDb = SERVICE + ".empty";
        when(client.listDatabasesPage(SERVICE, 100, null)).thenReturn(new OpenMetadataPage<>(List.of(
                new OpenMetadataDatabase("1", DATABASE, SERVICE),
                new OpenMetadataDatabase("3", "other.foreign", "other")), 3, "next-db"));
        when(client.listDatabasesPage(SERVICE, 100, "next-db")).thenReturn(new OpenMetadataPage<>(
                List.of(new OpenMetadataDatabase("2", emptyDb, SERVICE)), 3, null));
        when(client.listSchemasPage(emptyDb, 100, null)).thenReturn(new OpenMetadataPage<>(List.of(), 0, null));
        when(client.listSchemasPage(DATABASE, 100, null)).thenReturn(new OpenMetadataPage<>(
                List.of(schema(SECOND)), 2, "next-schema"));
        when(client.listSchemasPage(DATABASE, 100, "next-schema")).thenReturn(new OpenMetadataPage<>(
                List.of(schema(FIRST)), 2, null));

        CountDownLatch secondEntered = new CountDownLatch(1);
        CountDownLatch releaseSecond = new CountDownLatch(1);
        when(client.listTablesPage(FIRST, true, 100, null)).thenAnswer(call -> {
            assertTrue(secondEntered.await(5, TimeUnit.SECONDS), "two schema requests must overlap");
            return new OpenMetadataPage<>(List.of(table(FIRST, "订单"), table("foreign.database.schema", "secret")),
                    3, "next-table");
        });
        when(client.listTablesPage(FIRST, true, 100, "next-table")).thenReturn(
                new OpenMetadataPage<>(List.of(table(FIRST, "第二页")), 3, null));
        when(client.listTablesPage(SECOND, true, 100, null)).thenAnswer(call -> {
            secondEntered.countDown();
            assertTrue(releaseSecond.await(5, TimeUnit.SECONDS), "test must release the second schema");
            return new OpenMetadataPage<>(List.of(table(SECOND, "末表")), 1, null);
        });

        var submitted = service.start(7, 42, Format.MARKDOWN);
        try {
            assertEquals(MetadataExportJobService.State.QUEUED, submitted.state());
            var progress = await(submitted, snapshot -> snapshot.completedSchemas() == 1);
            assertEquals(MetadataExportJobService.State.EXPORTING, progress.state());
            assertEquals(2, progress.totalSchemas());
            assertEquals(2, progress.exportedTables());
            assertEquals(submitted.jobId(), service.start(7, 42, Format.MARKDOWN).jobId());
            assertEquals(409, assertThrows(ResponseStatusException.class,
                    () -> service.download(7, submitted.jobId())).getStatusCode().value());
            assertEquals(404, assertThrows(ResponseStatusException.class,
                    () -> service.status(8, submitted.jobId())).getStatusCode().value());
            assertEquals(404, assertThrows(ResponseStatusException.class,
                    () -> service.download(8, submitted.jobId())).getStatusCode().value());
        } finally {
            releaseSecond.countDown();
        }

        var ready = await(submitted, snapshot -> snapshot.state().isFinished());
        assertEquals(MetadataExportJobService.State.SUCCEEDED, ready.state());
        assertEquals(3, ready.exportedTables());
        var download = service.download(7, submitted.jobId());
        assertEquals(SERVICE + ".zip", download.filename());
        assertTrue(download.size() > 0);
        try (var zip = new ZipInputStream(download.body().getInputStream())) {
            assertEquals(SERVICE + "/贸易.数据.md", zip.getNextEntry().getName());
            String markdown = new String(zip.readAllBytes(), StandardCharsets.UTF_8);
            assertTrue(markdown.contains("### 表：订单"));
            assertTrue(markdown.contains("### 表：第二页"));
            assertTrue(markdown.indexOf("## Schema：a") < markdown.indexOf("## Schema：z"));
            assertTrue(markdown.contains("| 字段\\|名 | VARCHAR\\(20\\) | 备注 下一行 |"));
            assertFalse(markdown.contains("secret"));
            assertEquals(SERVICE + "/empty.md", zip.getNextEntry().getName());
            assertNull(zip.getNextEntry());
        }
        verify(client, never()).getTableByName(anyString());
        verify(client, never()).getLatestTableProfile(anyString());
    }

    @Test
    void xlsxJobUsesOnlyItsSelectedSourceAndPublishesWorkbookProgress() throws Exception {
        when(exploration.exportServiceFqn(42L)).thenReturn(SERVICE);
        var hold = new CountDownLatch(1);
        doAnswer(call -> {
            DataInventoryFilterDTO filter = call.getArgument(0);
            assertEquals(42L, filter.getDataSourceId());
            assertNull(filter.getDatabaseFqn());
            assertNull(filter.getSchemaFqn());
            MetadataExportJobService.Progress progress = call.getArgument(2);
            progress.discovered(2);
            progress.tableWritten();
            progress.schemaWritten();
            assertTrue(hold.await(5, TimeUnit.SECONDS));
            progress.tableWritten();
            progress.schemaWritten();
            progress.packaging();
            call.getArgument(1, java.io.OutputStream.class).write(new byte[]{'P', 'K'});
            return null;
        }).when(xlsx).write(any(), any(), any());

        var job = service.start(7, 42, Format.XLSX);
        try {
            var progress = await(job, snapshot -> snapshot.completedSchemas() == 1);
            assertEquals(2, progress.totalSchemas());
            assertEquals(1, progress.exportedTables());
        } finally {
            hold.countDown();
        }
        assertEquals(MetadataExportJobService.State.SUCCEEDED, await(job, snapshot -> snapshot.state().isFinished()).state());
        var download = service.download(7, job.jobId());
        assertEquals(SERVICE + ".xlsx", download.filename());
        assertEquals(Format.XLSX, download.format());
        try (var body = download.body().getInputStream()) {
            assertEquals("PK", new String(body.readAllBytes(), StandardCharsets.UTF_8));
        }
        verify(client, never()).listDatabasesPage(anyString(), org.mockito.ArgumentMatchers.anyInt(), any());
    }

    @Test
    void doesNotPublishAPartialZipWhenOpenMetadataRepeatsItsCursor() throws Exception {
        when(exploration.exportServiceFqn(42L)).thenReturn(SERVICE);
        when(client.listDatabasesPage(SERVICE, 100, null)).thenReturn(new OpenMetadataPage<>(
                List.of(new OpenMetadataDatabase("1", DATABASE, SERVICE)), 1, null));
        when(client.listSchemasPage(DATABASE, 100, null)).thenReturn(new OpenMetadataPage<>(
                List.of(schema(FIRST)), 1, null));
        when(client.listTablesPage(FIRST, true, 100, null)).thenReturn(new OpenMetadataPage<>(
                List.of(table(FIRST, "已读取")), 2, "bad-cursor"));
        when(client.listTablesPage(FIRST, true, 100, "bad-cursor")).thenReturn(new OpenMetadataPage<>(
                List.of(), 2, "bad-cursor"));

        var queued = service.start(7, 42, Format.MARKDOWN);
        var failed = await(queued, snapshot -> snapshot.state().isFinished());
        assertEquals(MetadataExportJobService.State.FAILED, failed.state());
        assertEquals(1, failed.exportedTables());
        assertFalse(failed.error().contains("bad-cursor"));
        assertEquals(409, assertThrows(ResponseStatusException.class,
                () -> service.download(7, queued.jobId())).getStatusCode().value());
    }

    private MetadataExportJobService.Snapshot await(MetadataExportJobService.Snapshot start,
            Predicate<MetadataExportJobService.Snapshot> condition) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(6);
        do {
            var snapshot = service.status(7, start.jobId());
            if (condition.test(snapshot)) {
                return snapshot;
            }
            Thread.sleep(10);
        } while (System.nanoTime() < deadline);
        throw new AssertionError("Unexpected final status: " + service.status(7, start.jobId()));
    }

    private static OpenMetadataDatabaseSchema schema(String fqn) {
        var schema = new OpenMetadataDatabaseSchema();
        schema.setFullyQualifiedName(fqn);
        schema.setDatabaseFullyQualifiedName(DATABASE);
        return schema;
    }

    private static OpenMetadataTable table(String schema, String name) {
        var table = new OpenMetadataTable();
        table.setName(name);
        table.setFullyQualifiedName(schema + "." + name);
        var column = new OpenMetadataColumn();
        column.setName("字段|名");
        column.setDataTypeDisplay("VARCHAR(20)");
        column.setDescription("备注\n下一行");
        table.setColumns(List.of(column));
        return table;
    }
}
