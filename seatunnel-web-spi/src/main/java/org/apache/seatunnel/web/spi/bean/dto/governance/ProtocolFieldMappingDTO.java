package org.apache.seatunnel.web.spi.bean.dto.governance;

import jakarta.validation.constraints.NotBlank;


/** 用于预览与任务应用的同一份字段映射契约。 */
public record ProtocolFieldMappingDTO(
        @NotBlank String sourceField,
        @NotBlank String targetField,
        String targetType,
        Object defaultValue,
        String expression,
        Boolean enabled) {
}
