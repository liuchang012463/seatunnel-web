package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.typesafe.config.ConfigFactory;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.api.log.CloudEdgeLogArchive;
import org.apache.seatunnel.web.api.log.JobLogFileReader;
import org.apache.seatunnel.web.api.log.JobLogErrorPage;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.api.utils.HoconSensitiveMaskUtil;
import org.apache.seatunnel.web.common.enums.UserType;
import org.apache.seatunnel.web.dao.entity.*;
import org.apache.seatunnel.web.dao.repository.*;
import org.apache.seatunnel.web.engine.client.driver.EngineDriverJarPublisher;
import org.apache.seatunnel.web.engine.client.rest.SeaTunnelRestClient;
import org.springframework.beans.BeanUtils;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.apache.seatunnel.web.api.governance.GovernanceSupport.*;

@Service
@Profile("mysql")
@RequiredArgsConstructor
@Slf4j
public class CloudEdgeTaskService {
    private final CloudEdgeTaskDao tasks;
    private final EdgeAgentConfigDao agents;
    private final JobGovernanceRefDao references;
    private final SeaTunnelClientDao clusters;
    private final DataSourceDao sources;
    private final ClientAuthService credentials;
    private final CurrentUserProvider users;
    private final CloudEdgeHoconBuilder builder;
    private final EngineDriverJarPublisher drivers;
    private final SeaTunnelRestClient engine;
    private final CloudEdgeLogArchive logs;
    private final Map<Long,Integer> missingPolls = new java.util.concurrent.ConcurrentHashMap<>();
    private final org.apache.seatunnel.web.api.metrics.fetch.EngineMetricsFetchService metricsFetch;
    private final org.apache.seatunnel.web.api.metrics.streaming.parser.StreamingJobInfoMetricsParser metricsParser;

    public List<CloudEdgeTaskEntity> list(String keyword, String status) {
        users.requireCurrentUser();
        var rows = tasks.selectList(new QueryWrapper<CloudEdgeTaskEntity>()
                .like(trim(keyword)!=null,"name",trim(keyword)).eq(trim(status)!=null,"status",trim(status)).orderByDesc("id"));
        Map<Long,String> names = new HashMap<>();
        for (var row : rows) {
            row.setSinkDatasourceName(names.computeIfAbsent(row.getSinkDatasourceId(), key -> {
                var source = sources.queryById(key); return source == null ? row.getSinkType() : source.getName();
            }));
        }
        return rows;
    }
    public boolean referencesSink(Long datasourceId) {
        return !tasks.selectList(new QueryWrapper<CloudEdgeTaskEntity>()
                .select("id").eq("sink_datasource_id", datasourceId).last("LIMIT 1")).isEmpty();
    }

    CloudEdgeTaskEntity get(Long id) {
        return required(tasks.selectList(new QueryWrapper<CloudEdgeTaskEntity>().eq("id",id)).stream().findFirst().orElse(null),"云边任务不存在");
    }
    void owner(Integer id) {
        var user = users.requireCurrentUser();
        if (user.getUserType()!=UserType.ADMIN_USER && !Objects.equals(users.getCurrentUserId(),id)) {
            throw new org.apache.seatunnel.web.core.exceptions.ServiceException(403,"仅管理员或创建者可操作");
        }
    }
    public int recommendPort(Long clientId) {
        users.requireCurrentUser(); required(clusters.selectById(clientId),"引擎集群不存在");
        var used = new HashSet<>(tasks.selectList(new QueryWrapper<CloudEdgeTaskEntity>().eq("client_id",clientId))
                .stream().map(CloudEdgeTaskEntity::getPort).toList());
        agents.selectList(new QueryWrapper<EdgeAgentConfigEntity>().eq("client_id",clientId))
                .forEach(agent -> used.add(agent.getPort()));
        for(int port=9999;port<=65535;port++) { if(!used.contains(port)) { return port; } }
        throw conflict("没有可用监听端口");
    }
    public Map<String,String> clusterInfo(Long clientId) {
        users.requireCurrentUser(); var cluster=required(clusters.selectById(clientId),"引擎集群不存在");
        return Map.of("deployMode",cluster.getDeployMode()==null?"":cluster.getDeployMode());
    }
    List<CloudEdgeTaskEntity> boundTasks(Long agentId) {
        return tasks.selectList(new QueryWrapper<CloudEdgeTaskEntity>().eq("edge_agent_config_id", agentId));
    }
    boolean portInUse(Long clientId, Integer port) {
        return !tasks.selectList(new QueryWrapper<CloudEdgeTaskEntity>().eq("client_id", clientId).eq("port", port)).isEmpty();
    }

