package org.apache.seatunnel.web.dao.entity;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.util.Date;

@Data
@TableName("t_seatunnel_web_protocol_rule")
public class ProtocolRuleEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String code;
    private String name;
    private Long sourceProtocolId;
    private String sourceVersion;
    private Long targetProtocolId;
    private String targetVersion;
    private String sourceFormat;
    private String targetFormat;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String parseConfigJson;
    private String fieldMappingsJson;
    private String status;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String remark;
    private Date createTime;
    private Date updateTime;

    @TableLogic
    private Integer deleted;
}
