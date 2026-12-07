package org.apache.seatunnel.web.api.lake.file;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.typesafe.config.Config;
import com.typesafe.config.ConfigFactory;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.seatunnel.plugin.datasource.s3.client.ObjectStoragePathUtils;
import org.apache.seatunnel.plugin.datasource.s3.client.S3ObjectStorageClient;
import org.apache.seatunnel.web.api.alarm.event.JobStatusChangedEvent;
import org.apache.seatunnel.web.api.fileresource.FileMqProperties;
import org.apache.seatunnel.web.api.fileresource.FileResourceMqNotifier;
import org.apache.seatunnel.web.api.log.JobLogService;
import org.apache.seatunnel.web.common.enums.JobDefinitionMode;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.common.enums.JobStatus;
import org.apache.seatunnel.web.dao.entity.JobInstance;
import org.apache.seatunnel.web.dao.mapper.FileLakeConfigMapper;
import org.apache.seatunnel.web.dao.repository.JobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.JobInstanceDao;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.Objects;

@Slf4j
@Component
@RequiredArgsConstructor
public class FileTransferMqNotificationListener {
    private static final int RECENT_INSTANCE_LIMIT = 4096;

    private final JobInstanceDao instances;
    private final JobDefinitionDao definitions;
    private final FileLakeConfigMapper configs;
    private final FileMqProperties mq;
    private final S3ObjectStorageClient storage;
    private final FileResourceMqNotifier notifier;
    private final JobLogService jobLogs;
    private final LinkedHashSet<Long> recentInstances = new LinkedHashSet<>();

    @Async("fileLakeNotificationExecutor")
    @EventListener
    public void onStatusChanged(JobStatusChangedEvent event) {
        Long instanceId = event.getJobInstanceId();
        if (event.getNewStatus() != JobStatus.FINISHED || instanceId == null || !mq.isEnabled()
                || event.getJobModeHint() != null) {
            return;
        }
        JobInstance instance = instances.queryById(instanceId);
        if (instance == null || instance.getJobMode() != JobMode.BATCH
                || instance.getJobStatus() != JobStatus.FINISHED || instance.getSinkDatasourceId() == null) {
            return;
        }
        var lake = configs.querySingleton();
        if (lake == null || !Boolean.TRUE.equals(lake.getMqNotifyEnabled())
                || !Objects.equals(lake.getSystemDataSourceId(), instance.getSinkDatasourceId())) {
            return;
        }
        var definition = definitions.queryById(instance.getJobDefinitionId());
        if (definition == null || definition.getMode() != JobDefinitionMode.FILE_SYNC || !claim(instanceId)) {
            return;
        }

        int sent = 0;
        int failed = 0;
        String outcome = "";
        try {
            Date start = instance.getStartTime() == null ? instance.getSubmitTime() : instance.getStartTime();
            if (start == null) {
                throw new IllegalStateException("Missing run start and submit times");
            }
            Instant cutoff = start.toInstant().minusSeconds(5);
            // Use the submitted job's path, not the potentially edited definition.
            Config sink = ConfigFactory.parseString(instance.getRuntimeConfig()).resolve().getConfig("sink.S3File");
            String target = ObjectStoragePathUtils.resolveWithinBase(lake.getBasePath(), sink.getString("path"));
            String expectedRuntimeEndpoint = StringUtils.defaultIfBlank(lake.getRuntimeEndpoint(), lake.getEndpoint());
            if (!("s3a://" + lake.getBucket()).equals(sink.getString("bucket"))
                    || !expectedRuntimeEndpoint.equals(sink.getString("\"fs.s3a.endpoint\""))) {
                throw new IllegalStateException("File lake destination changed after submission");
            }
            String tmp = sink.hasPath("tmp_path") ? sink.getString("tmp_path")
                    : "/".equals(target) ? "/seatunnel-tmp" : target + "-seatunnel-tmp";
            String tempPrefix = ObjectStoragePathUtils.toDirectoryPrefix(tmp);
            for (var item : storage.listObjectsRecursively(FileLakeService.connectionParam(lake), target)) {
                String key = item.objectKey();
                if (key.endsWith("/") || key.startsWith(tempPrefix)
                        || item.lastModified() == null || item.lastModified().isBefore(cutoff)) {
                    continue;
                }
                ObjectNode payload = notifier.fileSyncPayload(lake.getBucket(), key, item.size(), item.etag(),
                        item.lastModified(), definition.getCreateUserId(), definition.getId(), instanceId);
                if (publishWithRetry(payload)) {
                    sent++;
                } else {
                    failed++;
                }
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            failed++;
            outcome = "，通知线程被中断";
        } catch (RuntimeException e) {
            // Parsing or SDK exceptions may contain connection parameters.
            outcome = "，未完成扫描或发送（" + e.getClass().getSimpleName() + "）";
        }
        String summary = "文件入湖消息通知：成功 " + sent + "，失败 " + failed + outcome;
        log.info("{}，instanceId={}", summary, instanceId);
        try {
            var executionLog = jobLogs.createLogger(instanceId, JobMode.BATCH, instance.getLogPath());
            if (failed > 0 || !outcome.isEmpty()) {
                executionLog.warn(summary);
            } else {
                executionLog.info(summary);
            }
        } catch (RuntimeException e) {
            log.warn("Failed to write file lake notification summary, instanceId={}", instanceId, e);
        }
    }

    private boolean publishWithRetry(ObjectNode payload) throws InterruptedException {
        for (int attempt = 0; attempt < 3; attempt++) {
            if (attempt > 0) {
                Thread.sleep(1000);
            }
            if (notifier.publish(payload)) {
                return true;
            }
        }
        return false;
    }

    // The database prevents double publication of terminal transitions. This bounded
    // cache only guards recent duplicate events inside this Web process.
    private synchronized boolean claim(Long instanceId) {
        if (!recentInstances.add(instanceId)) {
            return false;
        }
        if (recentInstances.size() > RECENT_INSTANCE_LIMIT) {
            recentInstances.removeFirst();
        }
        return true;
    }
}
