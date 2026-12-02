package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.fasterxml.jackson.core.type.TypeReference;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.common.utils.JSONUtils;
import org.apache.seatunnel.web.dao.entity.ProtocolEntity;
import org.apache.seatunnel.web.dao.entity.ProtocolRuleEntity;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao.ReferenceType;
import org.apache.seatunnel.web.dao.repository.ProtocolRuleDao;
import org.apache.seatunnel.web.spi.bean.dto.governance.GovernancePageDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolConvertPreviewDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldMappingDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolRuleUpsertDTO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ProtocolConvertPreviewVO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ProtocolRuleVO;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.apache.seatunnel.web.api.governance.GovernanceSupport.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class ProtocolRuleService {

    private static final Set<String> FORMATS = Set.of("AUTO", "ROW", "JSON", "XML", "CSV", "KV", "TEXT");

    private final ProtocolRuleDao rules;
    private final ProtocolService protocols;
    private final ProtocolVersionService versions;
    private final GovernanceReferences references;
    private final ProtocolSampleParser parser;

    public IPage<ProtocolRuleVO> pageRules(GovernancePageDTO query) {
        String keyword = trim(query.getKeyword());
        String status = trim(query.getStatus());
        var wrapper = new QueryWrapper<ProtocolRuleEntity>()
                .and(keyword != null, clause -> clause.like("name", keyword).or().like("code", keyword))
                .eq(status != null, "status", status)
                .eq(query.getSourceProtocolId() != null, "source_protocol_id", query.getSourceProtocolId())
                .eq(query.getTargetProtocolId() != null, "target_protocol_id", query.getTargetProtocolId())
                .orderByDesc("update_time", "id");
        return convert(rules.selectPage(page(query), wrapper), row -> view(row, true, false));
    }

    public List<ProtocolRuleVO> options(Set<String> source, Set<String> target) {
        if (source.isEmpty() || target.isEmpty()) {
            return List.of();
        }
        var protocolRows = protocols.options();
        var sources = protocolRows.stream().filter(row -> row.enabled() && row.builtIn()
                        && row.supportSource() && source.contains(row.code()))
                .map(row -> row.id()).toList();
        var targets = protocolRows.stream().filter(row -> row.enabled() && row.builtIn()
                        && row.supportSink() && target.contains(row.code()))
                .map(row -> row.id()).toList();
        if (sources.isEmpty() || targets.isEmpty()) {
            return List.of();
        }
        return rules.selectList(new QueryWrapper<ProtocolRuleEntity>().eq("status", "PUBLISHED")
                        .in("source_protocol_id", sources).in("target_protocol_id", targets).orderByDesc("id"))
                .stream().filter(this::activeVersions).map(row -> view(row, false, true)).toList();
    }

    public List<ProtocolRuleVO> versionOptions(Long sourceProtocolId, String sourceVersion) {
        String version = trim(sourceVersion);
        if (version == null) {
            return List.of();
        }
        // 版本验证也用于发布前试跑草稿和复验旧规则，不使用任务下拉的已发布规则过滤条件。
        return rules.selectList(new QueryWrapper<ProtocolRuleEntity>()
                        .eq("source_protocol_id", sourceProtocolId).eq("source_version", version)
                        .orderByDesc("update_time", "id"))
                .stream().map(row -> view(row, false, false))
                .filter(rule -> rule.fieldMappings().stream().anyMatch(mapping -> !Boolean.FALSE.equals(mapping.enabled())))
                .toList();
    }

    public ProtocolRuleVO get(Long id) {
        return view(find(id, false), true, false);
    }

    public ProtocolConvertPreviewVO preview(ProtocolConvertPreviewDTO request) {
        String sourceFormat = format(request.sourceFormat());
        format(request.targetFormat());
        var source = parser.parse(request.samplePayload(), sourceFormat);
        var fields = ProtocolMappings.validate(request.fieldMappings());
        return new ProtocolConvertPreviewVO(source.fields(), ProtocolMappings.apply(source.fields(), fields), List.of());
    }

    @Transactional
    public ProtocolRuleVO create(ProtocolRuleUpsertDTO request, Integer operator) {
        var row = new ProtocolRuleEntity();
        String code = upper(request.code());
        if (!code.matches("[A-Z0-9_-]{1,64}")) {
            throw invalid("规则编码仅支持字母、数字、下划线和连字符");
        }
        row.setCode(code);
        row.setStatus("DRAFT");
        setContent(row, request);
        insert(row);
        log.info("引接协议规则新增: id={}, operator={}", row.getId(), operator);
        return view(row, true, false);
    }

    @Transactional
    public ProtocolRuleVO update(Long id, ProtocolRuleUpsertDTO request, Integer operator) {
        var row = find(id, true);
        if (!"DRAFT".equals(row.getStatus())) {
            throw conflict("已发布或停用的规则不可覆盖，请复制为新版本");
        }
        if (!row.getCode().equals(upper(request.code()))) {
            throw invalid("规则编码创建后不可修改");
        }
        setContent(row, request);
        rules.updateById(row);
        log.info("引接协议规则更新: id={}, operator={}", id, operator);
        return view(row, true, false);
    }

    @Transactional
    public ProtocolRuleVO copy(Long id, Integer operator) {
        var row = find(id, false);
        var copy = new ProtocolRuleEntity();
        copy.setCode("RULE-" + UUID.randomUUID());
        String name = row.getName();
        copy.setName(name.substring(0, Math.min(name.length(), 122)) + "（副本）");
        copy.setSourceProtocolId(row.getSourceProtocolId());
        copy.setSourceVersion(row.getSourceVersion());
        copy.setTargetProtocolId(row.getTargetProtocolId());
        copy.setTargetVersion(row.getTargetVersion());
        copy.setSourceFormat(row.getSourceFormat());
        copy.setTargetFormat(row.getTargetFormat());
        copy.setParseConfigJson(row.getParseConfigJson());
        copy.setFieldMappingsJson(row.getFieldMappingsJson());
        copy.setRemark(row.getRemark());
        copy.setStatus("DRAFT");
        insert(copy);
        log.info("引接协议规则复制: previousId={}, nextId={}, operator={}", id, copy.getId(), operator);
        return view(copy, true, false);
    }

    @Transactional
    public void publish(Long id, Integer operator) {
        var row = find(id, true);
        var source = protocols.find(row.getSourceProtocolId(), false);
        var target = protocols.find(row.getTargetProtocolId(), false);
        if (!Boolean.TRUE.equals(source.getEnabled()) || !Boolean.TRUE.equals(target.getEnabled())) {
            throw conflict("来源和去向协议必须处于启用状态");
        }
        checkDirections(source, target);
        if (!activeVersions(row)) {
            throw conflict("已废弃的协议版本不能用于发布新规则");
        }
        if (ProtocolMappings.validate(readMappings(row)).stream()
                .noneMatch(mapping -> !Boolean.FALSE.equals(mapping.enabled()))) {
            throw invalid("发布至少需要一条启用的字段映射");
        }
        row.setStatus("PUBLISHED");
        rules.updateById(row);
        log.info("引接协议规则发布: id={}, operator={}", id, operator);
    }

    @Transactional
    public void disable(Long id, Integer operator) {
        var row = find(id, true);
        if (!"PUBLISHED".equals(row.getStatus())) {
            throw conflict("只有已发布规则可以停用");
        }
        row.setStatus("DISABLED");
        rules.updateById(row);
        log.info("引接协议规则停用: id={}, operator={}", id, operator);
    }

    @Transactional
    public void delete(Long id, Integer operator) {
        find(id, true);
        references.requireUnused(ReferenceType.PROTOCOL_RULE, id);
        rules.deleteById(id);
        log.info("引接协议规则删除: id={}, operator={}", id, operator);
    }

    ProtocolRuleEntity find(Long id, boolean lock) {
        return required(rules.selectList(new QueryWrapper<ProtocolRuleEntity>()
                .eq("id", id).last(lock ? "FOR UPDATE" : "")).stream().findFirst().orElse(null), "协议规则不存在");
    }

    boolean activeVersions(ProtocolRuleEntity row) {
        return !"DEPRECATED".equals(versions.find(row.getSourceProtocolId(), row.getSourceVersion()).getStatus())
                && !"DEPRECATED".equals(versions.find(row.getTargetProtocolId(), row.getTargetVersion()).getStatus());
    }

    static List<ProtocolFieldMappingDTO> readMappings(ProtocolRuleEntity row) {
        return GovernanceJson.readList(row.getFieldMappingsJson(), new TypeReference<List<ProtocolFieldMappingDTO>>() { });
    }

    private ProtocolRuleVO view(ProtocolRuleEntity row, boolean count, boolean executable) {
        var mappings = readMappings(row);
        return new ProtocolRuleVO(row.getId(), row.getCode(), row.getName(), row.getSourceProtocolId(),
                row.getSourceVersion(), row.getTargetProtocolId(), row.getTargetVersion(), row.getSourceFormat(),
                row.getTargetFormat(), row.getParseConfigJson() == null ? null
                        : JSONUtils.parseObject(row.getParseConfigJson(), Object.class),
                executable ? ProtocolMappings.executable(mappings) : mappings, row.getStatus(), row.getRemark(),
                count ? references.count(ReferenceType.PROTOCOL_RULE, row.getId()) : 0, row.getUpdateTime());
    }

    private void setContent(ProtocolRuleEntity row, ProtocolRuleUpsertDTO request) {
        var source = protocols.find(request.sourceProtocolId(), false);
        var target = protocols.find(request.targetProtocolId(), false);
        checkDirections(source, target);
        versions.find(source.getId(), request.sourceVersion());
        versions.find(target.getId(), request.targetVersion());
        row.setName(request.name().trim());
        row.setSourceProtocolId(source.getId());
        row.setSourceVersion(request.sourceVersion().trim());
        row.setTargetProtocolId(target.getId());
        row.setTargetVersion(request.targetVersion().trim());
        row.setSourceFormat(format(request.sourceFormat()));
        row.setTargetFormat(format(request.targetFormat()));
        row.setParseConfigJson(request.parseConfig() == null ? null : JSONUtils.toJsonString(request.parseConfig()));
        row.setFieldMappingsJson(GovernanceJson.writeList(ProtocolMappings.validate(
                request.fieldMappings() == null ? List.of() : request.fieldMappings())));
        row.setRemark(trim(request.remark()));
    }

    private void insert(ProtocolRuleEntity row) {
        try {
            rules.insert(row);
        } catch (DuplicateKeyException ignored) {
            throw conflict("规则编码已存在");
        }
    }

    private static void checkDirections(ProtocolEntity source, ProtocolEntity target) {
        if (!Boolean.TRUE.equals(source.getSupportSource()) || !Boolean.TRUE.equals(target.getSupportSink())) {
            throw invalid("所选协议不支持该来源或去向");
        }
    }

    private static String format(String value) {
        String format = upper(value);
        if (format.isEmpty()) {
            return "AUTO";
        }
        if (!FORMATS.contains(format)) {
            throw invalid("不支持的样本格式");
        }
        return format;
    }
}
