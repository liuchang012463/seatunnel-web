package org.apache.seatunnel.web.spi.bean.dto.governance;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.util.List;

/** 协议转换规则草稿的创建和编辑请求。 */
public record ProtocolRuleUpsertDTO(
        @NotBlank @Size(max = 64) String code,
        @NotBlank @Size(max = 128) String name,
        @NotNull @Positive Long sourceProtocolId,
        @NotBlank @Size(max = 32) String sourceVersion,
        @NotNull @Positive Long targetProtocolId,
        @NotBlank @Size(max = 32) String targetVersion,
        @Size(max = 32) String sourceFormat,
        @Size(max = 32) String targetFormat,
        Object parseConfig,
        @Valid List<ProtocolFieldMappingDTO> fieldMappings,
        @Size(max = 512) String remark) {
}