    private void applyAgent(CloudEdgeTaskEntity row, boolean lock) {
        if (row.getEdgeAgentConfigId() == null) { return; }
        var query = new QueryWrapper<EdgeAgentConfigEntity>().eq("id", row.getEdgeAgentConfigId());
        if (lock) { query.last("FOR UPDATE"); }
        var agent = required(agents.selectList(query)
                .stream().findFirst().orElse(null), "边缘配置不存在");
        owner(agent.getCreateUserId());
        row.setClientId(required(agent.getClientId(), "请选择已绑定引擎集群的边缘配置"));
        row.setPort(agent.getPort());
        row.setEndpoint(agent.getEndpoint());
        row.setClientAuthId(agent.getClientAuthId());
        row.setEncryptionKeyId(agent.getEncryptionKeyId());
        row.setPacketMode(agent.getPacketMode());
    }
    @Transactional
    public CloudEdgeTaskEntity save(Long id, CloudEdgeTaskEntity input) {
        users.requireCurrentUser();
        var row = id==null ? new CloudEdgeTaskEntity() : get(id);
        if(id!=null) { owner(row.getCreateUserId()); requireStopped(row); }
        BeanUtils.copyProperties(input,row,"id","deleted","status","engineJobId","createUserId","createTime","updateTime");
        if (id == null) { required(row.getEdgeAgentConfigId(), "请选择边缘接入配置"); }
        validate(row, true);
        builder.build(row,true); // 与实际提交使用相同 Sink 验证与 Doris 任务范围约束。
        if(id==null) { row.setCreateUserId(users.getCurrentUserId()); row.setStatus("CREATED"); tasks.insert(row); }
        else { tasks.updateById(row); }
        syncRef("CLOUD_EDGE",row.getId(),row.getClientAuthId(),row.getEncryptionKeyId());
        for (var agent : agents.selectList(new QueryWrapper<EdgeAgentConfigEntity>().eq("cloud_edge_task_id",row.getId()).eq("manual_connection",false))) {
            agent.setEndpoint(row.getEndpoint()); agent.setClientAuthId(row.getClientAuthId());
            agent.setEncryptionKeyId(row.getEncryptionKeyId()); agent.setPacketMode(row.getPacketMode());
            agents.updateById(agent); syncRef("EDGE_AGENT",agent.getId(),agent.getClientAuthId(),agent.getEncryptionKeyId());
        }
        log.info("云边任务保存: id={}, edgeAgentConfigId={}, clientId={}, port={}, operator={}",
                row.getId(),row.getEdgeAgentConfigId(),row.getClientId(),row.getPort(),users.getCurrentUserId());
        return row;
    }
    private void validate(CloudEdgeTaskEntity row, boolean lockAgent) {
        // 云端始终使用已保存的边缘接入参数，不能被向导请求体覆盖。
        applyAgent(row, lockAgent);
        if(trim(row.getName())==null || row.getName().length()>128) { throw invalid("请输入不超过 128 字的任务名称"); }
        required(clusters.selectById(row.getClientId()),"请选择引擎集群");
        if(row.getPort()==null) { row.setPort(recommendPort(row.getClientId())); }
        validateEndpoint(row.getEndpoint());
        if(row.getPort()<1 || row.getPort()>65535) { throw invalid("监听端口必须在 1–65535 之间"); }
        var existing = tasks.selectList(new QueryWrapper<CloudEdgeTaskEntity>().eq("client_id",row.getClientId()).eq("port",row.getPort()));
        if(existing.stream().anyMatch(t -> !Objects.equals(t.getId(),row.getId()))) { throw conflict("该集群监听端口已被其他云边任务使用"); }
        if (row.getEdgeAgentConfigId() == null && !agents.selectList(new QueryWrapper<EdgeAgentConfigEntity>()
                .eq("client_id", row.getClientId()).eq("port", row.getPort())).isEmpty()) {
            throw conflict("该集群监听端口已被边缘配置保留");
        }
        credentials.transportToken(required(row.getClientAuthId(),"请选择采集端凭证"));
        if(row.getEncryptionKeyId()!=null) { credentials.requireTransportKey(row.getEncryptionKeyId()); }
        row.setPacketMode(row.getPacketMode()==null?"PACKET":row.getPacketMode());
        validateSecurity(row.getPacketMode(),row.getEncryptionKeyId());
        var target = required(sources.queryById(row.getSinkDatasourceId()),"请选择目标数据源");
        if(!Boolean.TRUE.equals(target.getSinkEnabled())) { throw invalid("此数据源未启用目标能力"); }
        row.setSinkType(target.getDbType().name()); row.setSinkDatasourceName(target.getName());
        if(!Set.of("MYSQL","POSTGRE_SQL","JDBC","DAMENG","KINGBASE","VASTBASE","ZEONEDB","ORACLE","DORIS","KAFKA","ELASTICSEARCH").contains(row.getSinkType())) { throw invalid("该数据源暂不支持云边写入"); }
        row.setSyncMode(row.getSyncMode()==null?"INCREMENTAL":row.getSyncMode());
        if(!Set.of("INCREMENTAL","FULL").contains(row.getSyncMode())) { throw invalid("同步模式无效"); }
        row.setPriority(row.getPriority()==null?"MEDIUM":row.getPriority());
        if(!Set.of("HIGH","MEDIUM","LOW").contains(row.getPriority())) { throw invalid("传输优先级无效"); }
        row.setCheckpointInterval(row.getCheckpointInterval()==null?30:row.getCheckpointInterval());
        if(row.getCheckpointInterval()<1 || row.getCheckpointInterval()>86400) { throw invalid("检查点间隔必须在 1–86400 秒之间"); }
        validateOptions(row);
    }
    static void validateEndpoint(String endpoint) {
        if(endpoint==null || endpoint.length()>512 || !endpoint.matches("(?:[a-zA-Z0-9_.-]+|\\[[0-9a-fA-F:]+\\]):[0-9]{1,5}")) { throw invalid("请填写边缘端可达的 host:port 地址"); }
        int port=Integer.parseInt(endpoint.substring(endpoint.lastIndexOf(':')+1));
        if(port<1 || port>65535) { throw invalid("对外地址端口无效"); }
    }
    static void validateSecurity(String mode, Long key) {
        if(!Set.of("RAW","PACKET").contains(mode) || "RAW".equals(mode) && key!=null) { throw invalid("AES-256-GCM 加密需要 PACKET 帧格式"); }
    }
    private static void validateOptions(CloudEdgeTaskEntity row) {
        if(trim(row.getSchemaJson())!=null) {
            var schema=ConfigFactory.parseString(row.getSchemaJson());
            if(!schema.hasPath("fields") || schema.getObject("fields").isEmpty() || schema.getObject("fields").size()>128) { throw invalid("请定义 1–128 个 JSON 字段"); }
            schema.getObject("fields").forEach((name,type) -> {
                if(!name.matches("[A-Za-z_][A-Za-z0-9_]{0,127}") || !Set.of("STRING","BOOLEAN","INT","BIGINT","FLOAT","DOUBLE","DATE","TIMESTAMP").contains(upper(String.valueOf(type.unwrapped())))) { throw invalid("JSON 字段名称或类型无效"); }
            });
        }
        if(trim(row.getEdgeOptionsJson())==null) { return; }
        var options=ConfigFactory.parseString(row.getEdgeOptionsJson());
        Set<String> allowed=Set.of("local_queue_capacity","queue_backpressure_watermark_ratio","queue_full_retry_after_ms","max_retries","reconnect_interval_ms","accept_timeout_ms");
        if(!allowed.containsAll(options.root().keySet())) { throw invalid("包含不支持的队列/重试参数"); }
        for(var entry:options.root().entrySet()) {
            double value=options.getDouble(entry.getKey());
            if(!Double.isFinite(value) || (entry.getKey().equals("queue_backpressure_watermark_ratio") ? value<=0 || value>1 : entry.getKey().equals("max_retries") ? value< -1 || value!=Math.floor(value) : value<=0 || value!=Math.floor(value))) { throw invalid("队列/重试参数超出有效范围"); }
        }
    }
    void syncRef(String type,Long id,Long credential,Long key) {
        var ref=new JobGovernanceRefEntity(); ref.setJobType(type); ref.setJobId(id);
        ref.setClientAuthId(credential); ref.setSecurityKeyId(key); references.upsertRef(ref);
    }
    public String preview(Long id) { users.requireCurrentUser(); return builder.build(get(id),true); }
    public String previewDraft(Long id, CloudEdgeTaskEntity input) {
        users.requireCurrentUser();
        if (id != null) { owner(get(id).getCreateUserId()); }
        else { required(input.getEdgeAgentConfigId(), "请选择边缘接入配置"); }
        input.setId(id);
        validate(input, false);
        return builder.build(input, true);
    }
    public record ConnectionObservation(String state, String jobId, Long receivedRows, String endpoint) {}

