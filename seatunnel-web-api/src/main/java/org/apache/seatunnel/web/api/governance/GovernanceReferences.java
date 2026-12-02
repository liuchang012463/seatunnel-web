package org.apache.seatunnel.web.api.governance;

import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.dao.entity.JobGovernanceRefEntity;
import org.apache.seatunnel.web.dao.repository.JobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao.ReferenceType;
import org.apache.seatunnel.web.dao.repository.StreamingJobDefinitionDao;
import org.apache.seatunnel.web.spi.bean.vo.governance.GovernanceJobRefVO;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.apache.seatunnel.web.api.governance.GovernanceSupport.conflict;

@Component
@RequiredArgsConstructor
class GovernanceReferences {

    private final JobGovernanceRefDao references;
    private final JobDefinitionDao batches;
    private final StreamingJobDefinitionDao streams;

    long count(ReferenceType type, Long id) {
        return switch (type) {
            case PROTOCOL_RULE -> references.countByProtocolRuleId(id);
            case SECURITY_KEY -> references.countBySecurityKeyId(id);
            case CLIENT_AUTH -> references.countByClientAuthId(id);
        };
    }

    List<GovernanceJobRefVO> list(ReferenceType type, Long id) {
        var rows = references.listByRef(type, id);
        Map<JobMode, Map<Long, String>> names = Map.of(JobMode.BATCH, new HashMap<>(), JobMode.STREAMING, new HashMap<>());
        var batchIds = ids(rows, JobMode.BATCH);
        if (!batchIds.isEmpty()) {
            batches.queryByIds(batchIds).forEach(task -> names.get(JobMode.BATCH).put(task.getId(), task.getJobName()));
        }
        var streamIds = ids(rows, JobMode.STREAMING);
        if (!streamIds.isEmpty()) {
            streams.queryByIds(streamIds).forEach(task -> names.get(JobMode.STREAMING).put(task.getId(), task.getJobName()));
        }
        return rows.stream().map(row -> new GovernanceJobRefVO(row.getJobId(), row.getJobType().name(),
                names.get(row.getJobType()).get(row.getJobId()))).toList();
    }

    void requireUnused(ReferenceType type, Long id) {
        var linked = list(type, id);
        if (!linked.isEmpty()) {
            String names = linked.stream().limit(8)
                    .map(task -> task.jobName() == null ? String.valueOf(task.jobId()) : task.jobName())
                    .collect(Collectors.joining("、"));
            throw conflict("仍被 " + linked.size() + " 个任务引用：" + names + "。请先解除绑定或停用。");
        }
    }

    private static List<Long> ids(List<JobGovernanceRefEntity> rows, JobMode type) {
        return rows.stream().filter(row -> row.getJobType() == type).map(JobGovernanceRefEntity::getJobId).toList();
    }
}
