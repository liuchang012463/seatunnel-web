package org.apache.seatunnel.web.dao.entity;
import com.baomidou.mybatisplus.annotation.*;
import lombok.Data;
@Data
@TableName("t_seatunnel_web_edge_agent_config")
public class EdgeAgentConfigEntity {
    @TableId(type = IdType.AUTO) private Long id;
    private String name;
    private String agentId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long cloudEdgeTaskId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long clientId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Integer port;
    private String endpoint;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long clientAuthId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long encryptionKeyId;
    private String packetMode;
    private Boolean manualConnection;
    private String deliveryGuarantee;
    private String inputId;
    private String inputPathsJson;
    private Boolean readFromBeginning;
    private String walSqlitePath;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String retryOptionsJson;
    private Integer createUserId;
    private String remark;
    private java.util.Date createTime;
    private java.util.Date updateTime;
    @TableLogic private Integer deleted;
}
