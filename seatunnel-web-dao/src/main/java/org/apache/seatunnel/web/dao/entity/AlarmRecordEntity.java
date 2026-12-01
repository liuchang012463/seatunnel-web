package org.apache.seatunnel.web.dao.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;
import lombok.ToString;

import java.util.Date;

/**
 * Persisted record of an alarm delivery attempt, for auditing and retries.
 */
@Data
@EqualsAndHashCode(callSuper = false)
@Builder
@AllArgsConstructor
@NoArgsConstructor
@ToString
@TableName("t_seatunnel_web_alarm_record")
public class AlarmRecordEntity extends BaseEntity {

    private Long ruleId;

    private Long channelId;

    private String channelType;

    private Long jobInstanceId;

    private Long jobDefinitionId;

    private String jobName;

    private String newStatus;

    private String severity;

    /** 1 success, 0 failure. */
    private Integer success;

    private String errorMessage;

    private String content;

    /** 异常或状态变更实际发生时间（早于告警发送时间）。 */
    private Date occurredTime;

    private Date sentTime;
}
