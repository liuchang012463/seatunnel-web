package org.apache.seatunnel.web.dao.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.seatunnel.web.dao.entity.JobGovernanceRefEntity;

@Mapper
public interface JobGovernanceRefMapper extends BaseMapper<JobGovernanceRefEntity> {

    @Insert("""
            INSERT INTO t_seatunnel_web_job_governance_ref
                (job_type, job_id, protocol_rule_id, protocol_version, security_key_id, client_auth_id)
            VALUES (#{jobType}, #{jobId}, #{protocolRuleId,jdbcType=BIGINT}, #{protocolVersion,jdbcType=VARCHAR},
                    #{securityKeyId,jdbcType=BIGINT}, #{clientAuthId,jdbcType=BIGINT})
            ON DUPLICATE KEY UPDATE
                protocol_rule_id = #{protocolRuleId,jdbcType=BIGINT},
                protocol_version = #{protocolVersion,jdbcType=VARCHAR},
                security_key_id = #{securityKeyId,jdbcType=BIGINT},
                client_auth_id = #{clientAuthId,jdbcType=BIGINT},
                update_time = CURRENT_TIMESTAMP
            """)
    void upsertRef(JobGovernanceRefEntity reference);
}
