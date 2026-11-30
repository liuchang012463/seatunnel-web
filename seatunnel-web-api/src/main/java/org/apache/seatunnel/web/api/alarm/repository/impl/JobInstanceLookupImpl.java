package org.apache.seatunnel.web.api.alarm.repository.impl;

import jakarta.annotation.Resource;
import org.apache.seatunnel.web.api.alarm.repository.JobInstanceBasic;
import org.apache.seatunnel.web.api.alarm.repository.JobInstanceLookup;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.common.enums.ReleaseState;
import org.apache.seatunnel.web.dao.entity.JobDefinitionEntity;
import org.apache.seatunnel.web.dao.entity.JobInstance;
import org.apache.seatunnel.web.dao.entity.StreamingJobDefinitionEntity;
import org.apache.seatunnel.web.dao.entity.StreamingJobInstance;
import org.apache.seatunnel.web.dao.repository.JobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.JobInstanceDao;
import org.apache.seatunnel.web.dao.repository.StreamingJobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.StreamingJobInstanceDao;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Looks up basic job instance info from the persisted {@link JobInstance} or
 * {@link StreamingJobInstance} and its definition release state, to enrich alarm
 * messages and enforce "alarms only for online tasks".
 */
@Component
public class JobInstanceLookupImpl implements JobInstanceLookup {

    @Resource
    private JobInstanceDao jobInstanceDao;

    @Resource
    private JobDefinitionDao jobDefinitionDao;

    @Autowired(required = false)
    private StreamingJobInstanceDao streamingJobInstanceDao;

    @Autowired(required = false)
    private StreamingJobDefinitionDao streamingJobDefinitionDao;

    @Override
    public JobInstanceBasic lookup(Long jobInstanceId) {
        if (jobInstanceId == null || jobInstanceId <= 0) {
            return null;
        }
        JobInstance instance = jobInstanceDao.queryById(jobInstanceId);
        if (instance != null) {
            ReleaseState releaseState = null;
            String jobName = instance.getJobName();
            if (instance.getJobDefinitionId() != null) {
                JobDefinitionEntity definition = jobDefinitionDao.queryById(instance.getJobDefinitionId());
                if (definition != null) {
                    releaseState = definition.getReleaseState();
                    jobName = definition.getJobName();
                }
            }

            return JobInstanceBasic.builder()
                    .jobInstanceId(instance.getId())
                    .jobDefinitionId(instance.getJobDefinitionId())
                    .jobName(jobName)
                    .jobMode(instance.getJobMode() == null ? null : instance.getJobMode().name())
                    .engineJobId(instance.getEngineJobId())
                    .releaseState(releaseState)
                    .build();
        }

        if (streamingJobInstanceDao == null) {
            return null;
        }
        StreamingJobInstance streamingInstance = streamingJobInstanceDao.queryById(jobInstanceId);
        if (streamingInstance == null) {
            return null;
        }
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
                .build();
    }
}
