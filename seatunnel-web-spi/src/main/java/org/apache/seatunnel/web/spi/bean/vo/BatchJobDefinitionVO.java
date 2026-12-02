package org.apache.seatunnel.web.spi.bean.vo;

import com.fasterxml.jackson.annotation.JsonFormat;
import lombok.*;
import org.apache.seatunnel.web.common.enums.*;
import org.apache.seatunnel.web.spi.bean.vo.governance.JobGovernanceSummaryVO;

import java.math.BigDecimal;
import java.util.Date;

@Data
@Builder
@AllArgsConstructor
@NoArgsConstructor
@ToString
public class BatchJobDefinitionVO {

    private Long id;

    private JobGovernanceSummaryVO governance;

    private Integer createUserId;

    private Integer updateUserId;

    private Long instanceId;

    private String engineJobId;

    private String jobName;

    private String jobDesc;

    /**
     * SCRIPT / GUIDE_SINGLE / GUIDE_MULTI
     */
    private JobDefinitionMode mode;

    /**
     * BATCH / STREAMING
     */
    private JobMode jobType;

    /** Stable business task type, distinct from the Engine runtime mode. */
    private TaskType taskType;

    private ReleaseState releaseState;

    private Long clientId;

    private Integer parallelism;

    private Long duration;

    private Long qps;

    private String jobDefinitionInfo;

    private Integer jobVersion;

    private String sourceType;
    private String sourceTable;

    /** Resolved file format / datapack subtype for FILE_INGEST definitions. */
    private String fileFormatType;

    private SyncModeEnum syncMode;

    private String sinkType;
    private String sinkTable;

    private String lastJobStatus;
    private Date lastStartTime;
    private Date lastEndTime;
    private String errorMessage;
    private RunMode runMode;

    private Long readRowCount;
    private Long writeRowCount;
    private Long readBytes;
    private Long writeBytes;
    private Long readQps;
    private Long writeQps;
    private BigDecimal readBps;
    private BigDecimal writeBps;
    private Long recordDelay;
    private Boolean metricsAvailable;

    @JsonFormat(pattern = "yyyy/MM/dd HH:mm:ss", timezone = "GMT+8")
    private Date createTime;

    @JsonFormat(pattern = "yyyy/MM/dd HH:mm:ss", timezone = "GMT+8")
    private Date updateTime;

    private String scheduleId;
    private TaskExecutionMode executionMode;
    private String cronExpression;
    private ScheduleStatusEnum scheduleStatus;

    @JsonFormat(pattern = "yyyy/MM/dd HH:mm:ss", timezone = "GMT+8")
    private Date lastScheduleTime;

    @JsonFormat(pattern = "yyyy/MM/dd HH:mm:ss", timezone = "GMT+8")
    private Date nextScheduleTime;

    private String scheduleConfig;

    private Long sourceDatasourceId;
    private Long sinkDatasourceId;

    private String sourceDatasourceName;
    private String sinkDatasourceName;
}
