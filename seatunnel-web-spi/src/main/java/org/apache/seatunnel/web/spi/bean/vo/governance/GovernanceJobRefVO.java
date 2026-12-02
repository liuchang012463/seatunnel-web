package org.apache.seatunnel.web.spi.bean.vo.governance;

import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import com.fasterxml.jackson.databind.ser.std.ToStringSerializer;


/** 关联任务及删除保护提示中使用的任务摘要。 */
public record GovernanceJobRefVO(
        @JsonSerialize(using = ToStringSerializer.class) Long jobId,
        String jobType,
        String jobName) {
}
