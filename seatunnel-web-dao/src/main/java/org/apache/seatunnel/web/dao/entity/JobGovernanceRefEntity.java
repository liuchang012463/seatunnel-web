package org.apache.seatunnel.web.dao.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import org.apache.seatunnel.web.common.enums.JobMode;

import java.util.Date;

@Data
@TableName("t_seatunnel_web_job_governance_ref")
public class JobGovernanceRefEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String jobType;

    /** 兼容普通任务调用方，持久化契约不依赖任务运行模式枚举。 */
    public void setJobType(JobMode mode) { this.jobType = mode.name(); }
    public void setJobType(String type) { this.jobType = type; }
    private Long jobId;
    private Long protocolRuleId;
    private String protocolVersion;
    private Long securityKeyId;
    private Long clientAuthId;
    private Date updateTime;
}
