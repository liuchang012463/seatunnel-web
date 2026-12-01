package org.apache.seatunnel.web.api.alarm.repository.impl;

import jakarta.annotation.Resource;
import org.apache.seatunnel.web.api.alarm.event.JobStatusChangedEvent;
import org.apache.seatunnel.web.api.alarm.repository.JobInstanceBasic;
import org.apache.seatunnel.web.api.alarm.repository.JobInstanceLookup;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.common.enums.ReleaseState;
import org.apache.seatunnel.web.common.enums.TaskType;
import org.apache.seatunnel.web.core.job.TaskTypeResolver;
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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Looks up basic job instance info across batch/file {@link JobInstance},
 * {@link StreamingJobInstance} and offline import {@link OfflineImportTaskRun} /
 * {@link OfflineImportTask} tables to enrich alarm messages and enforce
 * "alarms only for online tasks".
 */
@Component
public class JobInstanceLookupImpl implements JobInstanceLookup {

    private static final String OFFLINE_IMPORT_MODE = "OFFLINE_IMPORT";

    @Resource
    private JobInstanceDao jobInstanceDao;

    @Resource
    private JobDefinitionDao jobDefinitionDao;

    @Autowired(required = false)
    private StreamingJobInstanceDao streamingJobInstanceDao;

    @Autowired(required = false)
    private StreamingJobDefinitionDao streamingJobDefinitionDao;

    @Autowired(required = false)
    private OfflineImportTaskRunDao offlineImportTaskRunDao;

    @Autowired(required = false)
    private OfflineImportTaskDao offlineImportTaskDao;

    @Override
    public JobInstanceBasic lookup(JobStatusChangedEvent event) {
        if (event == null) {
            return null;
        }
        if (OFFLINE_IMPORT_MODE.equalsIgnoreCase(event.getJobModeHint())) {
            JobInstanceBasic offlineBasic = lookupOfflineImport(event.getJobInstanceId(), event.getJobDefinitionId());
            if (offlineBasic != null) {
                return offlineBasic;
            }
        }
        return lookup(event.getJobInstanceId());
    }

    @Override
    public JobInstanceBasic lookup(Long jobInstanceId) {
        if (jobInstanceId == null || jobInstanceId <= 0) {
            return null;
        }
        JobInstance instance = jobInstanceDao.queryById(jobInstanceId);
        if (instance != null) {
            ReleaseState releaseState = null;
            String jobName = instance.getJobName();
            String jobMode = instance.getJobMode() == null ? null : instance.getJobMode().name();
            if (instance.getJobDefinitionId() != null) {
                JobDefinitionEntity definition = jobDefinitionDao.queryById(instance.getJobDefinitionId());
                if (definition != null) {
                    releaseState = definition.getReleaseState();
                    jobName = definition.getJobName();
                    TaskType resolvedTaskType = TaskTypeResolver.resolve(
                            definition.getTaskType(),
                            definition.getMode(),
                            definition.getJobType(),
                            definition.getSourceType());
                    if (resolvedTaskType == TaskType.FILE_TRANSFER || resolvedTaskType == TaskType.FILE_INGEST) {
                        jobMode = resolvedTaskType.name();
                    }
                }
            }

            return JobInstanceBasic.builder()
                    .jobInstanceId(instance.getId())
                    .jobDefinitionId(instance.getJobDefinitionId())
                    .jobName(jobName)
                    .jobMode(jobMode)
                    .engineJobId(instance.getEngineJobId())
                    .releaseState(releaseState)
                    .occurredTime(instance.getEndTime())
                    .build();
        }

        if (streamingJobInstanceDao != null) {
            StreamingJobInstance streamingInstance = streamingJobInstanceDao.queryById(jobInstanceId);
            if (streamingInstance != null) {
                ReleaseState releaseState = null;
                String jobName = streamingInstance.getJobName();
                if (streamingJobDefinitionDao != null && streamingInstance.getJobDefinitionId() != null) {
                    StreamingJobDefinitionEntity definition =
                            streamingJobDefinitionDao.queryById(streamingInstance.getJobDefinitionId());
                    if (definition != null) {
                        releaseState = definition.getReleaseState();
                        jobName = definition.getJobName();
                    }
                }
                return JobInstanceBasic.builder()
                        .jobInstanceId(streamingInstance.getId())
                        .jobDefinitionId(streamingInstance.getJobDefinitionId())
                        .jobName(jobName)
                        .jobMode(JobMode.STREAMING.name())
                        .engineJobId(streamingInstance.getEngineJobId())
                        .releaseState(releaseState)
                        .occurredTime(streamingInstance.getEndTime())
                        .build();
            }
        }

        return lookupOfflineImport(jobInstanceId, null);
    }

    private JobInstanceBasic lookupOfflineImport(Long instanceId, Long definitionIdHint) {
        if (instanceId != null && instanceId > 0 && offlineImportTaskRunDao != null) {
            OfflineImportTaskRun run = offlineImportTaskRunDao.queryById(instanceId);
            if (run != null) {
                OfflineImportTask task = offlineImportTaskDao == null || run.getTaskId() == null
                        ? null
                        : offlineImportTaskDao.queryById(run.getTaskId());
                return buildOfflineImportBasic(run.getId(), task, run);
            }
        }

        Long taskId = definitionIdHint != null && definitionIdHint > 0 ? definitionIdHint : instanceId;
        if (taskId != null && taskId > 0 && offlineImportTaskDao != null) {
            OfflineImportTask task = offlineImportTaskDao.queryById(taskId);
            if (task != null) {
                return buildOfflineImportBasic(instanceId != null ? instanceId : task.getId(), task, null);
            }
        }
        return null;
    }

    private JobInstanceBasic buildOfflineImportBasic(
            Long instanceId, OfflineImportTask task, OfflineImportTaskRun run) {
        if (task == null && run == null) {
            return null;
        }
        String releaseStateValue = task == null ? null : task.getReleaseState();
        ReleaseState releaseState = "ONLINE".equalsIgnoreCase(releaseStateValue)
                ? ReleaseState.ONLINE
                : ReleaseState.OFFLINE;
        String jobName = task != null && task.getName() != null
                ? task.getName()
                : (run == null ? null : run.getTaskName());
        Long jobDefinitionId = task != null ? task.getId() : (run == null ? null : run.getTaskId());
        return JobInstanceBasic.builder()
                .jobInstanceId(instanceId)
                .jobDefinitionId(jobDefinitionId)
                .jobName(jobName)
                .jobMode(OFFLINE_IMPORT_MODE)
                .engineJobId(null)
                .releaseState(releaseState)
                .occurredTime(run != null && run.getEndTime() != null
                        ? run.getEndTime()
                        : (task == null ? null : task.getEndTime()))
                .build();
    }
}
