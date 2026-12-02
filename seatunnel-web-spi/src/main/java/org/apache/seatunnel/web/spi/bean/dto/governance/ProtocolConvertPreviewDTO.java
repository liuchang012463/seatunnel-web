package org.apache.seatunnel.web.spi.bean.dto.governance;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;

import java.util.List;

/** 使用规则草稿执行样本转换，未发布也可预览。 */
public record ProtocolConvertPreviewDTO(
        @NotBlank String samplePayload,
        String sourceFormat,
        String targetFormat,
        Object parseConfig,
        @Valid List<ProtocolFieldMappingDTO> fieldMappings) {
}
