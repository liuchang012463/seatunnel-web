package org.apache.seatunnel.web.dao.repository.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import jakarta.annotation.Resource;
import lombok.NonNull;
import org.apache.seatunnel.web.common.enums.ReleaseState;
import org.apache.seatunnel.web.common.enums.JobDefinitionMode;
import org.apache.seatunnel.web.dao.entity.JobDefinitionEntity;
import org.apache.seatunnel.web.dao.mapper.JobDefinitionMapper;
import org.apache.seatunnel.web.dao.repository.BaseDao;
import org.apache.seatunnel.web.dao.repository.JobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.MyBatisColumn;
import org.apache.seatunnel.web.spi.bean.dto.BatchJobDefinitionQueryDTO;
import org.apache.seatunnel.web.spi.bean.vo.BatchJobDefinitionVO;
import org.springframework.stereotype.Repository;

import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.stream.Collectors;

@Repository
public class JobDefinitionDaoImpl
        extends BaseDao<JobDefinitionEntity, JobDefinitionMapper>
        implements JobDefinitionDao {

    @Resource
    private JobDefinitionMapper jobDefinitionMapper;

    public JobDefinitionDaoImpl(@NonNull JobDefinitionMapper jobDefinitionMapper) {
        super(jobDefinitionMapper);
    }

    @Override
    public boolean saveOrUpdate(JobDefinitionEntity po) {
        return jobDefinitionMapper.insertOrUpdate(po);
    }

    @Override
    public List<BatchJobDefinitionVO> selectPageWithLatestInstance(
            BatchJobDefinitionQueryDTO dto,
            int offset,
            int pageSize
    ) {
        return jobDefinitionMapper.selectPageWithLatestInstance(dto, offset, pageSize);
    }

    @Override
    public Long count(BatchJobDefinitionQueryDTO dto) {
        return jobDefinitionMapper.selectDefinitionCount(dto);
    }

    @Override
    public boolean updateReleaseState(
            Long id,
            ReleaseState releaseState,
            Integer updateUserId,
            Date updateTime
    ) {
        if (id == null || releaseState == null || updateUserId == null) {
            return false;
        }

        JobDefinitionEntity entity = new JobDefinitionEntity();
        entity.setId(id);
        entity.setReleaseState(releaseState);
        entity.setUpdateUserId(updateUserId);
        entity.setUpdateTime(updateTime == null ? new Date() : updateTime);

        return this.updateById(entity);
    }

    @Override
    public void lockById(Long id) {
        if (id == null || id <= 0) {
            return;
        }
        LambdaQueryWrapper<JobDefinitionEntity> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(MyBatisColumn.getter(JobDefinitionEntity::getId), id)
                .last("FOR UPDATE");
        jobDefinitionMapper.selectOne(wrapper);
    }

    @Override
    public List<JobDefinitionEntity> listByIds(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return Collections.emptyList();
        }

        List<Long> validIds = ids.stream()
                .filter(id -> id != null && id > 0)
                .distinct()
                .collect(Collectors.toList());

        if (validIds.isEmpty()) {
            return Collections.emptyList();
        }

        LambdaQueryWrapper<JobDefinitionEntity> wrapper = new LambdaQueryWrapper<>();
        wrapper.in(MyBatisColumn.getter(JobDefinitionEntity::getId), validIds);

        List<JobDefinitionEntity> records = jobDefinitionMapper.selectList(wrapper);
        if (records == null || records.isEmpty()) {
            return Collections.emptyList();
        }

        return records;
    }

    @Override
    public boolean existsByDatasourceId(Long datasourceId) {
        if (datasourceId == null || datasourceId <= 0) {
            return false;
        }

        LambdaQueryWrapper<JobDefinitionEntity> wrapper = new LambdaQueryWrapper<>();
        wrapper.select(MyBatisColumn.getter(JobDefinitionEntity::getId))
                // 只有运行状态的任务存在时不允许操作
                .eq(MyBatisColumn.getter(JobDefinitionEntity::getReleaseState), ReleaseState.ONLINE)
                .and(w -> w
                        .eq(MyBatisColumn.getter(JobDefinitionEntity::getSourceDatasourceId), datasourceId)
                        .or()
                        .eq(MyBatisColumn.getter(JobDefinitionEntity::getSinkDatasourceId), datasourceId)
                )
                .last("LIMIT 1");

        return jobDefinitionMapper.selectOne(wrapper) != null;
    }

    @Override
    public boolean existsBySourceDatasourceId(Long datasourceId) {
        if (datasourceId == null || datasourceId <= 0) {
            return false;
        }
        return jobDefinitionMapper.selectCount(new LambdaQueryWrapper<JobDefinitionEntity>()
                .eq(MyBatisColumn.getter(JobDefinitionEntity::getSourceDatasourceId), datasourceId)) > 0;
    }

    @Override
    public List<JobDefinitionEntity> listFileSyncBySinkDatasourceId(Long datasourceId) {
        return jobDefinitionMapper.selectList(new LambdaQueryWrapper<JobDefinitionEntity>()
                .eq(MyBatisColumn.getter(JobDefinitionEntity::getMode), JobDefinitionMode.FILE_SYNC)
                .eq(MyBatisColumn.getter(JobDefinitionEntity::getSinkDatasourceId), datasourceId));
    }

    @Override
    public boolean existsBySinkDatasourceId(Long datasourceId) {
        if (datasourceId == null || datasourceId <= 0) {
            return false;
        }
        return jobDefinitionMapper.selectCount(new LambdaQueryWrapper<JobDefinitionEntity>()
                .eq(MyBatisColumn.getter(JobDefinitionEntity::getSinkDatasourceId), datasourceId)) > 0;
    }

    @Override
    public List<Long> selectReferencedDatasourceIds(List<Long> datasourceIds) {
        if (datasourceIds == null || datasourceIds.isEmpty()) {
            return Collections.emptyList();
        }

        List<Long> validIds = datasourceIds.stream()
                .filter(id -> id != null && id > 0)
                .distinct()
                .collect(Collectors.toList());

        if (validIds.isEmpty()) {
            return Collections.emptyList();
        }

        LambdaQueryWrapper<JobDefinitionEntity> wrapper = new LambdaQueryWrapper<>();
        wrapper.select(
                MyBatisColumn.getter(JobDefinitionEntity::getSourceDatasourceId),
                MyBatisColumn.getter(JobDefinitionEntity::getSinkDatasourceId)
        )
                .and(w -> w
                        .in(MyBatisColumn.getter(JobDefinitionEntity::getSourceDatasourceId), validIds)
                        .or()
                        .in(MyBatisColumn.getter(JobDefinitionEntity::getSinkDatasourceId), validIds)
                );

        List<JobDefinitionEntity> records = jobDefinitionMapper.selectList(wrapper);
        if (records == null || records.isEmpty()) {
            return Collections.emptyList();
        }

        return records.stream()
                .flatMap(record -> java.util.stream.Stream.of(
                        record.getSourceDatasourceId(),
                        record.getSinkDatasourceId()
                ))
                .filter(id -> id != null && validIds.contains(id))
                .distinct()
                .collect(Collectors.toList());
    }

    @Override
    public boolean existsByClientId(Long clientId) {
        if (clientId == null || clientId <= 0) {
            return false;
        }

        LambdaQueryWrapper<JobDefinitionEntity> wrapper = new LambdaQueryWrapper<>();
        wrapper.select(MyBatisColumn.getter(JobDefinitionEntity::getId))
                .eq(MyBatisColumn.getter(JobDefinitionEntity::getClientId), clientId)
                .last("LIMIT 1");

        return jobDefinitionMapper.selectOne(wrapper) != null;
    }
}
