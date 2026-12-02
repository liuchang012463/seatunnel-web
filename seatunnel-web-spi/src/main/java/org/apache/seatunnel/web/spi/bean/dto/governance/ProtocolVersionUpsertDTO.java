package org.apache.seatunnel.web.spi.bean.dto.governance;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;

/** 协议版本定义；样本必须事先脱敏。 */
public record ProtocolVersionUpsertDTO(
        @NotBlank @Size(max = 32) String version,
        @NotBlank @Size(max = 32) String compatMode,
        List<ProtocolFieldDTO> fields,
        String samplePayload,
        @Size(max = 512) String changeLog) {
}
