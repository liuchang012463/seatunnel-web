package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.fasterxml.jackson.core.type.TypeReference;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.api.service.ConnectorParamMetaService;
import org.apache.seatunnel.web.dao.entity.ProtocolEntity;
import org.apache.seatunnel.web.dao.entity.ProtocolRuleEntity;
import org.apache.seatunnel.web.dao.entity.ProtocolVersionEntity;
import org.apache.seatunnel.web.dao.entity.SecurityKeyEntity;
import org.apache.seatunnel.web.dao.repository.ProtocolDao;
import org.apache.seatunnel.web.dao.repository.ProtocolRuleDao;
import org.apache.seatunnel.web.dao.repository.ProtocolVersionDao;
import org.apache.seatunnel.web.dao.repository.SecurityKeyDao;
import org.apache.seatunnel.web.spi.bean.dto.governance.GovernancePageDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolUpsertDTO;
import org.apache.seatunnel.web.spi.bean.vo.ConnectorParamMetaVO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ProtocolMatrixCellVO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ProtocolVO;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.apache.seatunnel.web.api.governance.GovernanceSupport.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class ProtocolService {

    private static final Set<String> FILE_ONLY = Set.of("FTP", "SFTP", "S3");
    private static final Set<String> STREAM_SOURCES = Set.of("MYSQL-CDC", "POSTGRESQL-CDC", "ELASTICSEARCH", "KAFKA", "HTTP");
    private static final Set<String> BATCH_ONLY_FILE_CODES = Set.of("H2", "WEB_UPLOAD", "FILE_RESOURCE", "LOCAL_FILE");

    private final ProtocolDao protocols;
    private final ProtocolVersionDao versions;
    private final ProtocolRuleDao rules;
    private final SecurityKeyDao keys;
    private final GovernanceInventory inventory;
    private final ConnectorParamMetaService parameters;
    private final JdbcTemplate jdbc;

    public IPage<ProtocolVO> pageProtocols(GovernancePageDTO query) {
        String keyword = trim(query.getKeyword());
        String category = trim(query.getCategory());
        var rows = protocols.selectPage(page(query), new QueryWrapper<ProtocolEntity>()
                .and(keyword != null, clause -> clause.like("name", keyword).or().like("code", keyword))
                .eq(category != null, "category", category)
                .eq(query.getEnabled() != null, "enabled", query.getEnabled())
                .orderByDesc("built_in").orderByAsc("id"));
        Map<String, Long> counts = inventory.dataSourceCounts();
        Map<String, Long> tasks = inventory.taskCounts();
        return convert(rows, row -> view(row, counts, tasks, false));
    }

    public List<ProtocolVO> options() {
        return protocols.selectList(new QueryWrapper<ProtocolEntity>().orderByDesc("built_in").orderByAsc("id"))
                .stream().map(row -> view(row, Map.of(), Map.of(), false)).toList();
    }

    public ProtocolVO get(Long id) {
        return view(find(id, false), inventory.dataSourceCounts(), inventory.taskCounts(), true);
    }

    public List<ProtocolMatrixCellVO> matrix(String runtime, boolean allTargets) {
        var active = protocols.selectList(new QueryWrapper<ProtocolEntity>().eq("enabled", true).orderByAsc("id"));
        Map<List<Long>, Long> published = new HashMap<>();
        jdbc.query("""
                SELECT source_protocol_id, target_protocol_id, COUNT(*) AS total
                FROM t_seatunnel_web_protocol_rule WHERE deleted = 0 AND status = 'PUBLISHED'
                GROUP BY source_protocol_id, target_protocol_id
                """, row -> {
            published.put(List.of(row.getLong(1), row.getLong(2)), row.getLong(3));
        });
        boolean streaming = "STREAMING".equals(upper(runtime));
        List<ProtocolMatrixCellVO> result = new ArrayList<>();
        for (var source : active) {
            for (var target : active) {
                boolean supported = Boolean.TRUE.equals(source.getBuiltIn()) && Boolean.TRUE.equals(target.getBuiltIn())
                        && Boolean.TRUE.equals(source.getSupportSource()) && Boolean.TRUE.equals(target.getSupportSink())
                        && !FILE_ONLY.contains(source.getCode()) && !FILE_ONLY.contains(target.getCode())
                        && !BATCH_ONLY_FILE_CODES.contains(source.getCode())
                        && (streaming == STREAM_SOURCES.contains(source.getCode())
                            || !streaming && Set.of("KAFKA", "ELASTICSEARCH", "HTTP").contains(source.getCode()))
                        && (allTargets || Set.of("ZEONEDB", "VASTBASE").contains(target.getCode()));
                result.add(new ProtocolMatrixCellVO(source.getId(), target.getId(), supported,
                        published.getOrDefault(List.of(source.getId(), target.getId()), 0L)));
            }
        }
        return result;
    }

    @Transactional
    public ProtocolVO create(ProtocolUpsertDTO request, Integer operator) {
        var protocol = new ProtocolEntity();
        protocol.setCode(code(request.code()));
        protocol.setBuiltIn(false);
        protocol.setEnabled(request.enabled() == null || request.enabled());
        setCustomFields(protocol, request);
        setCommonFields(protocol, request);
        try {
            protocols.insert(protocol);
        } catch (DuplicateKeyException ignored) {
            throw conflict("协议编码已存在");
        }
        log.info("引接协议新增: id={}, operator={}", protocol.getId(), operator);
        return view(protocol, Map.of(), Map.of(), false);
    }

    @Transactional
    public ProtocolVO update(Long id, ProtocolUpsertDTO request, Integer operator) {
        var protocol = find(id, true);
        if (!protocol.getCode().equals(code(request.code()))) {
            throw invalid("协议编码创建后不可修改");
        }
        if (!Boolean.TRUE.equals(protocol.getBuiltIn())) {
            setCustomFields(protocol, request);
        }
        setCommonFields(protocol, request);
        if (request.enabled() != null) {
            protocol.setEnabled(request.enabled());
        }
        protocols.updateById(protocol);
        log.info("引接协议更新: id={}, operator={}", id, operator);
        return view(protocol, Map.of(), Map.of(), false);
    }

    @Transactional
    public void setEnabled(Long id, boolean enabled, Integer operator) {
        var protocol = find(id, true);
        protocol.setEnabled(enabled);
        protocols.updateById(protocol);
        log.info("引接协议状态更新: id={}, enabled={}, operator={}", id, enabled, operator);
    }

    @Transactional
    public void delete(Long id, Integer operator) {
        var row = find(id, true);
        if (Boolean.TRUE.equals(row.getBuiltIn())) {
            throw conflict("内置协议不可删除");
        }
        var linked = rules.selectList(new QueryWrapper<ProtocolRuleEntity>().select("id")
                .and(clause -> clause.eq("source_protocol_id", id).or().eq("target_protocol_id", id))
                .last("LIMIT 1"));
        if (!linked.isEmpty()) {
            throw conflict("协议仍被转换规则引用，请先解除引用");
        }
        if (!versions.selectList(new QueryWrapper<ProtocolVersionEntity>().select("id")
                .eq("protocol_id", id).last("LIMIT 1")).isEmpty()) {
            throw conflict("协议仍有版本记录，可停用协议");
        }
        protocols.deleteById(id);
        log.info("引接协议删除: id={}, operator={}", id, operator);
    }

    ProtocolEntity find(Long id, boolean lock) {
        return required(protocols.selectList(new QueryWrapper<ProtocolEntity>()
                .eq("id", id).last(lock ? "FOR UPDATE" : "")).stream().findFirst().orElse(null), "协议不存在");
    }

    void setDefaultVersion(ProtocolEntity protocol, String version) {
        protocol.setDefaultVersion(version);
        protocols.updateById(protocol);
    }

    private void setCommonFields(ProtocolEntity protocol, ProtocolUpsertDTO request) {
        if (request.defaultSecurityKeyId() != null) {
            required(keys.selectList(new QueryWrapper<SecurityKeyEntity>()
                    .eq("id", request.defaultSecurityKeyId()).last("FOR UPDATE")).stream().findFirst().orElse(null),
                    "推荐密钥不存在");
        }
        protocol.setDefaultSecurityKeyId(request.defaultSecurityKeyId());
        protocol.setRemark(trim(request.remark()));
    }

    private static void setCustomFields(ProtocolEntity protocol, ProtocolUpsertDTO request) {
        protocol.setName(request.name().trim());
        protocol.setCategory(upper(request.category()));
        protocol.setConnectorName(trim(request.connectorName()));
        protocol.setDbType(trim(upper(request.dbType())));
        protocol.setTransportType(upper(request.transportType()));
        protocol.setSupportSource(Boolean.TRUE.equals(request.supportSource()));
        protocol.setSupportSink(Boolean.TRUE.equals(request.supportSink()));
        protocol.setParamsJson(request.parameters() == null ? null
                : org.apache.seatunnel.web.common.utils.JSONUtils.toJsonString(request.parameters()));
    }

    private ProtocolVO view(ProtocolEntity row, Map<String, Long> sources, Map<String, Long> tasks, boolean detail) {
        Map<String, Object> config = row.getParamsJson() == null ? Map.of()
                : org.apache.seatunnel.web.common.utils.JSONUtils.parseObject(
                        row.getParamsJson(), new TypeReference<Map<String, Object>>() { });
        List<String> types = dataSourceTypes(row, config);
        List<ConnectorParamMetaVO> meta = List.of();
        if (detail && row.getConnectorName() != null) {
            meta = FILE_ONLY.contains(row.getCode()) ? types.stream()
                    .flatMap(type -> parameters.list(row.getConnectorName(), type).stream()).toList()
                    : parameters.list(row.getConnectorName(), "connector");
        }
        return new ProtocolVO(row.getId(), row.getCode(), row.getName(), row.getCategory(),
                row.getConnectorName(), row.getDbType(), types, row.getTransportType(),
                Boolean.TRUE.equals(row.getSupportSource()), Boolean.TRUE.equals(row.getSupportSink()),
                row.getDefaultVersion(), row.getDefaultSecurityKeyId(), Boolean.TRUE.equals(row.getBuiltIn()),
                Boolean.TRUE.equals(row.getEnabled()), config, row.getRemark(),
                types.stream().mapToLong(type -> sources.getOrDefault(type, 0L)).sum(),
                tasks.getOrDefault(row.getCode(), 0L), meta);
    }

    private static List<String> dataSourceTypes(ProtocolEntity row, Map<String, Object> config) {
        if (config != null && config.get("dataSourceTypes") instanceof List<?> configured) {
            return configured.stream().filter(String.class::isInstance).map(String.class::cast)
                    .map(GovernanceSupport::upper).filter(type -> !type.isBlank()).distinct().toList();
        }
        return row.getDbType() == null ? List.of() : List.of(row.getDbType());
    }

    private static String code(String input) {
        String value = upper(input);
        if (!value.matches("[A-Z0-9_-]{1,64}")) {
            throw invalid("协议编码仅支持字母、数字、下划线和连字符");
        }
        return value;
    }
}
