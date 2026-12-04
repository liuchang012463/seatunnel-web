package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.fasterxml.jackson.core.type.TypeReference;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.common.utils.JSONUtils;
import org.apache.seatunnel.web.dao.entity.ProtocolEntity;
import org.apache.seatunnel.web.dao.entity.ConnectorParamMetaEntity;
import org.apache.seatunnel.web.dao.repository.ProtocolDao;
import org.apache.seatunnel.web.dao.repository.ConnectorParamMetaDao;
import org.apache.seatunnel.web.spi.bean.dto.governance.GovernancePageDTO;
import org.apache.seatunnel.web.spi.bean.vo.ConnectorParamMetaVO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ProtocolVO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ProtocolMatrixCellVO;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import java.util.*;
import java.util.stream.Collectors;
import static org.apache.seatunnel.web.api.governance.GovernanceSupport.*;

/** 平台内置连接器的只读能力目录。 */
@Service
@RequiredArgsConstructor
public class ProtocolService {
    private final ProtocolDao protocols;
    private final GovernanceInventory inventory;
    private final ConnectorParamMetaDao parameters;

    public IPage<ProtocolVO> pageProtocols(GovernancePageDTO query) {
        String keyword = trim(query.getKeyword()), category = trim(query.getCategory());
        var rows = protocols.selectPage(page(query), new QueryWrapper<ProtocolEntity>().eq("built_in", true)
                .and(keyword != null, q -> q.like("name", keyword).or().like("code", keyword))
                .eq(category != null, "category", category).orderByAsc("id"));
        var sources = inventory.dataSourceCounts(); var tasks = inventory.taskCounts();
        return convert(rows, row -> view(row, sources, tasks));
    }
    public List<ProtocolVO> options() {
        var sources = inventory.dataSourceCounts(); var tasks = inventory.taskCounts();
        return builtInProtocols().stream().map(row -> view(row, sources, tasks)).toList();
    }
    public record Catalog(List<ProtocolVO> protocols, long dataSourceCount, long batch, long streaming, long edge,
                          List<ProtocolComponentManuals.Component> components) {}

    public Catalog catalog() {
        var rows = builtInProtocols();
        var codes = rows.stream().map(ProtocolEntity::getCode).collect(Collectors.toSet());
        var sources = inventory.dataSourceCounts();
        var tasks = inventory.taskInventory(codes);
        return new Catalog(rows.stream().map(row -> view(row, sources, tasks.byProtocol())).toList(),
                sources.values().stream().mapToLong(Long::longValue).sum(),
                tasks.batch(), tasks.streaming(), tasks.edge(), ProtocolComponentManuals.components());
    }
    private List<ProtocolEntity> builtInProtocols() {
        return protocols.selectList(new QueryWrapper<ProtocolEntity>().eq("built_in", true).orderByAsc("id"));
    }
    public ProtocolVO get(Long id) { return view(find(id), inventory.dataSourceCounts(), inventory.taskCounts()); }
    private ProtocolEntity find(Long id) {
        return required(protocols.selectList(new QueryWrapper<ProtocolEntity>().eq("id", id).eq("built_in", true))
                .stream().findFirst().orElse(null), "内置协议不存在");
    }
    public List<ProtocolMatrixCellVO> matrix(String runtime, boolean allTargets) {
        var rows = options(); var result = new ArrayList<ProtocolMatrixCellVO>();
        for (var source : rows) { for (var target : rows) {
            boolean sourceMode = modes(source.code()).contains("STREAMING".equals(upper(runtime)) ? "实时" : "批量");
            result.add(new ProtocolMatrixCellVO(source.id(), target.id(), source.supportSource() && target.supportSink()
                    && sourceMode && (allTargets || Set.of("ZEONEDB", "VASTBASE").contains(target.code())), 0));
        } }
        return result;
    }
    public record Document(String direction, List<ConnectorParamMetaVO> parameters, String hoconExample) {}
    public Document params(Long id, String direction) {
        var protocol = get(id); String role = upper(direction);
        if (!Set.of("SOURCE", "SINK").contains(role)) { throw invalid("方向必须是 SOURCE 或 SINK"); }
        if ("SOURCE".equals(role) ? !protocol.supportSource() : !protocol.supportSink()) {
            throw invalid("此协议仅支持作为来源");
        }
        // 兼容历史 type 与角色大小写；向导 param_name 保持原样，文档仅投影真实键。
        var rows = parameters.selectList(new QueryWrapper<ConnectorParamMetaEntity>()
                .apply("LOWER(connector_name) = {0}", protocol.connectorName().toLowerCase(Locale.ROOT))
                .apply("UPPER(connector_type) = {0}", role)
                .and(q -> q.apply("LOWER(type) = 'connector'")
                        .or().in("type", protocol.dataSourceTypes()).or().in("type", protocol.dataSourceTypes().stream()
                                .map(t -> t.toLowerCase(Locale.ROOT)).toList()))
                .orderByDesc("required_flag").orderByAsc("id"));
        var distinct = new LinkedHashMap<String, ConnectorParamMetaVO>();
        for (var row : rows) {
            var vo = new ConnectorParamMetaVO(); BeanUtils.copyProperties(row, vo);
            vo.setParamName(trim(row.getHoconParamName()) == null ? row.getParamName() : row.getHoconParamName());
            if (!"common-options".equals(vo.getParamName())) { distinct.putIfAbsent(vo.getParamName(), vo); }
        }
        return new Document(role, List.copyOf(distinct.values()),
                String.valueOf(((Map<?,?>)protocol.parameters()).get("SOURCE".equals(role) ? "sourceHoconExample" : "sinkHoconExample")));
    }
    private static List<String> modes(String code) {
        if (Set.of("MYSQL-CDC", "POSTGRESQL-CDC", "EDGESOCKET").contains(code)) { return List.of("实时"); }
        if (Set.of("FTP", "SFTP", "S3").contains(code)) { return List.of("批量", "文件同步"); }
        return List.of("批量", "实时");
    }
    private ProtocolVO view(ProtocolEntity row, Map<String, Long> sources, Map<String, Long> tasks) {
        Map<String, Object> config = row.getParamsJson() == null ? new HashMap<>() : new HashMap<>(JSONUtils.parseObject(
                row.getParamsJson(), new TypeReference<Map<String, Object>>() {}));
        List<String> types = "S3".equals(row.getCode()) ? List.of("MINIO", "S3") : List.of(row.getDbType());
        config.put("supportedModes", modes(row.getCode()));
        return new ProtocolVO(row.getId(), row.getCode(), row.getName(), row.getCategory(), row.getConnectorName(),
                row.getDbType(), types, row.getTransportType(), Boolean.TRUE.equals(row.getSupportSource()),
                Boolean.TRUE.equals(row.getSupportSink()), "3.0.0", null, true, true, config, row.getRemark(),
                types.stream().mapToLong(t -> sources.getOrDefault(t, 0L)).sum(), tasks.getOrDefault(row.getCode(), 0L), List.of());
    }
}
