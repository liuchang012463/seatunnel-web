package org.apache.seatunnel.web.spi.bean.dto.governance;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;


/** 按指定报文结构版本校验样本。 */
public record ProtocolVersionVerifyDTO(
        @NotBlank @Size(max = 32) String version,
        @NotBlank String samplePayload) {
}
