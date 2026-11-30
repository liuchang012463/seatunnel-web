package org.apache.seatunnel.web.dao.repository.impl;


import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import jakarta.annotation.Resource;
import lombok.NonNull;
import org.apache.seatunnel.web.dao.entity.JobDefinitionContentEntity;
import org.apache.seatunnel.web.dao.mapper.JobDefinitionContentMapper;
import org.apache.seatunnel.web.dao.repository.BaseDao;
import org.apache.seatunnel.web.dao.repository.JobDefinitionContentDao;
import org.apache.seatunnel.web.dao.repository.MyBatisColumn;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Repository
public class JobDefinitionContentDaoImpl
        extends BaseDao<JobDefinitionContentEntity, JobDefinitionContentMapper>
        implements JobDefinitionContentDao {

    @Resource
    private JobDefinitionContentMapper jobDefinitionContentMapper;

    public JobDefinitionContentDaoImpl(@NonNull JobDefinitionContentMapper jobDefinitionContentMapper) {
        super(jobDefinitionContentMapper);
    }

    @Override
    public int save(JobDefinitionContentEntity po) {
        return jobDefinitionContentMapper.insert(po);
    }

    @Override
    public List<JobDefinitionContentEntity> queryByJobDefinitionId(Long jobDefinitionId) {
        LambdaQueryWrapper<JobDefinitionContentEntity> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(MyBatisColumn.getter(JobDefinitionContentEntity::getJobDefinitionId), jobDefinitionId);
        return jobDefinitionContentMapper.selectList(wrapper);
    }

    @Override
    public JobDefinitionContentEntity queryLatestByJobDefinitionId(Long jobDefinitionId) {
        return jobDefinitionContentMapper.selectOne(
                new LambdaQueryWrapper<JobDefinitionContentEntity>()
                        .eq(MyBatisColumn.getter(JobDefinitionContentEntity::getJobDefinitionId), jobDefinitionId)
                        .orderByDesc(MyBatisColumn.getter(JobDefinitionContentEntity::getVersion))
                        .last("limit 1")
        );
    }

    @Override
    public Map<Long, JobDefinitionContentEntity> queryLatestByJobDefinitionIds(Collection<Long> jobDefinitionIds) {
        if (jobDefinitionIds == null || jobDefinitionIds.isEmpty()) {
            return Collections.emptyMap();
        }
        List<JobDefinitionContentEntity> records = jobDefinitionContentMapper.selectList(
                new LambdaQueryWrapper<JobDefinitionContentEntity>()
                        .in(MyBatisColumn.getter(JobDefinitionContentEntity::getJobDefinitionId), jobDefinitionIds)
                        .orderByDesc(MyBatisColumn.getter(JobDefinitionContentEntity::getVersion))
        );
        if (records == null || records.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<Long, JobDefinitionContentEntity> latestByJobId = new LinkedHashMap<>();
        for (JobDefinitionContentEntity record : records) {
            if (record != null && record.getJobDefinitionId() != null) {
                latestByJobId.putIfAbsent(record.getJobDefinitionId(), record);
            }
        }
        return latestByJobId;
    }

    @Override
    public boolean existsByFileResourceId(String fileResourceId) {
        return fileResourceId != null
                && !fileResourceId.isBlank()
                && jobDefinitionContentMapper.existsByFileResourceId(fileResourceId);
    }

    @Override
    public void deleteByJobDefinitionId(Long jobDefinitionId) {
        jobDefinitionContentMapper.delete(
                new LambdaQueryWrapper<JobDefinitionContentEntity>()
                        .eq(MyBatisColumn.getter(JobDefinitionContentEntity::getJobDefinitionId), jobDefinitionId)
        );
    }
}
