package org.apache.seatunnel.web.dao.entity;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

@Data
@EqualsAndHashCode(callSuper = true)
@TableName("t_seatunnel_web_file_lake_config")
public class FileLakeConfig extends BaseEntity {
    public static final String CONFIG_KEY = "FILE_LAKE_S3";

    private String configKey;
    private String name;
    private String endpoint;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String runtimeEndpoint;
    private String bucket;
    private String basePath;
    private String region;
    private Boolean pathStyleAccess;
    private String accessKey;
    /** Encrypted with the datasource master key. */
    @ToString.Exclude
    private String secretKey;
    private Boolean mqNotifyEnabled;
    private Long systemDataSourceId;
    private String connStatus;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String lastError;
    private Integer createUserId;
    private Integer updateUserId;
}
