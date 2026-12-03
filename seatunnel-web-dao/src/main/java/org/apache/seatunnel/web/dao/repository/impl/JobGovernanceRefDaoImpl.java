package org.apache.seatunnel.web.dao.repository.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.support.SFunction;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.dao.entity.JobGovernanceRefEntity;
import org.apache.seatunnel.web.dao.mapper.JobGovernanceRefMapper;
import org.apache.seatunnel.web.dao.repository.BaseDao;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao;
import org.apache.seatunnel.web.dao.repository.MyBatisColumn;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Objects;

@Repository
public class JobGovernanceRefDaoImpl extends BaseDao<JobGovernanceRefEntity, JobGovernanceRefMapper>
        implements JobGovernanceRefDao {

    public JobGovernanceRefDaoImpl(JobGovernanceRefMapper mapper) {
        super(mapper);
    }

    @Override
    public void upsertRef(JobGovernanceRefEntity reference) {
        Objects.requireNonNull(reference.getJobType(), "jobType");
        Objects.requireNonNull(reference.getJobId(), "jobId");
        if (reference.getProtocolRuleId() == null
                && reference.getSecurityKeyId() == null
                && reference.getClientAuthId() == null) {
            deleteByJob(reference.getJobType(), reference.getJobId());
            return;
        }

        mybatisMapper.upsertRef(reference);
    }

    @Override
    public void deleteByJob(String jobType, Long jobId) {
        mybatisMapper.delete(new LambdaQueryWrapper<JobGovernanceRefEntity>()
                .eq(MyBatisColumn.getter(JobGovernanceRefEntity::getJobType),
                        Objects.requireNonNull(jobType, "jobType"))
                .eq(MyBatisColumn.getter(JobGovernanceRefEntity::getJobId),
                        Objects.requireNonNull(jobId, "jobId")));
    }

    @Override
    public long countByProtocolRuleId(Long protocolRuleId) {
        return mybatisMapper.selectCount(referenceQuery(ReferenceType.PROTOCOL_RULE, protocolRuleId));
    }

    @Override
    public long countBySecurityKeyId(Long securityKeyId) {
        return mybatisMapper.selectCount(referenceQuery(ReferenceType.SECURITY_KEY, securityKeyId));
    }

    @Override
    public long countByClientAuthId(Long clientAuthId) {
        return mybatisMapper.selectCount(referenceQuery(ReferenceType.CLIENT_AUTH, clientAuthId));
    }

    @Override
    public List<JobGovernanceRefEntity> listByRef(ReferenceType type, Long referenceId) {
        return mybatisMapper.selectList(referenceQuery(type, referenceId)
                .orderByAsc(MyBatisColumn.getter(JobGovernanceRefEntity::getId)));
    }

    @Override
    public long countDistinctEncryptedJobs() {
        return mybatisMapper.selectCount(new LambdaQueryWrapper<JobGovernanceRefEntity>()
                .isNotNull(MyBatisColumn.getter(JobGovernanceRefEntity::getSecurityKeyId))
                .in(MyBatisColumn.getter(JobGovernanceRefEntity::getJobType), "BATCH", "STREAMING"));
    }

    private LambdaQueryWrapper<JobGovernanceRefEntity> referenceQuery(ReferenceType type, Long referenceId) {
        SFunction<JobGovernanceRefEntity, Long> column = switch (type) {
            case PROTOCOL_RULE -> MyBatisColumn.getter(JobGovernanceRefEntity::getProtocolRuleId);
            case SECURITY_KEY -> MyBatisColumn.getter(JobGovernanceRefEntity::getSecurityKeyId);
            case CLIENT_AUTH -> MyBatisColumn.getter(JobGovernanceRefEntity::getClientAuthId);
        };
        return new LambdaQueryWrapper<JobGovernanceRefEntity>()
                .eq(column, Objects.requireNonNull(referenceId, "referenceId"));
    }
}
