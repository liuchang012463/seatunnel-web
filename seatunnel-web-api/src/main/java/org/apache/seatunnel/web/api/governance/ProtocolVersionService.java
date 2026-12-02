package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.core.type.TypeReference;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.ProtocolVersionEntity;
import org.apache.seatunnel.web.dao.repository.ProtocolVersionDao;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolVersionUpsertDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolVersionVerifyDTO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ProtocolVersionVO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ProtocolVersionVerifyVO;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static org.apache.seatunnel.web.api.governance.GovernanceSupport.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class ProtocolVersionService {

    private static final Set<String> MODES = Set.of("STRICT", "BACKWARD_COMPATIBLE", "IGNORE_UNKNOWN_FIELDS");

    private final ProtocolService protocols;
    private final ProtocolVersionDao versions;
    private final ProtocolSampleParser parser;
    private final JdbcTemplate jdbc;

    public List<ProtocolVersionVO> list(Long protocolId) {
        protocols.find(protocolId, false);
        return versions.selectList(new QueryWrapper<ProtocolVersionEntity>()
                .eq("protocol_id", protocolId).orderByDesc("id")).stream().map(this::view).toList();
    }

    @Transactional
    public ProtocolVersionVO create(Long protocolId, ProtocolVersionUpsertDTO request, Integer operator) {
        var protocol = protocols.find(protocolId, true);
        String version = request.version().trim();
        if (!version.matches("[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}")) {
            throw invalid("版本号格式不正确");
        }
        String mode = upper(request.compatMode());
        if (!MODES.contains(mode)) {
            throw invalid("兼容模式不正确");
        }
        var fieldDefinitions = request.fields();
        if (trim(request.samplePayload()) != null) {
            var parsed = parser.parse(request.samplePayload(), null);
            if (fieldDefinitions == null || fieldDefinitions.isEmpty()) {
                fieldDefinitions = parsed.describe();
            }
        }
        List<ProtocolFieldDTO> schema = sanitizeFields(fieldDefinitions);
        boolean first = protocol.getDefaultVersion() == null;
        var row = new ProtocolVersionEntity();
        row.setProtocolId(protocolId);
        row.setVersion(version);
        row.setCompatMode(mode);
        row.setSchemaJson(GovernanceJson.writeList(schema));
        row.setSamplePayload(trim(request.samplePayload()));
        row.setChangeLog(trim(request.changeLog()));
        row.setStatus(first ? "CURRENT" : "COMPATIBLE");
        try {
            versions.insert(row);
        } catch (DuplicateKeyException ignored) {
            throw conflict("协议版本已存在");
        }
        if (first) {
            protocols.setDefaultVersion(protocol, version);
        }
        log.info("引接协议版本新增: protocolId={}, versionId={}, operator={}", protocolId, row.getId(), operator);
        return view(row);
    }

    @Transactional
    public void setDefault(Long protocolId, Long id, Integer operator) {
        var protocol = protocols.find(protocolId, true);
        var selected = findById(protocolId, id);
        if ("DEPRECATED".equals(selected.getStatus())) {
            throw conflict("已废弃版本不能设为默认");
        }
        if (selected.getVersion().equals(protocol.getDefaultVersion())) {
            return;
        }
        if (protocol.getDefaultVersion() != null) {
            var previous = find(protocolId, protocol.getDefaultVersion());
            previous.setStatus("COMPATIBLE");
            versions.updateById(previous);
        }
        selected.setStatus("CURRENT");
        versions.updateById(selected);
        protocols.setDefaultVersion(protocol, selected.getVersion());
        log.info("引接协议默认版本更新: protocolId={}, versionId={}, operator={}", protocolId, id, operator);
    }

    @Transactional
    public void deprecate(Long protocolId, Long id, Integer operator) {
        var protocol = protocols.find(protocolId, true);
        var row = findById(protocolId, id);
        if (row.getVersion().equals(protocol.getDefaultVersion())) {
            throw conflict("请先将其他版本设为默认");
        }
        row.setStatus("DEPRECATED");
        versions.updateById(row);
        log.info("引接协议版本废弃: protocolId={}, versionId={}, operator={}", protocolId, id, operator);
    }

    public ProtocolVersionVerifyVO verify(Long protocolId, ProtocolVersionVerifyDTO request) {
        try {
            var version = find(protocolId, request.version());
            var actual = parser.parse(request.samplePayload(), null);
            var errors = new ArrayList<String>();
            var expected = schema(version);
            for (var field : expected) {
                if (!actual.fields().containsKey(field.fieldName())) {
                    errors.add("缺少字段：" + field.fieldName());
                } else {
                    String actualType = ProtocolSampleParser.type(actual.fields().get(field.fieldName()));
                    if (!field.dataType().equals(actualType) && !("BACKWARD_COMPATIBLE".equals(version.getCompatMode())
                            && ("NULL".equals(actualType) || "DECIMAL".equals(field.dataType()) && "BIGINT".equals(actualType)))) {
                        errors.add("字段类型不匹配：" + field.fieldName() + "，期望 " + field.dataType());
                    }
                }
            }
            if (!expected.isEmpty() && "STRICT".equals(version.getCompatMode())) {
                var names = new HashSet<>(expected.stream().map(ProtocolFieldDTO::fieldName).toList());
                actual.fields().keySet().stream().filter(field -> !names.contains(field))
                        .forEach(field -> errors.add("未知字段：" + field));
            }
            return new ProtocolVersionVerifyVO(errors.isEmpty(), version.getVersion(), actual.describe(), errors);
        } catch (ServiceException exception) {
            return new ProtocolVersionVerifyVO(false, request.version(), List.of(), List.of(exception.getMessage()));
        }
    }

    ProtocolVersionEntity find(Long protocolId, String version) {
        return required(versions.selectList(new QueryWrapper<ProtocolVersionEntity>()
                        .eq("protocol_id", protocolId).eq("version", version).last("LIMIT 1"))
                .stream().findFirst().orElse(null), "未登记该协议版本：" + version);
    }

    private ProtocolVersionEntity findById(Long protocolId, Long id) {
        return required(versions.selectList(new QueryWrapper<ProtocolVersionEntity>()
                .eq("protocol_id", protocolId).eq("id", id)).stream().findFirst().orElse(null), "协议版本不存在");
    }

    private ProtocolVersionVO view(ProtocolVersionEntity row) {
        Long count = jdbc.queryForObject("""
                SELECT COUNT(*) FROM t_seatunnel_web_job_governance_ref ref
                JOIN t_seatunnel_web_protocol_rule rule ON rule.id = ref.protocol_rule_id
                WHERE rule.deleted = 0 AND ((rule.source_protocol_id = ? AND rule.source_version = ?)
                    OR (rule.target_protocol_id = ? AND rule.target_version = ?))
                """, Long.class, row.getProtocolId(), row.getVersion(), row.getProtocolId(), row.getVersion());
        return new ProtocolVersionVO(row.getId(), row.getProtocolId(), row.getVersion(), row.getCompatMode(),
                schema(row), row.getSamplePayload(), row.getChangeLog(), row.getStatus(), count == null ? 0L : count);
    }

    private static List<ProtocolFieldDTO> schema(ProtocolVersionEntity row) {
        return GovernanceJson.readList(row.getSchemaJson(), new TypeReference<List<ProtocolFieldDTO>>() { });
    }

    private static List<ProtocolFieldDTO> sanitizeFields(List<ProtocolFieldDTO> fields) {
        if (fields == null) {
            return List.of();
        }
        if (fields.size() > 128) {
            throw invalid("协议结构最多定义 128 个字段");
        }
        Set<String> names = new HashSet<>();
        return fields.stream().map(field -> {
            if (field == null || trim(field.fieldName()) == null || field.fieldName().length() > 256
                    || trim(field.dataType()) == null || field.dataType().length() > 32 || !names.add(field.fieldName())) {
                throw invalid("字段定义不完整或重复");
            }
            return new ProtocolFieldDTO(field.fieldName(), trim(field.jsonPath()), upper(field.dataType()),
                    null, trim(field.comment()));
        }).toList();
    }
}
