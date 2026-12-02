package org.apache.seatunnel.web.api.governance;

import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldMappingDTO;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import static org.apache.seatunnel.web.api.governance.GovernanceSupport.invalid;
import static org.apache.seatunnel.web.api.governance.GovernanceSupport.trim;
import static org.apache.seatunnel.web.api.governance.GovernanceSupport.upper;

final class ProtocolMappings {

    private static final Set<String> TARGET_TYPES = Set.of("STRING", "INT", "BIGINT", "DOUBLE", "BOOLEAN");
    private static final Pattern FIELD = Pattern.compile("[\\p{L}\\p{N}_. -]{1,128}");
    private static final Pattern EXPRESSION = Pattern.compile("(?i)^(TRIM|LOWER|UPPER)\\(([^()]+)\\)$");

    private ProtocolMappings() {
    }

    static List<ProtocolFieldMappingDTO> validate(List<ProtocolFieldMappingDTO> mappings) {
        if (mappings == null || mappings.size() > 128) {
            throw invalid("请配置最多 128 条字段映射");
        }
        List<ProtocolFieldMappingDTO> normalized = new ArrayList<>();
        Set<String> targets = new HashSet<>();
        for (var mapping : mappings) {
            if (mapping == null) {
                throw invalid("字段映射不能为空");
            }
            String source = trim(mapping.sourceField());
            String target = trim(mapping.targetField());
            if (source == null || target == null || !FIELD.matcher(source).matches() || !FIELD.matcher(target).matches()) {
                throw invalid("字段名仅支持文字、数字、点、空格、下划线和连字符");
            }
            boolean enabled = !Boolean.FALSE.equals(mapping.enabled());
            if (enabled && !targets.add(target)) {
                throw invalid("目标字段重复：" + target);
            }
            String type = trim(upper(mapping.targetType()));
            if (type != null && !TARGET_TYPES.contains(type)) {
                throw invalid("不支持的目标类型：" + type);
            }
            String expression = trim(mapping.expression());
            expressionFunction(expression, source);
            Object defaultValue = mapping.defaultValue();
            if (defaultValue != null) {
                literal(defaultValue);
                if (type != null) {
                    cast(defaultValue, type);
                }
            }
            normalized.add(new ProtocolFieldMappingDTO(source, target, type, defaultValue, expression, enabled));
        }
        return List.copyOf(normalized);
    }

    static List<ProtocolFieldMappingDTO> executable(List<ProtocolFieldMappingDTO> mappings) {
        return mappings.stream().filter(mapping -> Boolean.TRUE.equals(mapping.enabled()))
                .map(mapping -> new ProtocolFieldMappingDTO(mapping.sourceField(), mapping.targetField(),
                        mapping.targetType(), null, sql(mapping), true)).toList();
    }

    static Map<String, Object> apply(Map<String, Object> fields, List<ProtocolFieldMappingDTO> mappings) {
        Map<String, Object> output = new LinkedHashMap<>();
        for (var mapping : mappings) {
            if (!Boolean.TRUE.equals(mapping.enabled())) {
                continue;
            }
            if (!fields.containsKey(mapping.sourceField()) && mapping.defaultValue() == null) {
                throw invalid("样本缺少源字段：" + mapping.sourceField());
            }
            Object value = fields.get(mapping.sourceField());
            String function = expressionFunction(mapping.expression(), mapping.sourceField());
            if (value != null && function != null) {
                if (!(value instanceof String text)) {
                    throw invalid("文本函数的输入必须为字符串：" + mapping.sourceField());
                }
                value = switch (function) {
                    case "UPPER" -> text.toUpperCase(Locale.ROOT);
                    case "LOWER" -> text.toLowerCase(Locale.ROOT);
                    default -> text.trim();
                };
            }
            output.put(mapping.targetField(), cast(value == null ? mapping.defaultValue() : value, mapping.targetType()));
        }
        return output;
    }

    private static String sql(ProtocolFieldMappingDTO mapping) {
        String function = expressionFunction(mapping.expression(), mapping.sourceField());
        if (function == null && mapping.defaultValue() == null && mapping.targetType() == null) {
            return null;
        }
        String source = "`" + mapping.sourceField() + "`";
        String expression = function == null ? source : function + "(" + source + ")";
        if (mapping.defaultValue() != null) {
            String fallback = literal(mapping.defaultValue());
            if (mapping.targetType() != null) {
                expression = castSql(expression, mapping.targetType());
                fallback = castSql(fallback, mapping.targetType());
            }
            return "COALESCE(" + expression + ", " + fallback + ")";
        }
        return mapping.targetType() == null ? expression : castSql(expression, mapping.targetType());
    }

    private static String castSql(String expression, String targetType) {
        return "CAST(" + expression + " AS " + targetType + ")";
    }

    private static String expressionFunction(String expression, String field) {
        if (expression == null) {
            return null;
        }
        var match = EXPRESSION.matcher(expression);
        if (!match.matches() || !field.equals(match.group(2).strip())) {
            throw invalid("转换表达式仅支持 TRIM(源字段)、LOWER(源字段) 或 UPPER(源字段)");
        }
        return upper(match.group(1));
    }

    private static String literal(Object value) {
        if (value instanceof Boolean bool) {
            return bool ? "TRUE" : "FALSE";
        }
        if (value instanceof Number number && number.toString().matches("-?\\d{1,32}(?:\\.\\d{1,24})?")) {
            return number.toString();
        }
        if (value instanceof String text && text.length() <= 256
                && text.chars().noneMatch(character -> Character.isISOControl(character) || character == '\\')) {
            return "'" + text.replace("'", "''") + "'";
        }
        throw invalid("默认值仅支持有限长度的文本、数字或布尔值");
    }

    private static Object cast(Object value, String type) {
        if (value == null || type == null) {
            return value;
        }
        String text = value.toString();
        try {
            return switch (type) {
                case "STRING" -> text;
                case "INT" -> new BigDecimal(text).intValueExact();
                case "BIGINT" -> new BigDecimal(text).longValueExact();
                case "DOUBLE" -> {
                    double converted = Double.parseDouble(text);
                    if (!Double.isFinite(converted)) {
                        throw new IllegalArgumentException();
                    }
                    yield converted;
                }
                case "BOOLEAN" -> {
                    if (!"true".equalsIgnoreCase(text) && !"false".equalsIgnoreCase(text)) {
                        throw new IllegalArgumentException();
                    }
                    yield Boolean.parseBoolean(text);
                }
                default -> throw new IllegalArgumentException();
            };
        } catch (IllegalArgumentException | ArithmeticException exception) {
            throw invalid("样本值无法转换到目标类型 " + type);
        }
    }
}
