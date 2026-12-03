package org.apache.seatunnel.web.dao.repository;

import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.dao.entity.JobGovernanceRefEntity;

import java.util.List;

public interface JobGovernanceRefDao extends IDao<JobGovernanceRefEntity> {

    enum ReferenceType {
        PROTOCOL_RULE,
        SECURITY_KEY,
        CLIENT_AUTH
    }

    /** 替换任务的当前引用；没有任何引用时移除该任务的引用记录。 */
    void upsertRef(JobGovernanceRefEntity reference);

    void deleteByJob(String jobType, Long jobId);

    default void deleteByJob(JobMode jobType, Long jobId) { deleteByJob(jobType.name(), jobId); }

    long countByProtocolRuleId(Long protocolRuleId);

    long countBySecurityKeyId(Long securityKeyId);

    long countByClientAuthId(Long clientAuthId);

    List<JobGovernanceRefEntity> listByRef(ReferenceType type, Long referenceId);

    /** 统计绑定了密钥的任务，不代表任务实际启用了加密。 */
    long countDistinctEncryptedJobs();
}
