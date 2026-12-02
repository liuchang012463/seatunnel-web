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
@TableName("t_seatunnel_web_security_key")
public class SecurityKeyEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String keyCode;
    private String name;
    private String algorithm;
    private String cipherMode;
    private String usageScene;

    @JsonIgnore
    @ToString.Exclude
    private String encryptedSecret;

    private String publicKey;
    private String fingerprintSm3;
    private Integer version;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Date expireTime;
    private String status;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String remark;
    private Date createTime;
    private Date updateTime;

    @TableLogic
    private Integer deleted;
}
