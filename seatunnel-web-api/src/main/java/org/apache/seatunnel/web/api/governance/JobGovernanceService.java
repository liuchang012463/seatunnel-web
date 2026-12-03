package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.common.enums.TaskType;
import org.apache.seatunnel.web.dao.entity.JobGovernanceRefEntity;
import org.apache.seatunnel.web.dao.entity.SecurityKeyEntity;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao;
import org.apache.seatunnel.web.dao.repository.SecurityKeyDao;
import org.apache.seatunnel.web.spi.bean.dto.config.JobEnvConfig;
import org.apache.seatunnel.web.spi.bean.vo.governance.JobGovernanceSummaryVO;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import java.util.Date;
import java.util.Objects;
import java.util.Set;
import static org.apache.seatunnel.web.api.governance.GovernanceSupport.*;

@Service
@Profile("mysql")
@RequiredArgsConstructor
public class JobGovernanceService {
    private final JobGovernanceRefDao references;
    private final SecurityKeyDao keys;
    private final ObjectMapper mapper;

    /** 与任务定义同事务更新密钥快照及删除保护引用。 */
    public void save(JobMode runtime, TaskType type, Long id, String mode, String content,
                     String sourceType, String targetType, JobEnvConfig env) {
        if (env == null) { return; }
        env.setProtocolRuleId(null); env.setProtocolRuleName(null); env.setProtocolVersion(null);
        env.setProtocolRuleApplied(null); env.setClientAuthId(null); env.setClientAuthName(null);
        if (type != TaskType.BATCH && type != TaskType.STREAM) { env.setEncryptionKeyId(null); }
        var previous = references.selectList(new QueryWrapper<JobGovernanceRefEntity>()
                .eq("job_type", runtime.name()).eq("job_id", id)).stream().findFirst().orElse(null);
        fillKey(env, previous);
        var ref = new JobGovernanceRefEntity();
        ref.setJobType(runtime); ref.setJobId(id); ref.setSecurityKeyId(env.getEncryptionKeyId());
        references.upsertRef(ref);
    }
    public void delete(JobMode runtime, Long id) { references.deleteByJob(runtime, id); }
    public JobGovernanceSummaryVO summary(String envJson) {
        if (envJson == null || envJson.isBlank()) { return null; }
        try {
            var env = mapper.readValue(envJson, JobEnvConfig.class);
            if (env == null || env.getEncryptionKeyId() == null) { return null; }
            return new JobGovernanceSummaryVO(null, null, null, null, env.getEncryptionKeyId(),
                    env.getEncryptionKeyName(), env.getEncryptionKeyVersion(), env.getEncryptionAlgorithm(),
                    env.getEncryptionScope(), env.getEncryptedFields(), null, null);
        } catch (com.fasterxml.jackson.core.JsonProcessingException ignored) { return null; }
    }
    private void fillKey(JobEnvConfig env, JobGovernanceRefEntity previous) {
        if (env.getEncryptionKeyId() == null) {
            clearKey(env);
            return;
        }
        var key = required(keys.selectList(new QueryWrapper<SecurityKeyEntity>()
                        .eq("id", env.getEncryptionKeyId()).last("FOR UPDATE")).stream().findFirst().orElse(null),
                "密钥不存在");
        boolean retained = previous != null && Objects.equals(previous.getSecurityKeyId(), key.getId());
        if (!retained && (!"ENABLED".equals(key.getStatus()) || expired(key.getExpireTime())
                || !Set.of("SM2", "SM3", "HMAC-SM3", "SM4", "AES-256-GCM").contains(key.getAlgorithm()))) {
            throw invalid("只能新绑定已启用且未过期的加密密钥");
        }
        String scope = upper(env.getEncryptionScope());
        if (!Set.of("TRANSPORT", "FIELD", "BOTH").contains(scope)) {
            throw invalid("请选择有效的加密范围");
        }
        env.setEncryptionKeyName(key.getName());
        env.setEncryptionKeyVersion(key.getVersion());
        env.setEncryptionAlgorithm(key.getAlgorithm() + (key.getCipherMode() == null
                || key.getAlgorithm().endsWith("-" + key.getCipherMode()) ? "" : "-" + key.getCipherMode()));
        env.setEncryptionScope(scope);
        if ("TRANSPORT".equals(scope)) {
            env.setEncryptedFields(null);
        } else if (env.getEncryptedFields() != null) {
            var fields = env.getEncryptedFields().stream().map(GovernanceSupport::trim)
                    .filter(Objects::nonNull).distinct().toList();
            if (fields.size() > 128 || fields.stream().anyMatch(field -> field.length() > 256)) {
                throw invalid("敏感字段数量或长度超出限制");
            }
            env.setEncryptedFields(fields);
        }
    }


    private static boolean expired(Date expiry) { return expiry != null && !expiry.after(new Date()); }
    private static void clearKey(JobEnvConfig env) {
        env.setEncryptionKeyName(null); env.setEncryptionKeyVersion(null); env.setEncryptionAlgorithm(null);
        env.setEncryptionScope(null); env.setEncryptedFields(null);
    }
}
