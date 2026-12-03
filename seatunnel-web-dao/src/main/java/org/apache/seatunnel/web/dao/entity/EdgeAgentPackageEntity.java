package org.apache.seatunnel.web.dao.entity;
import com.baomidou.mybatisplus.annotation.*;
import lombok.Data;
@Data
@TableName("t_seatunnel_web_edge_agent_package")
public class EdgeAgentPackageEntity {
    @TableId(type = IdType.AUTO) private Long id;
    private String name;
    private String version;
    private String fileName;
    @com.fasterxml.jackson.annotation.JsonIgnore
    private String storagePath;
    private Long fileSize;
    private String sha256;
    private Boolean active;
    private Integer createUserId;
    private String remark;
    private java.util.Date createTime;
    private java.util.Date updateTime;
    @TableLogic private Integer deleted;
}
