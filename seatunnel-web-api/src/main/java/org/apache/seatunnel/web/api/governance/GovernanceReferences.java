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
    private final org.apache.seatunnel.web.dao.repository.CloudEdgeTaskDao cloudTasks;
    private final org.apache.seatunnel.web.dao.repository.EdgeAgentConfigDao edgeAgents;

    long count(ReferenceType type, Long id) {
        return switch (type) {
            case PROTOCOL_RULE -> references.countByProtocolRuleId(id);
            case SECURITY_KEY -> references.countBySecurityKeyId(id);
            case CLIENT_AUTH -> references.countByClientAuthId(id);
        };
    }

    List<GovernanceJobRefVO> list(ReferenceType type, Long id) {
        var rows = references.listByRef(type, id);
        Map<String, Map<Long, String>> names = Map.of("BATCH", new HashMap<>(), "STREAMING", new HashMap<>(), "CLOUD_EDGE", new HashMap<>(), "EDGE_AGENT", new HashMap<>());
        var batchIds = ids(rows, "BATCH");
        if (!batchIds.isEmpty()) {
            batches.queryByIds(batchIds).forEach(task -> names.get("BATCH").put(task.getId(), task.getJobName()));
        }
        var streamIds = ids(rows, "STREAMING");
        if (!streamIds.isEmpty()) {
            streams.queryByIds(streamIds).forEach(task -> names.get("STREAMING").put(task.getId(), task.getJobName()));
        }
        var cloudIds = ids(rows,"CLOUD_EDGE");
        if (!cloudIds.isEmpty()) { cloudTasks.selectList(new com.baomidou.mybatisplus.core.conditions.query.QueryWrapper<org.apache.seatunnel.web.dao.entity.CloudEdgeTaskEntity>()
                .in("id",cloudIds)).forEach(t -> names.get("CLOUD_EDGE").put(t.getId(),t.getName())); }
        var agentIds = ids(rows,"EDGE_AGENT");
        if (!agentIds.isEmpty()) { edgeAgents.selectList(new com.baomidou.mybatisplus.core.conditions.query.QueryWrapper<org.apache.seatunnel.web.dao.entity.EdgeAgentConfigEntity>()
                .in("id",agentIds)).forEach(t -> names.get("EDGE_AGENT").put(t.getId(),t.getName())); }
        return rows.stream().map(row -> new GovernanceJobRefVO(row.getJobId(), row.getJobType(),
                names.getOrDefault(row.getJobType(), Map.of()).get(row.getJobId()))).toList();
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

    private static List<Long> ids(List<JobGovernanceRefEntity> rows, String type) {
        return rows.stream().filter(row -> type.equals(row.getJobType())).map(JobGovernanceRefEntity::getJobId).toList();
    }
}
