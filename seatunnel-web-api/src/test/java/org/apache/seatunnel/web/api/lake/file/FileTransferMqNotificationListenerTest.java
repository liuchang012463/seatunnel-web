package org.apache.seatunnel.web.api.lake.file;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.seatunnel.plugin.datasource.s3.client.S3ObjectStorageClient;
import org.apache.seatunnel.plugin.datasource.s3.client.S3ObjectStorageClient.StoredObject;
import org.apache.seatunnel.plugin.messaging.api.MessageClient;
import org.apache.seatunnel.plugin.messaging.api.MessagePushCommand;
import org.apache.seatunnel.plugin.messaging.api.MessagePushResult;
import org.apache.seatunnel.web.api.alarm.event.JobStatusChangedEvent;
import org.apache.seatunnel.web.api.fileresource.FileMqProperties;
import org.apache.seatunnel.web.api.fileresource.FileResourceMqNotifier;
import org.apache.seatunnel.web.api.log.JobLogService;
import org.apache.seatunnel.web.api.message.MessageProperties;
import org.apache.seatunnel.web.api.message.plugin.MessagePluginManager;
import org.apache.seatunnel.web.api.metrics.JobExecutionLogger;
import org.apache.seatunnel.web.common.enums.JobDefinitionMode;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.common.enums.JobStatus;
import org.apache.seatunnel.web.dao.entity.FileLakeConfig;
import org.apache.seatunnel.web.dao.entity.JobDefinitionEntity;
import org.apache.seatunnel.web.dao.entity.JobInstance;
import org.apache.seatunnel.web.dao.mapper.FileLakeConfigMapper;
import org.apache.seatunnel.web.dao.repository.JobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.JobInstanceDao;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class FileTransferMqNotificationListenerTest {
    private static final Instant START = Instant.parse("2026-12-07T12:00:00Z");
    private final JobInstanceDao instances = mock(JobInstanceDao.class);
    private final JobDefinitionDao definitions = mock(JobDefinitionDao.class);
    private final FileLakeConfigMapper configs = mock(FileLakeConfigMapper.class);
    private final S3ObjectStorageClient storage = mock(S3ObjectStorageClient.class);
    private final MessageClient broker = mock(MessageClient.class);
    private final JobExecutionLogger executionLog = mock(JobExecutionLogger.class);
    private final FileMqProperties mq = new FileMqProperties();
    private final FileLakeConfig lake = new FileLakeConfig();
    private final JobDefinitionEntity definition = new JobDefinitionEntity();
    private final JobInstance run = run(1L);
    private final ObjectMapper mapper = new ObjectMapper();
    private FileTransferMqNotificationListener listener;

    @BeforeEach
    void setUp() {
        mq.setRoutingKey("order.sync");
        var properties = new MessageProperties();
        properties.getBroker().setHost("localhost");
        properties.getBroker().setUsername("fixture");
        properties.getBroker().setPassword("fixture");
        var plugins = mock(MessagePluginManager.class);
        when(plugins.getClient("RABBITMQ")).thenReturn(broker);
        var notifier = new FileResourceMqNotifier(mq, properties, plugins, mapper);
        var logs = mock(JobLogService.class);
        when(logs.createLogger(anyLong(), eq(JobMode.BATCH), isNull())).thenReturn(executionLog);
        listener = new FileTransferMqNotificationListener(instances, definitions, configs, mq, storage, notifier, logs);
        lake.setBasePath("/");
        lake.setBucket("external-lake");
        lake.setEndpoint("http://browser-store:9000");
        lake.setRuntimeEndpoint("http://engine-store:9000");
        lake.setMqNotifyEnabled(true);
        definition.setId(10L);
        definition.setCreateUserId(7);
        definition.setMode(JobDefinitionMode.FILE_SYNC);
        lake.setSystemDataSourceId(9L);
        when(configs.querySingleton()).thenReturn(lake);
        when(instances.queryById(1L)).thenReturn(run);
        when(definitions.queryById(10L)).thenReturn(definition);
        when(broker.push(any(), any())).thenReturn(MessagePushResult.success("", "order.sync", 10));
    }

    @Test
    void notifiesOnlyWrittenFilesAndRenotifiesOnRerunWithNewInstanceId() {
        var first = object("raw/new.pdf", START.minusSeconds(5));
        when(storage.listObjectsRecursively(any(), eq("/raw"))).thenAnswer(call -> {
            assertEquals("http://browser-store:9000",
                    call.<org.apache.seatunnel.plugin.datasource.s3.param.S3ConnectionParam>getArgument(0).getEndpoint());
            return List.of(first, object("raw/history.pdf", START.minusSeconds(6)),
                    object("raw/staging/temp.pdf", START), object("raw/folder/", START));
        }).thenReturn(List.of(object("raw/new.pdf", START.plusSeconds(61)), first));
        listener.onStatusChanged(event(1L, JobStatus.FINISHED));
        listener.onStatusChanged(event(1L, JobStatus.FINISHED));

        JobInstance rerun = run(2L);
        rerun.setStartTime(null);
        rerun.setSubmitTime(Date.from(START.plusSeconds(60)));
        when(instances.queryById(2L)).thenReturn(rerun);
        listener.onStatusChanged(event(2L, JobStatus.FINISHED));

        var messages = ArgumentCaptor.forClass(MessagePushCommand.class);
        verify(broker, times(2)).push(any(), messages.capture());
        verify(executionLog, times(2)).info(contains("成功 1，失败 0"));
        var one = messages.getAllValues().getFirst();
        assertEquals("order.sync", one.getQueue());
        assertEquals("order.sync", one.getRoutingKey());
        assertTrue(one.isPersistent());
        var payload = mapper.valueToTree(one.getPayload());
        var fields = new java.util.HashSet<String>();
        payload.fieldNames().forEachRemaining(fields::add);
        assertEquals(Set.of("eventType", "source", "eventId", "bucket", "objectKey", "logicalPath",
                "name", "size", "uploadedAt", "contentType", "etag", "ownerId", "resourceId",
                "providerType", "uploadRecordId", "jobDefinitionId", "jobInstanceId"), fields);
        assertEquals("FILE_UPLOADED", payload.path("eventType").asText());
        assertEquals("FILE_SYNC", payload.path("source").asText());
        assertNotNull(UUID.fromString(payload.path("eventId").asText()));
        assertEquals("external-lake", payload.path("bucket").asText());
        assertEquals("raw/new.pdf", payload.path("objectKey").asText());
        assertEquals("/raw/new.pdf", payload.path("logicalPath").asText());
        assertEquals("new.pdf", payload.path("name").asText());
        assertEquals(64L, payload.path("size").asLong());
        assertEquals(START.minusSeconds(5).toString(), payload.path("uploadedAt").asText());
        assertEquals("application/pdf", payload.path("contentType").asText());
        assertEquals("etag", payload.path("etag").asText());
        assertEquals(7, payload.path("ownerId").asInt());
        assertTrue(payload.path("resourceId").isNull());
        assertTrue(payload.path("uploadRecordId").isNull());
        assertEquals("S3_COMPATIBLE", payload.path("providerType").asText());
        assertEquals(10L, payload.path("jobDefinitionId").asLong());
        assertEquals(1L, payload.path("jobInstanceId").asLong());
        var second = mapper.valueToTree(messages.getAllValues().getLast().getPayload());
        assertEquals(2L, second.path("jobInstanceId").asLong());
        assertNotEquals(payload.path("eventId"), second.path("eventId"));
    }

    @Test
    void retriesTwiceWithIdenticalEventIdWhenBrokerRejectsTheSend() {
        when(storage.listObjectsRecursively(any(), eq("/raw")))
                .thenReturn(List.of(object("raw/a.unknown-extension-123", START)));
        when(broker.push(any(), any())).thenThrow(new IllegalStateException("temporary"))
                .thenReturn(MessagePushResult.fail("fixture failure"), MessagePushResult.fail("fixture failure"));
        listener.onStatusChanged(event(1L, JobStatus.FINISHED));
        var messages = ArgumentCaptor.forClass(MessagePushCommand.class);
        verify(broker, times(3)).push(any(), messages.capture());
        var payload = mapper.valueToTree(messages.getValue().getPayload());
        assertEquals("application/octet-stream", payload.path("contentType").asText());
        for (var attempt : messages.getAllValues()) {
            assertEquals(payload, mapper.valueToTree(attempt.getPayload()));
        }
        verify(executionLog).warn(contains("成功 0，失败 1"));
    }

    @Test
    void ignoresOtherStatusesDefinitionsDestinationsAndNotificationSwitches() {
        listener.onStatusChanged(event(1L, JobStatus.FAILED));
        listener.onStatusChanged(event(1L, JobStatus.CANCELED));
        mq.setEnabled(false);
        listener.onStatusChanged(event(1L, JobStatus.FINISHED));
        mq.setEnabled(true);
        lake.setMqNotifyEnabled(false);
        listener.onStatusChanged(event(1L, JobStatus.FINISHED));
        lake.setMqNotifyEnabled(true);
        run.setSinkDatasourceId(8L);
        listener.onStatusChanged(event(1L, JobStatus.FINISHED));
        run.setSinkDatasourceId(9L);
        definition.setMode(JobDefinitionMode.SCRIPT);
        listener.onStatusChanged(event(1L, JobStatus.FINISHED));
        verifyNoInteractions(storage, broker, executionLog);
    }

    private JobStatusChangedEvent event(long id, JobStatus status) {
        return new JobStatusChangedEvent(this, id, null, status, JobStatus.RUNNING, null, null);
    }

    private static StoredObject object(String key, Instant modified) {
        return new StoredObject(key, 64, "\"etag\"", modified);
    }

    private static JobInstance run(long id) {
        return JobInstance.builder().id(id).jobDefinitionId(10L).jobStatus(JobStatus.FINISHED)
                .jobMode(JobMode.BATCH).sinkDatasourceId(9L).startTime(Date.from(START)).runtimeConfig("""
                        sink {
                          S3File {
                            path = "/raw"
                            tmp_path = "/raw/staging"
                            bucket = "s3a://external-lake"
                            "fs.s3a.endpoint" = "http://engine-store:9000"
                          }
                        }
                        """).build();
    }
}