    public ConnectionObservation observeConnection(EdgeAgentConfigEntity agent) {
        credentials.transportToken(agent.getClientAuthId());
        if (agent.getEncryptionKeyId() != null) { credentials.requireTransportKey(agent.getEncryptionKeyId()); }
        var linked = agent.getCloudEdgeTaskId() == null ? boundTasks(agent.getId()) : List.of(get(agent.getCloudEdgeTaskId()));
        Long clientId = agent.getClientId();
        if (clientId == null && !linked.isEmpty()) { clientId = linked.getFirst().getClientId(); }
        if (clientId == null) { return new ConnectionObservation("NO_ENGINE", null, null, agent.getEndpoint()); }
        try {
            if (engine.overview(clientId, Map.of()) == null) { throw invalid("引擎集群未返回在线状态"); }
        } catch (Exception ex) {
            log.debug("边缘连接预检未能连接引擎: agentId={}, clientId={}", agent.getId(), clientId);
            throw invalid("无法连接接收引擎集群");
        }
        for (var task : linked) {
            if (task.getEngineJobId() == null || !"RUNNING".equals(task.getStatus())) { continue; }
            var snapshot = metrics(task.getId());
            if (!"RUNNING".equalsIgnoreCase(snapshot.getJobStatus()) || snapshot.getPipelineMetrics() == null
                    || snapshot.getPipelineMetrics().isEmpty()) {
                return new ConnectionObservation("NO_METRICS", task.getEngineJobId(), null, agent.getEndpoint());
            }
            // 不把 TCP accept 日志或历史累计值当成当前鉴权成功。
            long total = snapshot.getPipelineMetrics().values().stream()
                    .map(pipeline -> pipeline.getReadRowCount()).filter(Objects::nonNull).mapToLong(Long::longValue).sum();
            return new ConnectionObservation("RUNNING", task.getEngineJobId(), total, agent.getEndpoint());
        }
        return new ConnectionObservation("NO_RUNNING_TASK", null, null, agent.getEndpoint());
    }
    public org.apache.seatunnel.web.api.metrics.streaming.model.StreamingParsedJobMetrics metrics(Long id) {
        users.requireCurrentUser(); var task=get(id);
        if(task.getEngineJobId()==null) { return new org.apache.seatunnel.web.api.metrics.streaming.model.StreamingParsedJobMetrics(); }
        return metricsParser.parse(metricsFetch.fetchJobInfo(task.getClientId(),task.getEngineJobId()));
    }
    private static void requireStopped(CloudEdgeTaskEntity row) {
        if(Set.of("RUNNING","STARTING","STOPPING","UNKNOWN").contains(row.getStatus())) { throw conflict("请先停止任务再编辑或删除"); }
    }
    @Transactional(noRollbackFor = org.apache.seatunnel.web.core.exceptions.ServiceException.class)
    public synchronized CloudEdgeTaskEntity start(Long id) {
        var row=get(id); owner(row.getCreateUserId()); requireStopped(row);
        row.setStatus("STARTING"); tasks.updateById(row);
        try {
            String hocon=drivers.publish(row.getClientId(),builder.build(row,false));
            // 含 Token/AES/数据库密码的脚本仅驻留内存，绝不创建 profile 临时文件。
            var response=engine.submitJobUpload(row.getClientId(),hocon.getBytes(StandardCharsets.UTF_8),"cloud-edge-"+id+".conf",null,row.getName(),false);
            Object engineId=response==null?null:response.get("jobId");
            if(engineId==null && response!=null) { engineId=response.get("job_id"); }
            if(engineId==null) { throw invalid("引擎未返回作业 ID，请核对引擎连接"); }
            try { logs.beginRun(id); } catch (java.io.IOException ex) { log.warn("重置云边日志游标失败: taskId={}", id); }
            missingPolls.remove(id);
            row.setEngineJobId(String.valueOf(engineId)); row.setStatus("STARTING"); tasks.updateById(row);
            archive(id,"已提交引擎作业 "+engineId+"\n");
            log.info("云边作业已提交: taskId={}, engineJobId={}",id,engineId);
        } catch(Exception ex) {
            row.setStatus("FAILED"); tasks.updateById(row); String diagnostic = HoconSensitiveMaskUtil.maskSensitiveText(org.apache.commons.lang3.exception.ExceptionUtils.getRootCauseMessage(ex));
            archive(id,"提交失败："+diagnostic+"\n");
            log.warn("云边任务提交失败: taskId={}, reason={}", id, diagnostic);
            throw invalid("云边任务提交失败，请查看脱敏运行日志");
        }
        return row;
    }
    @Transactional
    public synchronized CloudEdgeTaskEntity stop(Long id) {
        var row=get(id); owner(row.getCreateUserId());
        if(row.getEngineJobId()!=null) {
            try { engine.stopJob(row.getClientId(),row.getEngineJobId(),false); }
            catch(Exception ex) { throw invalid("停止请求失败，请重试并核对引擎状态"); }
        }
        row.setStatus(row.getEngineJobId()==null?"CANCELED":"STOPPING"); tasks.updateById(row); archive(id,"已请求停止引擎作业\n"); return row;
    }
    @Transactional public void delete(Long id) {
        var row=get(id); owner(row.getCreateUserId()); requireStopped(row);
        if(!agents.selectList(new QueryWrapper<EdgeAgentConfigEntity>().eq("cloud_edge_task_id",id)).isEmpty()) { throw conflict("任务仍有关联边缘配置，请先解除绑定"); }
        tasks.deleteById(id); references.deleteByJob("CLOUD_EDGE",id);
    }
    @Scheduled(fixedDelay=10000)
    public synchronized void refresh() {
        for(var row:tasks.selectList(new QueryWrapper<CloudEdgeTaskEntity>().in("status","STARTING","RUNNING","STOPPING","UNKNOWN").isNotNull("engine_job_id"))) {
            try {
                var info=engine.jobInfo(row.getClientId(),row.getEngineJobId());
                String state=String.valueOf(info.getOrDefault("jobStatus",info.getOrDefault("job_status",info.get("status"))));
                if (Set.of("SAVEPOINT_DONE", "UNKNOWABLE").contains(state)) { state = "SAVEPOINT_DONE".equals(state) ? "FINISHED" : "LOST"; }
                if (info.size()==1 && info.containsKey("jobId")) {
                    // 引擎明确无此作业；留出三轮启动可见性窗口，网络错误不进入此分支。
                    if (missingPolls.merge(row.getId(), 1, Integer::sum) >= 3) { state="LOST"; }
                } else { missingPolls.remove(row.getId()); }
                if(Set.of("RUNNING","FINISHED","FAILED","CANCELED","CANCELLED","LOST").contains(state)) {
                    row.setStatus(state); tasks.updateById(row);
                    if (!"RUNNING".equals(state)) { collectLogs(row, true); }
                }
            } catch(Exception ex) { log.debug("云边作业状态暂不可达: taskId={}",row.getId()); }
        }
    }
    private void archive(Long id,String text) {
        try { logs.append(id,HoconSensitiveMaskUtil.maskSensitiveText(text)); }
        catch(java.io.IOException ex) { log.warn("云边运行日志归档失败: taskId={}",id); }
    }
    private void collectLogs(CloudEdgeTaskEntity task, boolean terminal) {
        if (task.getEngineJobId() == null) { return; }
        try {
            logs.collect(task.getId(), task.getClientId(), task.getEngineJobId(), terminal);
        } catch (Exception ex) { log.debug("引擎日志暂不可达: taskId={}", task.getId()); }
    }
    private void refreshLogs(Long id) {
        users.requireCurrentUser();
        var task = get(id);
        if (task.getEngineJobId() != null) {
            boolean terminal = Set.of("FINISHED", "FAILED", "CANCELED", "CANCELLED", "LOST").contains(task.getStatus());
            logs.schedule(id, task.getClientId(), task.getEngineJobId(), terminal);
        }
    }

    public JobLogFileReader.Page logPage(Long id, Long after, Long before) throws java.io.IOException {
        refreshLogs(id);
        return logs.page(id, after, before);
    }

    public JobLogErrorPage errors(Long id, Integer page) throws java.io.IOException {
        refreshLogs(id);
        return logs.errors(id, page);
    }
}
