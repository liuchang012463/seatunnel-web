package org.apache.seatunnel.web.api.governance;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;

import java.util.List;

import static org.apache.seatunnel.web.api.governance.GovernanceSupport.invalid;

/** 治理结构使用不可变 record，避免通用 JavaBean 序列化器忽略无 setter 的字段。 */
final class GovernanceJson {

    private static final ObjectMapper MAPPER = JsonMapper.builder()
            .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .build();

    private GovernanceJson() {
    }

    static String writeList(List<?> rows) {
        try {
            return MAPPER.writeValueAsString(rows);
        } catch (JsonProcessingException exception) {
            throw invalid("无法保存协议结构或转换规则");
        }
    }

    static <T> List<T> readList(String data, TypeReference<List<T>> type) {
        if (data == null) {
            return List.of();
        }
        try {
            var rows = MAPPER.readValue(data, type);
            return rows == null ? List.of() : rows;
        } catch (JsonProcessingException exception) {
            throw invalid("已保存的协议结构或转换规则无法读取");
        }
    }
}
