package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.common.enums.TaskType;
import org.apache.seatunnel.web.dao.entity.ClientAuthEntity;
import org.apache.seatunnel.web.dao.entity.JobGovernanceRefEntity;
import org.apache.seatunnel.web.dao.entity.SecurityKeyEntity;
import org.apache.seatunnel.web.dao.repository.ClientAuthDao;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao;
import org.apache.seatunnel.web.dao.repository.SecurityKeyDao;
import org.apache.seatunnel.web.spi.bean.dto.config.JobEnvConfig;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldMappingDTO;
import org.apache.seatunnel.web.spi.bean.vo.governance.JobGovernanceSummaryVO;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Objects;
import java.util.Set;

import static org.apache.seatunnel.web.api.governance.GovernanceSupport.*;

@Service
@Profile("mysql")
@RequiredArgsConstructor
public class JobGovernanceService {

    private final JobGovernanceRefDao references;
    private final ProtocolRuleService rules;
    private final ProtocolService protocols;
    private final SecurityKeyDao keys;
    private final ClientAuthDao clients;
    private final TaskProtocols taskProtocols;
    private final GmCryptoService crypto;
    private final ObjectMapper mapper;

    /** 用任务保存事务同时更新 Web 配置快照及用于统计和删除保护的引用。 */
    public void save(JobMode runtime, TaskType type, Long id, String mode, String content,
                     String sourceType, String targetType, JobEnvConfig env) {
        if (env == null) {
            return;
        }
        if (type != TaskType.BATCH && type != TaskType.STREAM) {
            env.setProtocolRuleId(null);
            env.setEncryptionKeyId(null);
            env.setClientAuthId(null);
            clear(env);
            return;
        }
        if (env.getProtocolRuleId() == null && env.getEncryptionKeyId() == null && env.getClientAuthId() == null) {
            clear(env);
            references.deleteByJob(runtime, id);
            return;
        }

        var previous = references.selectList(new QueryWrapper<JobGovernanceRefEntity>()
                        .eq("job_type", runtime.getCode()).eq("job_id", id))
                .stream().findFirst().orElse(null);
        fillRule(env, mode, content, sourceType, targetType, previous);
        fillKey(env, previous);
        fillClient(env, previous);
        var reference = new JobGovernanceRefEntity();
        reference.setJobType(runtime);
        reference.setJobId(id);
        reference.setProtocolRuleId(env.getProtocolRuleId());
        reference.setProtocolVersion(env.getProtocolVersion());
        reference.setSecurityKeyId(env.getEncryptionKeyId());
        reference.setClientAuthId(env.getClientAuthId());
        references.upsertRef(reference);
    }

    public void delete(JobMode runtime, Long id) {
        references.deleteByJob(runtime, id);
    }

