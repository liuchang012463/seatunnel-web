package org.apache.seatunnel.web.dao.entity;
import com.baomidou.mybatisplus.annotation.*;
import lombok.Data;
@Data
@TableName("t_seatunnel_web_cloud_edge_task")
public class CloudEdgeTaskEntity {
    @TableId(type = IdType.AUTO) private Long id;
    private String name;
    private Long clientId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long edgeAgentConfigId;
    private String syncMode;
    private Integer port;
    private String endpoint;
    private String packetMode;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long clientAuthId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long encryptionKeyId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String schemaJson;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String edgeOptionsJson;
    private Long sinkDatasourceId;
    private String sinkType;
    @TableField(exist = false) private String sinkDatasourceName;
    private String sinkConfigJson;
    private Integer checkpointInterval;
    private String priority;
    private String engineJobId;
    private String status;
    private Integer createUserId;
    private String remark;
    private java.util.Date createTime;
    private java.util.Date updateTime;
    @TableLogic private Integer deleted;
}
