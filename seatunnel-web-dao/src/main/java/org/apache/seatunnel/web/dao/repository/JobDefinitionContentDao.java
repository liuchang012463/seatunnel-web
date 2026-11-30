package org.apache.seatunnel.web.dao.repository;

import org.apache.seatunnel.web.dao.entity.JobDefinitionContentEntity;

import java.util.Collection;
import java.util.List;
import java.util.Map;

public interface JobDefinitionContentDao extends IDao<JobDefinitionContentEntity> {

    int save(JobDefinitionContentEntity po);

    List<JobDefinitionContentEntity> queryByJobDefinitionId(Long jobDefinitionId);

    JobDefinitionContentEntity queryLatestByJobDefinitionId(Long jobDefinitionId);

    Map<Long, JobDefinitionContentEntity> queryLatestByJobDefinitionIds(Collection<Long> jobDefinitionIds);

    boolean existsByFileResourceId(String fileResourceId);

    void deleteByJobDefinitionId(Long jobDefinitionId);
}
