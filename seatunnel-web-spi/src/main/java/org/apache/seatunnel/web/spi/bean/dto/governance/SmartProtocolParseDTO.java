package org.apache.seatunnel.web.spi.bean.dto.governance;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;

import java.util.List;

/** 智能报文解析请求，允许不指定协议。 */
public record SmartProtocolParseDTO(
        @Positive Long protocolId,
        @NotBlank String samplePayload,
        List<String> targetFields) {
}
