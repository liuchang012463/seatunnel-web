package org.apache.seatunnel.web.dao.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.util.Date;

@Data
@TableName("t_seatunnel_web_protocol_version")
public class ProtocolVersionEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long protocolId;
    private String version;
    private String compatMode;
    private String schemaJson;
    private String samplePayload;
    private String changeLog;
    private String status;
    private Date createTime;
    private Date updateTime;

    @TableLogic
    private Integer deleted;
}
