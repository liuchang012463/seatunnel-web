package org.apache.seatunnel.web.dao.entity;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;
import lombok.ToString;

import java.util.Date;

@Data
@TableName("t_seatunnel_web_client_auth")
public class ClientAuthEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String appId;
    private String name;
    private String nodeType;
    private String authType;
    private String tokenFingerprint;
    private String tokenSuffix;
    private Integer defaultPort;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long encryptionKeyId;

    @JsonIgnore
    @ToString.Exclude
    private String encryptedSecret;

    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String ipWhitelist;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Date expireTime;
    private String status;
    private Date lastVerifyTime;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String remark;
    private Date createTime;
    private Date updateTime;

    @TableLogic
    private Integer deleted;
}
