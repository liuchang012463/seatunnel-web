package org.apache.seatunnel.web.spi.bean.dto.governance;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.Date;

/** 采集端凭证元数据；AppId 与 AppSecret 由服务端签发。 */
public record ClientAuthUpsertDTO(
        @NotBlank @Size(max = 128) String name,
        @NotBlank @Size(max = 32) String nodeType,
        @Size(max = 2048) String ipWhitelist,
        Date expireTime,
        @Size(max = 512) String remark,
        Long encryptionKeyId,
        Integer defaultPort) {
}