    public JobGovernanceSummaryVO summary(String envJson) {
        if (envJson == null || envJson.isBlank()) {
            return null;
        }
        try {
            var env = mapper.readerFor(JobEnvConfig.class)
                    .without(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
                    .<JobEnvConfig>readValue(envJson);
            if (env == null || env.getProtocolRuleId() == null && env.getEncryptionKeyId() == null
                    && env.getClientAuthId() == null) {
                return null;
            }
            return new JobGovernanceSummaryVO(env.getProtocolRuleId(), env.getProtocolRuleName(),
                    env.getProtocolVersion(), env.getProtocolRuleApplied(), env.getEncryptionKeyId(),
                    env.getEncryptionKeyName(), env.getEncryptionKeyVersion(), env.getEncryptionAlgorithm(),
                    env.getEncryptionScope(), env.getEncryptedFields(), env.getClientAuthId(), env.getClientAuthName());
        } catch (JsonProcessingException ignored) {
            return null;
        }
    }

    private void fillRule(JobEnvConfig env, String mode, String content, String sourceType, String targetType,
                          JobGovernanceRefEntity previous) {
        if (env.getProtocolRuleId() == null) {
            clearRule(env);
            return;
        }
        var rule = rules.find(env.getProtocolRuleId(), true);
        var source = protocols.find(rule.getSourceProtocolId(), false);
        var target = protocols.find(rule.getTargetProtocolId(), false);
        var chain = taskProtocols.inspect(mode, content, sourceType, targetType);
        if (!chain.source().contains(source.getCode()) || !chain.target().contains(target.getCode())) {
            throw invalid("协议规则与当前任务的来源或去向不匹配，请重新选择");
        }
        boolean retained = previous != null && Objects.equals(previous.getProtocolRuleId(), rule.getId());
        if (!retained && (!"PUBLISHED".equals(rule.getStatus()) || !rules.activeVersions(rule)
                || !Boolean.TRUE.equals(source.getEnabled()) || !Boolean.TRUE.equals(target.getEnabled()))) {
            throw invalid("只能新绑定已发布且可用的协议规则");
        }
        env.setProtocolRuleName(rule.getName());
        env.setProtocolVersion(rule.getSourceVersion());
        env.setProtocolRuleApplied(("GUIDE_SINGLE".equals(mode) || "GUIDE_SINGLE_INCREMENTAL".equals(mode))
                && applied(content, ProtocolMappings.executable(ProtocolRuleService.readMappings(rule))));
    }

    private boolean applied(String content, List<ProtocolFieldMappingDTO> expected) {
        if (expected.isEmpty() || content == null) {
            return false;
        }
        try {
            JsonNode graph = mapper.readTree(content);
            for (JsonNode node : graph.path("nodes")) {
                var data = node.path("data");
                String nodeId = node.path("id").asText();
                if (!"FIELDMAPPER".equalsIgnoreCase(data.path("componentType").asText())
                        || !onSourceToSinkPath(graph, nodeId)) {
                    continue;
                }
                var mappings = new ArrayList<JsonNode>();
                data.path("config").path("mappings").forEach(row -> {
                    if (row.path("enabled").asBoolean(true)) {
                        mappings.add(row);
                    }
                });
                if (mappings.size() == expected.size() && expected.stream().allMatch(mapping -> mappings.stream()
                        .anyMatch(row -> row.path("sourceField").asText().equals(mapping.sourceField())
                                && row.path("targetField").asText().equals(mapping.targetField())
                                && Objects.equals(trim(row.path("expression").asText(null)), mapping.expression())
                                && (mapping.targetType() == null
                                    || mapping.targetType().equalsIgnoreCase(row.path("targetType").asText()))))) {
                    return true;
                }
            }
        } catch (JsonProcessingException ignored) {
            return false;
        }
        return false;
    }

    private static boolean onSourceToSinkPath(JsonNode graph, String id) {
        return !id.isEmpty() && hasPathToRole(graph, id, "source", true, new java.util.HashSet<>())
                && hasPathToRole(graph, id, "sink", false, new java.util.HashSet<>());
    }

    private static boolean hasPathToRole(
            JsonNode graph, String id, String role, boolean upstream, Set<String> visited) {
        if (!visited.add(id)) {
            return false;
        }
        for (JsonNode node : graph.path("nodes")) {
            if (id.equals(node.path("id").asText())
                    && role.equalsIgnoreCase(node.path("data").path("nodeType").asText())) {
                return true;
            }
        }
        for (JsonNode edge : graph.path("edges")) {
            if (id.equals(edge.path(upstream ? "target" : "source").asText())
                    && hasPathToRole(graph, edge.path(upstream ? "source" : "target").asText(),
                            role, upstream, visited)) {
                return true;
            }
        }
        return false;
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
                || !crypto.usableForEncryption(key.getAlgorithm()))) {
            throw invalid("只能新绑定已启用且未过期的加密密钥");
        }
        String scope = upper(env.getEncryptionScope());
        if (!Set.of("TRANSPORT", "FIELD", "BOTH").contains(scope)) {
            throw invalid("请选择有效的加密范围");
        }
        if ("TLCP".equals(key.getAlgorithm()) && !"TRANSPORT".equals(scope)) {
            throw invalid("TLCP 只用于传输链路策略登记");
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

    private void fillClient(JobEnvConfig env, JobGovernanceRefEntity previous) {
        if (env.getClientAuthId() == null) {
            env.setClientAuthName(null);
            return;
        }
        var client = required(clients.selectList(new QueryWrapper<ClientAuthEntity>()
                        .eq("id", env.getClientAuthId()).last("FOR UPDATE")).stream().findFirst().orElse(null),
                "采集端凭证不存在");
        boolean retained = previous != null && Objects.equals(previous.getClientAuthId(), client.getId());
        if (!retained && (!"AUTHORIZED".equals(client.getStatus()) || expired(client.getExpireTime()))) {
            throw invalid("只能新绑定已授权且未过期的采集端");
        }
        env.setClientAuthName(client.getName());
    }

    private static boolean expired(Date expiry) {
        return expiry != null && !expiry.after(new Date());
    }

    private static void clear(JobEnvConfig env) {
        clearRule(env);
        clearKey(env);
        env.setClientAuthName(null);
    }

    private static void clearRule(JobEnvConfig env) {
        env.setProtocolRuleName(null);
        env.setProtocolVersion(null);
        env.setProtocolRuleApplied(null);
    }

    private static void clearKey(JobEnvConfig env) {
        env.setEncryptionKeyName(null);
        env.setEncryptionKeyVersion(null);
        env.setEncryptionAlgorithm(null);
        env.setEncryptionScope(null);
        env.setEncryptedFields(null);
    }
}
