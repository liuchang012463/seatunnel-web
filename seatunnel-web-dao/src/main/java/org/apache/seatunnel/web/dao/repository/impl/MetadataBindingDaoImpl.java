package org.apache.seatunnel.web.dao.repository.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import lombok.NonNull;
import org.apache.seatunnel.web.common.enums.MetadataDesiredState;
import org.apache.seatunnel.web.common.enums.MetadataRunStatus;
import org.apache.seatunnel.web.common.enums.MetadataSyncStatus;
import org.apache.seatunnel.web.dao.entity.MetadataSourceBinding;
import org.apache.seatunnel.web.dao.mapper.MetadataSourceBindingMapper;
import org.apache.seatunnel.web.dao.repository.BaseDao;
import org.apache.seatunnel.web.dao.repository.MetadataBindingDao;
import org.apache.seatunnel.web.dao.repository.MyBatisColumn;
import org.springframework.stereotype.Repository;

import java.util.Date;
import java.util.List;

@Repository
public class MetadataBindingDaoImpl extends BaseDao<MetadataSourceBinding, MetadataSourceBindingMapper>
        implements MetadataBindingDao {

    private final MetadataSourceBindingMapper metadataSourceBindingMapper;

    public MetadataBindingDaoImpl(@NonNull MetadataSourceBindingMapper metadataSourceBindingMapper) {
        super(metadataSourceBindingMapper);
        this.metadataSourceBindingMapper = metadataSourceBindingMapper;
    }

    @Override
    public MetadataSourceBinding queryByDataSourceId(Long dataSourceId) {
        return metadataSourceBindingMapper.selectOne(new LambdaQueryWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getDataSourceId), dataSourceId));
    }

    @Override
    public List<MetadataSourceBinding> queryByDataSourceIds(java.util.Collection<Long> dataSourceIds) {
        if (dataSourceIds == null || dataSourceIds.isEmpty()) {
            return java.util.Collections.emptyList();
        }
        return metadataSourceBindingMapper.selectList(new LambdaQueryWrapper<MetadataSourceBinding>()
                .in(MyBatisColumn.getter(MetadataSourceBinding::getDataSourceId), dataSourceIds));
    }

    @Override
    public MetadataSourceBinding queryByDataSourceIdForUpdate(Long dataSourceId) {
        return metadataSourceBindingMapper.selectOne(new LambdaQueryWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getDataSourceId), dataSourceId)
                .last("FOR UPDATE"));
    }

    @Override
    public void updateDeletionRequest(MetadataSourceBinding binding) {
        // Explicit setters persist NULLs without changing the global entity update strategy.
        metadataSourceBindingMapper.update(null, new LambdaUpdateWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getId), binding.getId())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getDesiredState), binding.getDesiredState())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), binding.getSyncStatus())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getConfigVersion), binding.getConfigVersion())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getVersion), binding.getVersion())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getUpdateTime), binding.getUpdateTime())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getRetryCount), 0)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getNextRetryTime), null)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getLastSyncError), null)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getLastSyncErrorCode), null));
    }

    @Override
    public int deleteByDataSourceId(Long dataSourceId) {
        return metadataSourceBindingMapper.delete(new LambdaQueryWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getDataSourceId), dataSourceId));
    }

    @Override
    public List<MetadataSourceBinding> queryReconcileCandidates(Date now, Date staleClaimBefore, int limit) {
        int safeLimit = Math.max(1, Math.min(limit, 1000));
        return metadataSourceBindingMapper.selectList(new LambdaQueryWrapper<MetadataSourceBinding>()
                .in(MyBatisColumn.getter(MetadataSourceBinding::getDesiredState), MetadataDesiredState.ACTIVE, MetadataDesiredState.DELETED)
                .and(wrapper -> wrapper.in(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus),
                                MetadataSyncStatus.PENDING,
                                MetadataSyncStatus.ERROR,
                                MetadataSyncStatus.DELETING,
                                MetadataSyncStatus.WAITING)
                        .or(stale -> stale.eq(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), MetadataSyncStatus.SYNCING)
                                .le(MyBatisColumn.getter(MetadataSourceBinding::getUpdateTime), staleClaimBefore)))
                .and(wrapper -> wrapper.ne(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), MetadataSyncStatus.ERROR)
                        .or()
                        .isNotNull(MyBatisColumn.getter(MetadataSourceBinding::getNextRetryTime))
                        .le(MyBatisColumn.getter(MetadataSourceBinding::getNextRetryTime), now))
                .orderByAsc(MyBatisColumn.getter(MetadataSourceBinding::getNextRetryTime))
                .last("LIMIT " + safeLimit));
    }

    @Override
    public boolean tryClaim(Long id, Long expectedVersion, Date now, Date staleClaimBefore) {
        if (id == null || expectedVersion == null) {
            return false;
        }
        return metadataSourceBindingMapper.update(null, new LambdaUpdateWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getId), id)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion)
                .and(wrapper -> wrapper.in(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus),
                                MetadataSyncStatus.PENDING,
                                MetadataSyncStatus.ERROR,
                                MetadataSyncStatus.DELETING,
                                MetadataSyncStatus.WAITING)
                        .or(stale -> stale.eq(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), MetadataSyncStatus.SYNCING)
                                .le(MyBatisColumn.getter(MetadataSourceBinding::getUpdateTime), staleClaimBefore)))
                .and(wrapper -> wrapper.ne(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), MetadataSyncStatus.ERROR)
                        .or(retry -> retry.isNotNull(MyBatisColumn.getter(MetadataSourceBinding::getNextRetryTime))
                                .le(MyBatisColumn.getter(MetadataSourceBinding::getNextRetryTime), now)))
                .set(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), MetadataSyncStatus.SYNCING)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion + 1L)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getUpdateTime), now)) > 0;
    }

    @Override
    public boolean updateClaimed(MetadataSourceBinding binding, Long expectedVersion) {
        if (binding == null || binding.getId() == null || expectedVersion == null) {
            return false;
        }
        return metadataSourceBindingMapper.update(binding, new LambdaUpdateWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getId), binding.getId())
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), MetadataSyncStatus.SYNCING)) > 0;
    }

    @Override
    public boolean deleteClaimed(Long id, Long expectedVersion) {
        if (id == null || expectedVersion == null) {
            return false;
        }
        return metadataSourceBindingMapper.delete(new LambdaQueryWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getId), id)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), MetadataSyncStatus.SYNCING)) > 0;
    }

    @Override
    public List<MetadataSourceBinding> queryExplorationPipelineUpgrades(int policyVersion, Date now, int limit) {
        return metadataSourceBindingMapper.selectList(new LambdaQueryWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getDesiredState), MetadataDesiredState.ACTIVE)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), MetadataSyncStatus.READY)
                .lt(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineVersion), policyVersion)
                .and(due -> due.isNull(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineRetryAt))
                        .or().le(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineRetryAt), now))
                .orderByAsc(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineRetryAt))
                .orderByAsc(MyBatisColumn.getter(MetadataSourceBinding::getId))
                .last("LIMIT " + Math.clamp(limit, 1, 1000)));
    }

    @Override
    public boolean claimExplorationPipelineUpgrade(Long id, Long expectedVersion, int policyVersion,
                                                   Date now, Date claimUntil) {
        return metadataSourceBindingMapper.update(null, new LambdaUpdateWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getId), id)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getDesiredState), MetadataDesiredState.ACTIVE)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), MetadataSyncStatus.READY)
                .lt(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineVersion), policyVersion)
                .and(due -> due.isNull(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineRetryAt))
                        .or().le(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineRetryAt), now))
                .set(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion + 1L)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineRetryAt), claimUntil)) > 0;
    }

    @Override
    public boolean finishExplorationPipelineUpgrade(Long id, Long configVersion, Date claimUntil,
                                                    Date retryAt, Integer appliedPolicyVersion) {
        return metadataSourceBindingMapper.update(null, new LambdaUpdateWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getId), id)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getConfigVersion), configVersion)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getDesiredState), MetadataDesiredState.ACTIVE)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), MetadataSyncStatus.READY)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineRetryAt), claimUntil)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineRetryAt), retryAt)
                .set(appliedPolicyVersion != null,
                        MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineVersion),
                        appliedPolicyVersion)) > 0;
    }

    @Override
    public List<MetadataSourceBinding> queryStatusRefreshCandidates(Date olderThan, int limit) {
        int safeLimit = Math.max(1, Math.min(limit, 1000));
        return metadataSourceBindingMapper.selectList(new LambdaQueryWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getDesiredState), MetadataDesiredState.ACTIVE)
                .in(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus),
                        MetadataSyncStatus.READY,
                        MetadataSyncStatus.WAITING,
                        MetadataSyncStatus.ERROR,
                        MetadataSyncStatus.DELETING)
                .and(wrapper -> wrapper.isNull(MyBatisColumn.getter(MetadataSourceBinding::getLastStatusRefreshTime))
                        .or(stale -> stale.le(MyBatisColumn.getter(MetadataSourceBinding::getLastStatusRefreshTime), olderThan)))
                .orderByAsc(MyBatisColumn.getter(MetadataSourceBinding::getLastStatusRefreshTime))
                .last("LIMIT " + safeLimit));
    }

    @Override
    public boolean reserveRun(
            Long id, Long expectedVersion, boolean metadataScan, Long metadataTriggeredVersion, Date now) {
        return reserveRun(id, expectedVersion, metadataScan, metadataTriggeredVersion, now, null);
    }

    @Override
    public boolean reserveRun(
            Long id, Long expectedVersion, boolean metadataScan, Long metadataTriggeredVersion,
            Date now, String profileRunReservationToken) {
        if (id == null || expectedVersion == null) {
            return false;
        }
        LambdaUpdateWrapper<MetadataSourceBinding> update = new LambdaUpdateWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getId), id)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getDesiredState), MetadataDesiredState.ACTIVE)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), MetadataSyncStatus.READY)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion + 1L)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getUpdateTime), now);
        if (metadataScan) {
            update.notIn(MyBatisColumn.getter(MetadataSourceBinding::getScanStatus), MetadataRunStatus.QUEUED, MetadataRunStatus.RUNNING)
                    .notIn(MyBatisColumn.getter(MetadataSourceBinding::getProfileStatus), MetadataRunStatus.QUEUED, MetadataRunStatus.RUNNING)
                    .set(MyBatisColumn.getter(MetadataSourceBinding::getScanStatus), MetadataRunStatus.QUEUED)
                    .set(MyBatisColumn.getter(MetadataSourceBinding::getScanLastRunTime), now)
                    .set(MyBatisColumn.getter(MetadataSourceBinding::getScanLastError), null);
            if (metadataTriggeredVersion != null) {
                update.set(MyBatisColumn.getter(MetadataSourceBinding::getMetadataTriggeredVersion), metadataTriggeredVersion);
            }
        } else {
            update.notIn(MyBatisColumn.getter(MetadataSourceBinding::getScanStatus), MetadataRunStatus.QUEUED, MetadataRunStatus.RUNNING)
                    .notIn(MyBatisColumn.getter(MetadataSourceBinding::getProfileStatus), MetadataRunStatus.QUEUED, MetadataRunStatus.RUNNING)
                    .set(MyBatisColumn.getter(MetadataSourceBinding::getProfileStatus), MetadataRunStatus.QUEUED)
                    .set(MyBatisColumn.getter(MetadataSourceBinding::getProfileLastRunTime), now)
                    .set(MyBatisColumn.getter(MetadataSourceBinding::getProfileLastError), null);
            if (profileRunReservationToken != null) {
                update.set(MyBatisColumn.getter(MetadataSourceBinding::getProfileRunReservationToken), profileRunReservationToken)
                        .set(MyBatisColumn.getter(MetadataSourceBinding::getProfileProfilerRunIdBaseline), null)
                        .set(MyBatisColumn.getter(MetadataSourceBinding::getProfileSampleRunIdBaseline), null)
                        .set(MyBatisColumn.getter(MetadataSourceBinding::getProfileRunBaselineCaptured), false)
                        .set(MyBatisColumn.getter(MetadataSourceBinding::getProfileRunBaselineCapturedAt), null);
            }
        }
        return metadataSourceBindingMapper.update(null, update) > 0;
    }

    @Override
    public boolean updateIfVersion(MetadataSourceBinding binding, Long expectedVersion) {
        if (binding == null || binding.getId() == null || expectedVersion == null) {
            return false;
        }
        return metadataSourceBindingMapper.update(binding, new LambdaUpdateWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getId), binding.getId())
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion)) > 0;
    }

    @Override
    public boolean revertInitialRun(Long id,
                                    Long expectedVersion,
                                    String stage,
                                    String baselineId,
                                    Date startedAt) {
        if (id == null || expectedVersion == null) {
            return false;
        }
        return metadataSourceBindingMapper.update(null, new LambdaUpdateWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getId), id)
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getInitialRunStage), stage)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getInitialRunBaselineId), baselineId)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getInitialRunStartedAt), startedAt)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion + 1L)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getUpdateTime), new Date())) > 0;
    }

    @Override
    public boolean resetForInstanceChange(MetadataSourceBinding binding, Long expectedVersion) {
        if (binding == null || binding.getId() == null || expectedVersion == null) {
            return false;
        }
        return metadataSourceBindingMapper.update(null, new LambdaUpdateWrapper<MetadataSourceBinding>()
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getId), binding.getId())
                .eq(MyBatisColumn.getter(MetadataSourceBinding::getVersion), expectedVersion)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getVersion), binding.getVersion())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getUpdateTime), binding.getUpdateTime())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getSyncStatus), binding.getSyncStatus())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getConfigVersion), binding.getConfigVersion())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getOmServiceFqn), binding.getOmServiceFqn())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getOmMetadataPipelineFqn),
                        binding.getOmMetadataPipelineFqn())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getOmProfilerPipelineFqn),
                        binding.getOmProfilerPipelineFqn())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getOmServiceId), null)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getOmMetadataPipelineId), null)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getOmProfilerPipelineId), null)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineVersion), 0)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getExplorationPipelineRetryAt), null)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getRetryCount), binding.getRetryCount())
                .set(MyBatisColumn.getter(MetadataSourceBinding::getNextRetryTime), null)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getLastSyncErrorCode), null)
                .set(MyBatisColumn.getter(MetadataSourceBinding::getLastSyncError), null)) > 0;
    }
}
