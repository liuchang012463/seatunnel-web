package org.apache.seatunnel.web.dao.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.seatunnel.web.dao.entity.DatapackAttachment;

@Mapper
public interface DatapackAttachmentMapper extends BaseMapper<DatapackAttachment> {
    /** MySQL and H2 in MySQL mode both preserve the existing row ID on a duplicate hash. */
    @Insert("""
            INSERT INTO t_seatunnel_web_datapack_attachment
                (id, storage_key, storage_key_hash, form_key, record_uuid, field_id, file_name,
                 file_size, content_type, bucket, object_key, package_resource_id, create_user_id,
                 create_time, update_time)
            VALUES (#{id}, #{storageKey}, #{storageKeyHash}, #{formKey}, #{recordUuid}, #{fieldId},
                    #{fileName}, #{fileSize}, #{contentType}, #{bucket}, #{objectKey},
                    #{packageResourceId,jdbcType=BIGINT}, #{createUserId,jdbcType=INTEGER},
                    #{createTime}, #{updateTime})
            ON DUPLICATE KEY UPDATE
                file_size = #{fileSize}, content_type = #{contentType}, bucket = #{bucket},
                object_key = #{objectKey}, package_resource_id = #{packageResourceId,jdbcType=BIGINT},
                update_time = #{updateTime}
            """)
    void upsert(DatapackAttachment attachment);
}
