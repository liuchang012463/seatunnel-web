package org.apache.seatunnel.web.dao.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;

@Data
@EqualsAndHashCode(callSuper = true)
@TableName("t_seatunnel_web_datapack_attachment")
public class DatapackAttachment extends BaseEntity {
    private String storageKey;
    /** SHA-256 of the exact UTF-8 key, avoiding MySQL's utf8mb4 index length limit. */
    private String storageKeyHash;
    private String formKey;
    private String recordUuid;
    private String fieldId;
    private String fileName;
    private Long fileSize;
    private String contentType;
    private String bucket;
    private String objectKey;
    private Long packageResourceId;
    private Integer createUserId;
}
