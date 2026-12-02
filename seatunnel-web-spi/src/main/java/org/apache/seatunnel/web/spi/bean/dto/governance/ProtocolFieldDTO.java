package org.apache.seatunnel.web.spi.bean.dto.governance;


/** 样本解析和版本定义使用的字段结构。 */
public record ProtocolFieldDTO(
        String fieldName,
        String jsonPath,
        String dataType,
        Object sampleValue,
        String comment) {
}
