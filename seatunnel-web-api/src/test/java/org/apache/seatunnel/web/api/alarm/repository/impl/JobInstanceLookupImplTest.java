package org.apache.seatunnel.web.api.alarm.repository.impl;

import org.apache.seatunnel.web.api.alarm.event.JobStatusChangedEvent;
import org.apache.seatunnel.web.api.alarm.repository.JobInstanceBasic;
import org.apache.seatunnel.web.common.enums.JobDefinitionMode;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.common.enums.JobStatus;
import org.apache.seatunnel.web.common.enums.ReleaseState;
import org.apache.seatunnel.web.common.enums.TaskType;
import org.apache.seatunnel.web.dao.entity.JobDefinitionEntity;
import org.apache.seatunnel.web.dao.entity.JobInstance;
import org.apache.seatunnel.web.dao.entity.OfflineImportTask;
import org.apache.seatunnel.web.dao.entity.OfflineImportTaskRun;
import org.apache.seatunnel.web.dao.entity.StreamingJobDefinitionEntity;
import org.apache.seatunnel.web.dao.entity.StreamingJobInstance;
import org.apache.seatunnel.web.dao.repository.JobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.JobInstanceDao;
import org.apache.seatunnel.web.dao.repository.OfflineImportTaskDao;
import org.apache.seatunnel.web.dao.repository.OfflineImportTaskRunDao;
import org.apache.seatunnel.web.dao.repository.StreamingJobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.StreamingJobInstanceDao;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Date;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class JobInstanceLookupImplTest {

    private JobInstanceDao jobInstanceDao;
    private JobDefinitionDao jobDefinitionDao;
    private StreamingJobInstanceDao streamingJobInstanceDao;
    private StreamingJobDefinitionDao streamingJobDefinitionDao;
    private OfflineImportTaskRunDao offlineImportTaskRunDao;
    private OfflineImportTaskDao offlineImportTaskDao;
    private JobInstanceLookupImpl lookup;

    @BeforeEach
    void setUp() {
        jobInstanceDao = mock(JobInstanceDao.class);
        jobDefinitionDao = mock(JobDefinitionDao.class);
        streamingJobInstanceDao = mock(StreamingJobInstanceDao.class);
        streamingJobDefinitionDao = mock(StreamingJobDefinitionDao.class);
        offlineImportTaskRunDao = mock(OfflineImportTaskRunDao.class);
        offlineImportTaskDao = mock(OfflineImportTaskDao.class);

        lookup = new JobInstanceLookupImpl();
        ReflectionTestUtils.setField(lookup, "jobInstanceDao", jobInstanceDao);
        ReflectionTestUtils.setField(lookup, "jobDefinitionDao", jobDefinitionDao);
        ReflectionTestUtils.setField(lookup, "streamingJobInstanceDao", streamingJobInstanceDao);
        ReflectionTestUtils.setField(lookup, "streamingJobDefinitionDao", streamingJobDefinitionDao);
        ReflectionTestUtils.setField(lookup, "offlineImportTaskRunDao", offlineImportTaskRunDao);
        ReflectionTestUtils.setField(lookup, "offlineImportTaskDao", offlineImportTaskDao);
    }

    @Test
    void resolvesBatchFileTransferStreamingAndOfflineImportTasks() {
        Date occurred = new Date(1_760_000_000_000L);

        JobInstance fileInstance = new JobInstance();
        fileInstance.setId(101L);
        fileInstance.setJobDefinitionId(11L);
        fileInstance.setJobMode(JobMode.BATCH);
        fileInstance.setEndTime(occurred);
        JobDefinitionEntity fileDef = new JobDefinitionEntity();
        fileDef.setId(11L);
        fileDef.setJobName("file-sync-task");
        fileDef.setMode(JobDefinitionMode.FILE_SYNC);
        fileDef.setTaskType(TaskType.FILE_TRANSFER);
        fileDef.setReleaseState(ReleaseState.ONLINE);
        when(jobInstanceDao.queryById(101L)).thenReturn(fileInstance);
        when(jobDefinitionDao.queryById(11L)).thenReturn(fileDef);

        JobInstanceBasic fileBasic = lookup.lookup(101L);
        assertEquals("FILE_TRANSFER", fileBasic.getJobMode());
        assertEquals(ReleaseState.ONLINE, fileBasic.getReleaseState());
        assertEquals(occurred, fileBasic.getOccurredTime());

        StreamingJobInstance streamingInstance = new StreamingJobInstance();
        streamingInstance.setId(201L);
        streamingInstance.setJobDefinitionId(21L);
        streamingInstance.setEndTime(occurred);
        StreamingJobDefinitionEntity streamDef = new StreamingJobDefinitionEntity();
        streamDef.setId(21L);
        streamDef.setJobName("stream-task");
        streamDef.setReleaseState(ReleaseState.ONLINE);
        when(streamingJobInstanceDao.queryById(201L)).thenReturn(streamingInstance);
        when(streamingJobDefinitionDao.queryById(21L)).thenReturn(streamDef);

        JobInstanceBasic streamBasic = lookup.lookup(201L);
        assertEquals("STREAMING", streamBasic.getJobMode());
        assertEquals("stream-task", streamBasic.getJobName());

        OfflineImportTask offlineTask = new OfflineImportTask();
        offlineTask.setId(31L);
        offlineTask.setName("offline-dmp-task");
        offlineTask.setReleaseState("ONLINE");
        offlineTask.setEndTime(occurred);
        OfflineImportTaskRun offlineRun = new OfflineImportTaskRun();
        offlineRun.setId(301L);
        offlineRun.setTaskId(31L);
        offlineRun.setTaskName("offline-dmp-task");
        offlineRun.setEndTime(occurred);
        when(offlineImportTaskRunDao.queryById(301L)).thenReturn(offlineRun);
        when(offlineImportTaskDao.queryById(31L)).thenReturn(offlineTask);

        JobStatusChangedEvent offlineEvent = new JobStatusChangedEvent(
                this, 301L, 31L, JobStatus.FAILED, JobStatus.RUNNING,
                "failed", null, occurred, "OFFLINE_IMPORT");
        JobInstanceBasic offlineBasic = lookup.lookup(offlineEvent);
        assertNotNull(offlineBasic);
        assertEquals(301L, offlineBasic.getJobInstanceId());
        assertEquals(31L, offlineBasic.getJobDefinitionId());
        assertEquals("OFFLINE_IMPORT", offlineBasic.getJobMode());
        assertEquals(ReleaseState.ONLINE, offlineBasic.getReleaseState());
        assertEquals(occurred, offlineBasic.getOccurredTime());
    }
}
