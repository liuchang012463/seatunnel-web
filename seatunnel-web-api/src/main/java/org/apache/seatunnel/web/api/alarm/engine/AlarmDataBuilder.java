package org.apache.seatunnel.web.api.alarm.engine;

import org.apache.seatunnel.plugin.alarm.api.AlarmData;
import org.apache.seatunnel.plugin.alarm.api.AlarmSeverity;
import org.apache.seatunnel.web.api.alarm.event.JobStatusChangedEvent;
import org.apache.seatunnel.web.api.alarm.repository.JobInstanceBasic;

import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Date;

/**
 * Builds a domain-agnostic {@link AlarmData} from a status-change event.
 * Mirrors DolphinScheduler's {@code AlertSender#getAlertData} which maps a
 * domain event into the minimal {@code AlertData}.
 */
public final class AlarmDataBuilder {

    private static final DateTimeFormatter OCCURRED_TIME_FORMATTER =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss").withZone(ZoneId.systemDefault());

    private AlarmDataBuilder() {
    }

    public static AlarmData build(JobStatusChangedEvent event,
                                  JobInstanceBasic basic,
                                  AlarmSeverity severity) {
        String jobName = basic != null ? basic.getJobName() : null;
        String newStatus = event.getNewStatus() == null ? null : event.getNewStatus().name();
        String oldStatus = event.getOldStatus() == null ? null : event.getOldStatus().name();

        String title = String.format("任务[%s]状态变更为 %s",
                jobName == null ? String.valueOf(event.getJobInstanceId()) : jobName,
                newStatus);

        StringBuilder content = new StringBuilder();
        content.append("SeaTunnel 任务状态发生变更\n");
        if (jobName != null) {
            content.append("任务名称: ").append(jobName).append("\n");
        }
        content.append("任务实例ID: ").append(event.getJobInstanceId()).append("\n");
        if (basic != null && basic.getJobDefinitionId() != null) {
            content.append("任务定义ID: ").append(basic.getJobDefinitionId()).append("\n");
        }
        if (basic != null && basic.getJobMode() != null) {
            content.append("任务类型: ").append(formatJobMode(basic.getJobMode())).append("\n");
        }
        content.append("状态变更: ").append(oldStatus == null ? "-" : oldStatus)
                .append(" -> ").append(newStatus).append("\n");
        Date occurredTime = resolveOccurredTime(event, basic);
        if (occurredTime != null) {
            content.append("异常发生时间: ")
                    .append(OCCURRED_TIME_FORMATTER.format(occurredTime.toInstant()))
                    .append("\n");
        }
        String engineJobId = event.getEngineJobId() != null
                ? event.getEngineJobId()
                : (basic != null ? basic.getEngineJobId() : null);
        if (engineJobId != null) {
            content.append("引擎任务ID: ").append(engineJobId).append("\n");
        }
        if (event.getErrorMessage() != null && !event.getErrorMessage().isBlank()) {
            content.append("错误信息: ").append(event.getErrorMessage());
        }

        return AlarmData.builder()
                .id(event.getJobInstanceId())
                .title(title)
                .content(content.toString())
                .log(event.getErrorMessage())
                .severity(severity)
                .build();
    }

    public static Date resolveOccurredTime(JobStatusChangedEvent event, JobInstanceBasic basic) {
        if (event != null && event.getOccurredTime() != null) {
            return event.getOccurredTime();
        }
        if (basic != null && basic.getOccurredTime() != null) {
            return basic.getOccurredTime();
        }
        return event == null ? null : event.getEventTime();
    }

    private static String formatJobMode(String jobMode) {
        if (jobMode == null) {
            return "-";
        }
        return switch (jobMode.trim().toUpperCase()) {
            case "BATCH" -> "离线同步 (BATCH)";
            case "STREAMING", "STREAM" -> "实时同步 (STREAMING)";
            case "FILE_TRANSFER" -> "文件同步 (FILE_TRANSFER)";
            case "FILE_INGEST" -> "文件导入 (FILE_INGEST)";
            case "OFFLINE_IMPORT" -> "离线文件导入 (OFFLINE_IMPORT)";
            default -> jobMode;
        };
    }

    public static AlarmSeverity parseSeverity(String severity) {
        if (severity == null) {
            return AlarmSeverity.WARN;
        }
        try {
            return AlarmSeverity.valueOf(severity.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            return AlarmSeverity.WARN;
        }
    }
}
