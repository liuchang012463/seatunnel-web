package org.apache.seatunnel.web.spi.bean.dto.governance;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;


/** 自定义协议的创建与编辑请求。 */
public record ProtocolUpsertDTO(
        @NotBlank @Size(max = 64) String code,
        @NotBlank @Size(max = 128) String name,
        @NotBlank @Size(max = 32) String category,
        @Size(max = 128) String connectorName,
        @Size(max = 64) String dbType,
        @NotBlank @Size(max = 32) String transportType,
        Boolean supportSource,
        Boolean supportSink,
        @Positive Long defaultSecurityKeyId,
        Boolean enabled,
        Object parameters,
        @Size(max = 512) String remark) {
}
