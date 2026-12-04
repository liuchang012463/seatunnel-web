package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.typesafe.config.ConfigFactory;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.dao.entity.EdgeAgentConfigEntity;
import org.apache.seatunnel.web.dao.repository.EdgeAgentConfigDao;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao;
import org.springframework.beans.BeanUtils;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import static org.apache.seatunnel.web.api.governance.GovernanceSupport.*;

@Service
@Profile("mysql")
@RequiredArgsConstructor
@Slf4j
public class EdgeAgentConfigService {
    private final EdgeAgentConfigDao configs;
    private final JobGovernanceRefDao references;
    private final CloudEdgeTaskService tasks;
    private final CurrentUserProvider users;
    private final ClientAuthService credentials;
    private final ObjectMapper mapper;
    private final EdgeAgentYamlRenderer renderer;

    public List<EdgeAgentConfigEntity> list() {
        users.requireCurrentUser();
        return configs.selectList(new QueryWrapper<EdgeAgentConfigEntity>().orderByDesc("id")).stream().map(this::inherit).toList();
    }
    EdgeAgentConfigEntity get(Long id) {
        return required(configs.selectList(new QueryWrapper<EdgeAgentConfigEntity>().eq("id",id)).stream().findFirst().orElse(null),"边缘配置不存在");
    }
    private EdgeAgentConfigEntity lock(Long id) {
        return required(configs.selectList(new QueryWrapper<EdgeAgentConfigEntity>().eq("id",id).last("FOR UPDATE"))
                .stream().findFirst().orElse(null),"边缘配置不存在");
    }
    /** 继承任务的实际覆盖密钥，不能退回凭证默认密钥。读预览/下载时重新投影最新关联值。 */
    EdgeAgentConfigEntity inherit(EdgeAgentConfigEntity row) {
        if(!Boolean.TRUE.equals(row.getManualConnection())) {
            var task=tasks.get(required(row.getCloudEdgeTaskId(),"请选择关联云边任务"));
            row.setEndpoint(task.getEndpoint()); row.setClientAuthId(task.getClientAuthId());
            row.setEncryptionKeyId(task.getEncryptionKeyId()); row.setPacketMode(task.getPacketMode());
        }
        return row;
    }
    @Transactional public EdgeAgentConfigEntity save(Long id,EdgeAgentConfigEntity input) {
        users.requireCurrentUser();
        var row = new EdgeAgentConfigEntity();
        EdgeAgentConfigEntity previous = id == null ? null : lock(id);
        if (previous != null) { tasks.owner(previous.getCreateUserId()); BeanUtils.copyProperties(previous, row); }
        BeanUtils.copyProperties(input,row,"id","deleted","createUserId","createTime","updateTime");
        normalize(row);
        boolean connectionChanged = previous == null || !sameConnection(previous, row);
        if (connectionChanged && id != null && !tasks.boundTasks(id).isEmpty()) {
            throw conflict("边缘配置已用于云边任务，请先解除任务关联再修改接入参数");
        }
        if (connectionChanged && row.getClientId() != null && tasks.portInUse(row.getClientId(), row.getPort())) {
            throw conflict("该集群监听端口已被云边任务使用");
        }
        if (!Boolean.TRUE.equals(row.getManualConnection())) { tasks.owner(tasks.get(row.getCloudEdgeTaskId()).getCreateUserId()); }
        credentials.transportToken(row.getClientAuthId());
        if(row.getEncryptionKeyId()!=null) { credentials.requireTransportKey(row.getEncryptionKeyId()); }
        try {
            if (id == null) { row.setCreateUserId(users.getCurrentUserId()); configs.insert(row); }
            else { configs.updateById(row); }
        } catch (DuplicateKeyException ex) {
            throw conflict("该集群监听端口已被其他边缘配置保留");
        }
        tasks.syncRef("EDGE_AGENT",row.getId(),row.getClientAuthId(),row.getEncryptionKeyId());
        log.info("边缘配置保存: id={}, clientId={}, port={}, cloudTaskId={}, operator={}",
                row.getId(),row.getClientId(),row.getPort(),row.getCloudEdgeTaskId(),users.getCurrentUserId());
        return row;
    }
    private static boolean sameConnection(EdgeAgentConfigEntity before, EdgeAgentConfigEntity after) {
        return Objects.equals(before.getClientId(), after.getClientId())
                && Objects.equals(before.getPort(), after.getPort())
                && Objects.equals(before.getEndpoint(), after.getEndpoint())
                && Objects.equals(before.getClientAuthId(), after.getClientAuthId())
                && Objects.equals(before.getEncryptionKeyId(), after.getEncryptionKeyId())
                && Objects.equals(before.getPacketMode(), after.getPacketMode());
    }
    private void normalize(EdgeAgentConfigEntity row) {
        if(trim(row.getName())==null || row.getName().length()>128) { throw invalid("请输入不超过 128 字的边缘配置名称"); }
        if (row.getClientId() != null) {
            tasks.clusterInfo(row.getClientId());
            if (row.getPort() == null || row.getPort() < 1 || row.getPort() > 65535) { throw invalid("监听端口必须在 1–65535 之间"); }
            row.setManualConnection(true);
        } else {
            row.setPort(null);
        }
        row.setManualConnection(Boolean.TRUE.equals(row.getManualConnection()));
        if(row.getManualConnection()) { row.setCloudEdgeTaskId(null); }
        inherit(row); CloudEdgeTaskService.validateEndpoint(row.getEndpoint());
        if(row.getClientAuthId()==null) { throw invalid("请选择采集端凭证"); }
        row.setPacketMode(row.getPacketMode()==null?"PACKET":row.getPacketMode());
        CloudEdgeTaskService.validateSecurity(row.getPacketMode(),row.getEncryptionKeyId());
        row.setDeliveryGuarantee(row.getDeliveryGuarantee()==null?"BEST_EFFORT":row.getDeliveryGuarantee());
        row.setReadFromBeginning(Boolean.TRUE.equals(row.getReadFromBeginning()));
        if(!Set.of("BEST_EFFORT","NON").contains(row.getDeliveryGuarantee())) { throw invalid("离线缓存模式无效"); }
        row.setAgentId(trim(row.getAgentId())==null?"agent-"+UUID.randomUUID():row.getAgentId());
        row.setInputId(trim(row.getInputId())==null?"input-"+UUID.randomUUID():row.getInputId());
        if(row.getAgentId().length()>128 || row.getInputId().length()>128) { throw invalid("Agent / Input 标识过长"); }
        row.setWalSqlitePath(trim(row.getWalSqlitePath())==null?"data/wal.db":row.getWalSqlitePath());
        if(row.getWalSqlitePath().length()>512) { throw invalid("WAL 路径过长"); }
        paths(row);
        if(trim(row.getRetryOptionsJson())!=null) {
            var retry=ConfigFactory.parseString(row.getRetryOptionsJson());
            if(!Set.of("max-attempts","backoff-ms","backoff-max-ms").containsAll(retry.root().keySet())) { throw invalid("包含不支持的重试参数"); }
            retry.root().keySet().forEach(key -> { if(retry.getDouble(key)<=0) { throw invalid("重试参数必须大于零"); } });
        }
    }
    List<String> paths(EdgeAgentConfigEntity row) {
        try {
            List<String> paths=mapper.readValue(row.getInputPathsJson(),new TypeReference<List<String>>() {});
            if(paths==null || paths.isEmpty() || paths.size()>128 || paths.stream().anyMatch(p -> p==null || p.isBlank() || p.length()>2048 || p.indexOf('\0')>=0)) { throw invalid("请填写 1–128 个有效采集路径"); }
            return paths;
        } catch(com.fasterxml.jackson.core.JsonProcessingException|IllegalArgumentException ex) { throw invalid("采集路径格式无效"); }
    }
    public String preview(EdgeAgentConfigEntity input) {
        users.requireCurrentUser(); normalize(input);
        return renderer.render(input,"******",input.getEncryptionKeyId()==null?null:"******",paths(input));
    }
    public String preview(Long id) { users.requireCurrentUser(); var row=inherit(get(id)); return renderer.render(row,"******",row.getEncryptionKeyId()==null?null:"******",paths(row)); }
    public CloudEdgeTaskService.ConnectionObservation observeConnection(Long id) {
        var row = get(id);
        tasks.owner(row.getCreateUserId());
        inherit(row);
        return tasks.observeConnection(row);
    }
    private EdgeAgentConfigEntity requireDownloadAccess(Long id) {
        var row=get(id);
        tasks.owner(row.getCreateUserId());
        return inherit(row);
    }
    void checkDownload(Long id) {
        var row=requireDownloadAccess(id);
        credentials.transportToken(row.getClientAuthId());
        if (row.getEncryptionKeyId()!=null) { credentials.requireTransportKey(row.getEncryptionKeyId()); }
        paths(row);
    }
    String download(Long id) {
        var row=requireDownloadAccess(id);
        String yaml=renderer.render(row,credentials.transportToken(row.getClientAuthId()),
                row.getEncryptionKeyId()==null?null:credentials.transportSecret(row.getEncryptionKeyId()),paths(row));
        log.info("边缘明文部署配置下载: id={}, operator={}",id,users.getCurrentUserId());
        return yaml;
    }
    @Transactional public EdgeAgentConfigEntity copy(Long id) {
        users.requireCurrentUser(); var row=inherit(get(id)); tasks.owner(row.getCreateUserId());
        if (row.getClientId() != null) { throw conflict("请新建边缘配置并选择独立监听端口"); }
        row.setId(null); row.setName(row.getName().substring(0,Math.min(row.getName().length(),120))+"-副本");
        row.setAgentId(null); row.setInputId(null); return save(null,row);
    }
    @Transactional public void delete(Long id) {
        var row=lock(id); tasks.owner(row.getCreateUserId());
        if (!tasks.boundTasks(id).isEmpty()) { throw conflict("请先解除云边任务关联"); }
        configs.deleteById(id); references.deleteByJob("EDGE_AGENT",id);
    }
}
