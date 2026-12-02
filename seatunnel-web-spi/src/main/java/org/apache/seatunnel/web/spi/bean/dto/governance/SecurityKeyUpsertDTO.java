package org.apache.seatunnel.web.spi.bean.dto.governance;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.ToString;

import java.util.Date;

/** 新增密钥时生成或导入密钥材料，编辑时仅更新显示信息。 */
@Data
public class SecurityKeyUpsertDTO {

    @Size(max = 64)
    private String keyCode;

    @NotBlank
    @Size(max = 128)
    private String name;

    private String algorithm;
    private String cipherMode;
    private String usageScene;
    private String creationMode;
    private String encoding;

    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    @ToString.Exclude
    private String keyMaterial;

    private Date expireTime;

    @Size(max = 512)
    private String remark;
}
