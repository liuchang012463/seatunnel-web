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
@TableName("t_seatunnel_web_protocol")
public class ProtocolEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String code;
    private String name;
    private String category;
    private String connectorName;
    private String dbType;
    private String transportType;
    private Boolean supportSource;
    private Boolean supportSink;
    private String defaultVersion;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long defaultSecurityKeyId;
    private Boolean builtIn;
    private Boolean enabled;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String paramsJson;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String remark;
    private Date createTime;
    private Date updateTime;

    @TableLogic
    private Integer deleted;
}
