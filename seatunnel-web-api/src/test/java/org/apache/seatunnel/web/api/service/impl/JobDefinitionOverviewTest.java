package org.apache.seatunnel.web.api.service.impl;

import org.apache.seatunnel.web.api.service.FileUploadService;
import org.apache.seatunnel.web.api.service.application.JobScheduleApplicationService;
import org.apache.seatunnel.web.common.enums.JobDefinitionMode;
import org.apache.seatunnel.web.common.enums.ReleaseState;
import org.apache.seatunnel.web.core.job.handler.JobDefinitionModeHandler;
import org.apache.seatunnel.web.core.job.registry.JobDefinitionModeHandlerRegistry;
import org.apache.seatunnel.web.dao.entity.JobDefinitionContentEntity;
import org.apache.seatunnel.web.dao.entity.JobDefinitionEntity;
import org.apache.seatunnel.web.dao.entity.StreamingJobDefinitionContentEntity;
import org.apache.seatunnel.web.dao.entity.StreamingJobDefinitionEntity;
import org.apache.seatunnel.web.dao.repository.JobDefinitionContentDao;
import org.apache.seatunnel.web.dao.repository.StreamingJobDefinitionContentDao;
import org.apache.seatunnel.web.spi.bean.dto.batch.BatchFileSyncJobSaveCommand;
import org.apache.seatunnel.web.spi.bean.dto.batch.BatchGuideMultiJobSaveCommand;
import org.apache.seatunnel.web.spi.bean.dto.batch.BatchScriptJobSaveCommand;
import org.apache.seatunnel.web.spi.bean.dto.config.BatchJobEnvConfig;
import org.apache.seatunnel.web.spi.bean.dto.config.DatapackMultiImportConfig;
import org.apache.seatunnel.web.spi.bean.dto.config.GuideMultiJobContent;
import org.apache.seatunnel.web.spi.bean.dto.config.JobBasicConfig;
import org.apache.seatunnel.web.spi.bean.dto.config.StreamingJobEnvConfig;
import org.apache.seatunnel.web.spi.bean.dto.streaming.StreamingScriptJobSaveCommand;
import org.apache.seatunnel.web.spi.bean.vo.JobDefinitionOverviewVO.TableMapping;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class JobDefinitionOverviewTest {
    private static final Long ID = 71L;

    @Test
    void showsSelectedSameNameTablesOrTheConfiguredTopic() {
        var command = new BatchGuideMultiJobSaveCommand();
        var content = new GuideMultiJobContent();
        command.setContent(content);
        var tables = new GuideMultiJobContent.TableMatchConfig();
        tables.setTables(List.of("sales.orders", "sales.customers"));
        content.setTableMatch(tables);
        assertEquals(List.of(new TableMapping("sales.orders", "sales.orders"),
                new TableMapping("sales.customers", "sales.customers")), JobDefinitionOverview.tables(command));
        var target = new GuideMultiJobContent.WorkflowTargetConfig();
        target.setTopic("events");
        content.setTarget(target);
        assertEquals("events", JobDefinitionOverview.tables(command).getFirst().target());
    }

    @Test
    void projectsNewAndLegacyDatapackMappingsWithoutReturningFileIdsOrCredentialFields() {
        var command = new BatchGuideMultiJobSaveCommand();
        var content = new GuideMultiJobContent();
        command.setContent(content);
        var datapack = new DatapackMultiImportConfig();
        content.setDatapack(datapack);
        var file = new DatapackMultiImportConfig.CsvFile();
        file.setFileName("orders.csv");
        file.setFileResourceId(997L);
        datapack.setFiles(List.of(file));
        assertEquals(List.of(new TableMapping("orders.csv", "orders")), JobDefinitionOverview.tables(command));
        var legacy = new DatapackMultiImportConfig.CsvMapping();
        legacy.setFileName("orders.csv");
        legacy.setTargetTable("history_orders");
        datapack.setFiles(null);
        datapack.setMappings(List.of(legacy));
        assertEquals(List.of(new TableMapping("orders.csv", "history_orders")), JobDefinitionOverview.tables(command));
    }

    @Test
    void mysqlCdcDynamicSelectionDoesNotPresentTheOldCatalogSnapshotAsAMapping() {
        var command = new BatchGuideMultiJobSaveCommand();
        var content = new GuideMultiJobContent();
        command.setContent(content);
        var source = new GuideMultiJobContent.WorkflowSourceConfig();
        source.setPluginName("MySQL-CDC");
        source.setDatabase("app");
        content.setSource(source);
        var match = new GuideMultiJobContent.TableMatchConfig();
        match.setTables(List.of("stale_table"));
        match.setKeyword("orders_.*");
        match.setMode("2");
        content.setTableMatch(match);
        var overview = JobDefinitionOverview.from(command, null);
        assertTrue(overview.tables().isEmpty());
        assertEquals("orders_.*", overview.selection().keyword());
        assertEquals("app", overview.selection().namespace());
        match.setMode("4");
        assertTrue(JobDefinitionOverview.from(command, null).tables().isEmpty());
        assertEquals("4", JobDefinitionOverview.from(command, null).selection().mode());
    }

    @Test
    void onlineBatchPreviewDoesNotNeedARunAndMasksScriptOnlyWhenAsked() {
        var service = new BatchJobDefinitionServiceImpl();
        var queries = mock(BatchJobDefinitionQueryService.class);
        var contents = mock(JobDefinitionContentDao.class);
        var registry = mock(JobDefinitionModeHandlerRegistry.class);
        var handler = mock(JobDefinitionModeHandler.class, CALLS_REAL_METHODS);
        ReflectionTestUtils.setField(service, "definitionQueryService", queries);
        ReflectionTestUtils.setField(service, "jobDefinitionContentDao", contents);
        ReflectionTestUtils.setField(service, "handlerRegistry", registry);
        ReflectionTestUtils.setField(service, "scheduleApplicationService", mock(JobScheduleApplicationService.class));
        var definition = new JobDefinitionEntity();
        definition.setId(ID);
        definition.setReleaseState(ReleaseState.ONLINE);
        var content = new JobDefinitionContentEntity();
        var command = new BatchScriptJobSaveCommand();
        command.setId(ID);
        command.setBasic(basic());
        command.setEnv(new BatchJobEnvConfig());
        when(queries.getDefinitionOrThrow(ID)).thenReturn(definition);
        when(contents.queryLatestByJobDefinitionId(ID)).thenReturn(content);
        when(queries.buildEditCommand(eq(definition), eq(content), any())).thenReturn(command);
        when(registry.getHandler(JobDefinitionMode.SCRIPT)).thenReturn(handler);
        when(handler.buildHoconConfig(command)).thenReturn("source { Jdbc { password = sample-private-value } }");
        assertNull(service.configurationOverview(ID, false).hocon());
        verifyNoInteractions(registry);
        assertMasked(service.configurationOverview(ID, true).hocon());
    }

    @Test
    void lookingAtALegacyUploadDoesNotMigrateItsObjectsOrSessions() {
        var service = new BatchJobDefinitionServiceImpl();
        var queries = mock(BatchJobDefinitionQueryService.class);
        var contents = mock(JobDefinitionContentDao.class);
        var registry = mock(JobDefinitionModeHandlerRegistry.class);
        var handler = mock(JobDefinitionModeHandler.class, CALLS_REAL_METHODS);
        var uploads = mock(FileUploadService.class);
        ReflectionTestUtils.setField(service, "definitionQueryService", queries);
        ReflectionTestUtils.setField(service, "jobDefinitionContentDao", contents);
        ReflectionTestUtils.setField(service, "handlerRegistry", registry);
        ReflectionTestUtils.setField(service, "fileUploadService", uploads);
        ReflectionTestUtils.setField(service, "scheduleApplicationService", mock(JobScheduleApplicationService.class));
        var definition = new JobDefinitionEntity();
        definition.setReleaseState(ReleaseState.ONLINE);
        var content = new JobDefinitionContentEntity();
        var command = new BatchFileSyncJobSaveCommand();
        command.setId(ID);
        command.setBasic(basic());
        command.setEnv(new BatchJobEnvConfig());
        command.setWorkflow(Map.of("nodes", List.of(Map.of("data", Map.of("sourceMode", "WEB_UPLOAD")))));
        when(queries.getDefinitionOrThrow(ID)).thenReturn(definition);
        when(contents.queryLatestByJobDefinitionId(ID)).thenReturn(content);
        when(queries.buildEditCommand(eq(definition), eq(content), any())).thenReturn(command);
        when(registry.getHandler(JobDefinitionMode.FILE_SYNC)).thenReturn(handler);
        when(handler.buildHoconConfig(command)).thenReturn("source { S3File { path = /legacy/input.csv } }");
        assertTrue(service.configurationOverview(ID, true).hocon().contains("/legacy/input.csv"));
        // The editing validator would migrate legacy object keys as part of validating a session.
        verifyNoInteractions(uploads);
    }

    @Test
    void onlineStreamingScriptUsesTheSameReadOnlyMask() {
        var service = new StreamingJobDefinitionServiceImpl();
        var queries = mock(StreamingJobDefinitionQueryService.class);
        var contents = mock(StreamingJobDefinitionContentDao.class);
        var registry = mock(JobDefinitionModeHandlerRegistry.class);
        var handler = mock(JobDefinitionModeHandler.class, CALLS_REAL_METHODS);
        ReflectionTestUtils.setField(service, "definitionQueryService", queries);
        ReflectionTestUtils.setField(service, "streamingJobDefinitionContentDao", contents);
        ReflectionTestUtils.setField(service, "handlerRegistry", registry);
        var definition = new StreamingJobDefinitionEntity();
        definition.setId(ID);
        definition.setReleaseState(ReleaseState.ONLINE);
        var content = new StreamingJobDefinitionContentEntity();
        var command = new StreamingScriptJobSaveCommand();
        command.setId(ID);
        command.setBasic(basic());
        command.setEnv(new StreamingJobEnvConfig());
        when(queries.getDefinitionOrThrow(ID)).thenReturn(definition);
        when(contents.queryLatestByJobDefinitionId(ID)).thenReturn(content);
        when(queries.buildEditCommand(definition, content)).thenReturn(command);
        when(registry.getHandler(JobDefinitionMode.SCRIPT)).thenReturn(handler);
        when(handler.buildHoconConfig(command)).thenReturn("source { Jdbc { password = sample-private-value } }");
        assertNull(service.configurationOverview(ID, false).hocon());
        verifyNoInteractions(registry);
        assertMasked(service.configurationOverview(ID, true).hocon());
    }

    private static JobBasicConfig basic() {
        var config = new JobBasicConfig();
        config.setJobName("online-task");
        return config;
    }

    private static void assertMasked(String script) {
        assertNotNull(script);
        assertTrue(script.contains("******"));
        assertFalse(script.contains("sample-private-value"));
    }
}
