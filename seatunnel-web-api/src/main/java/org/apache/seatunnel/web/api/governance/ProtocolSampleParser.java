package org.apache.seatunnel.web.api.governance;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.commons.csv.CSVFormat;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldMappingDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.SmartProtocolParseDTO;
import org.apache.seatunnel.web.spi.bean.vo.governance.SmartProtocolParseVO;
import org.springframework.stereotype.Service;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;
import org.xml.sax.SAXParseException;
import org.xml.sax.helpers.DefaultHandler;

import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;
import java.io.IOException;
import java.io.StringReader;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.apache.seatunnel.web.api.governance.GovernanceSupport.invalid;
import static org.apache.seatunnel.web.api.governance.GovernanceSupport.upper;

@Service
class ProtocolSampleParser {

    private static final int MAX_SAMPLE_LENGTH = 32768;
    static final int MAX_FIELDS = 128;
    static final int MAX_FIELD_NAME_LENGTH = 256;
    private static final int MAX_DEPTH = 20;

    record Sample(String format, Map<String, Object> fields) {
        List<ProtocolFieldDTO> describe() {
            return fields.entrySet().stream().map(entry -> new ProtocolFieldDTO(
                    entry.getKey(), "$." + entry.getKey(), type(entry.getValue()), entry.getValue(), null)).toList();
        }
    }

    private final ObjectMapper mapper;

    ProtocolSampleParser(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    SmartProtocolParseVO describe(SmartProtocolParseDTO request) {
        var sample = parse(request.samplePayload(), null);
        List<String> targets = targetFields(request);
        var suggestions = sample.fields().keySet().stream().filter(targets::contains)
                .map(field -> new ProtocolFieldMappingDTO(field, field, null, null, null, true)).toList();
        return new SmartProtocolParseVO("LOCAL_RULE", sample.format(), sample.describe(), suggestions);
    }

    static List<String> targetFields(SmartProtocolParseDTO request) {
        List<String> targets = request.targetFields() == null ? List.of() : request.targetFields();
        if (targets.size() > MAX_FIELDS || targets.stream()
                .anyMatch(field -> field == null || field.isBlank() || field.length() > MAX_FIELD_NAME_LENGTH)) {
            throw invalid("请填写有效的目标字段，最多支持 128 个字段");
        }
        return targets;
    }

    static void validateSample(String text) {
        if (text == null || text.isBlank() || text.length() > MAX_SAMPLE_LENGTH) {
            throw invalid("请输入不超过 32768 字符的脱敏样本");
        }
    }

    Sample parse(String text, String requestedFormat) {
        validateSample(text);
        String input = text.strip();
        String format = upper(requestedFormat);
        if (format.isEmpty() || "AUTO".equals(format) || "ROW".equals(format)) {
            format = detect(input);
        }
        var fields = new LinkedHashMap<String, Object>();
        switch (format) {
            case "JSON" -> parseJson(input, fields);
            case "XML" -> parseXml(input, fields);
            case "CSV" -> parseCsv(input, fields);
            case "KV", "TEXT" -> parseKeyValue(input, fields);
            default -> throw invalid("不支持此样本格式，请选择 JSON、XML、CSV 或 KV");
        }
        if (fields.isEmpty()) {
            throw invalid("没有解析出字段，请检查样本和格式");
        }
        return new Sample(format, Collections.unmodifiableMap(fields));
    }

    private static String detect(String input) {
        if (input.startsWith("{") || input.startsWith("[")) {
            return "JSON";
        }
        if (input.startsWith("<")) {
            return "XML";
        }
        String firstLine = input.lines().findFirst().orElse("");
        return firstLine.contains(",") && !firstLine.contains("=") && !firstLine.contains(":") ? "CSV" : "KV";
    }

    private void parseJson(String input, Map<String, Object> fields) {
        JsonNode root;
        try {
            root = mapper.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                    .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY).readTree(input);
        } catch (IOException exception) {
            throw invalid("JSON 格式不正确");
        }
        if (root.isArray() && !root.isEmpty()) {
            root = root.get(0);
        }
        if (!root.isObject()) {
            throw invalid("JSON 样本需要对象或对象数组");
        }
        flattenJson(root, "", fields, 0);
    }

    private void flattenJson(JsonNode node, String path, Map<String, Object> fields, int depth) {
        if (depth > MAX_DEPTH) {
            throw invalid("样本嵌套层级过多");
        }
        if (node.isObject() && !node.isEmpty()) {
            node.fields().forEachRemaining(entry -> flattenJson(entry.getValue(),
                    path.isEmpty() ? entry.getKey() : path + "." + entry.getKey(), fields, depth + 1));
        } else {
            add(fields, path, mapper.convertValue(node, Object.class));
        }
    }

    private static void parseXml(String input, Map<String, Object> fields) {
        Element root;
        try {
            var factory = DocumentBuilderFactory.newDefaultInstance();
            factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
            factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
            factory.setXIncludeAware(false);
            factory.setExpandEntityReferences(false);
            var builder = factory.newDocumentBuilder();
            builder.setErrorHandler(new DefaultHandler() {
                @Override
                public void error(SAXParseException exception) throws SAXException {
                    throw exception;
                }

                @Override
                public void fatalError(SAXParseException exception) throws SAXException {
                    throw exception;
                }
            });
            root = builder.parse(new InputSource(new StringReader(input))).getDocumentElement();
        } catch (IOException | SAXException | ParserConfigurationException exception) {
            throw invalid("XML 格式不正确或包含不支持的声明");
        }
        flattenXml(root, "", fields, 0);
    }

    private static void flattenXml(Element element, String path, Map<String, Object> fields, int depth) {
        if (depth > MAX_DEPTH) {
            throw invalid("样本嵌套层级过多");
        }
        var attributes = element.getAttributes();
        String prefix = path.isEmpty() ? "" : path + ".";
        for (int index = 0; index < attributes.getLength(); index++) {
            Node attribute = attributes.item(index);
            add(fields, prefix + "@" + attribute.getNodeName(), scalar(attribute.getNodeValue()));
        }
        boolean hasChildren = false;
        for (Node child = element.getFirstChild(); child != null; child = child.getNextSibling()) {
            if (child instanceof Element childElement) {
                hasChildren = true;
                flattenXml(childElement, prefix + childElement.getTagName(), fields, depth + 1);
            }
        }
        if (!hasChildren) {
            add(fields, path.isEmpty() ? element.getTagName() : path, scalar(element.getTextContent()));
        }
    }

    private static void parseCsv(String input, Map<String, Object> fields) {
        try (var parser = CSVFormat.DEFAULT.parse(new StringReader(input))) {
            var iterator = parser.iterator();
            if (!iterator.hasNext()) {
                throw invalid("CSV 样本需要表头和一行数据");
            }
            var headers = iterator.next();
            if (!iterator.hasNext()) {
                throw invalid("CSV 样本需要表头和一行数据");
            }
            var row = iterator.next();
            if (row.size() != headers.size()) {
                throw invalid("CSV 表头和首行的列数不一致");
            }
            for (int index = 0; index < headers.size(); index++) {
                add(fields, headers.get(index).strip(), scalar(row.get(index)));
            }
        } catch (IOException | IllegalArgumentException | UncheckedIOException exception) {
            throw invalid("CSV 格式不正确");
        }
    }

    private static void parseKeyValue(String input, Map<String, Object> fields) {
        for (String pair : input.split("[\r\n;,]+")) {
            if (pair.isBlank()) {
                continue;
            }
            String[] pieces = pair.split("[:=]", 2);
            if (pieces.length != 2 || !pieces[0].strip().matches("[\\p{L}\\p{N}_ .-]{1,128}")) {
                throw invalid("本地解析未识别此报文，请提供 JSON、XML、CSV 或键值对样本");
            }
            add(fields, pieces[0].strip(), scalar(pieces[1]));
        }
    }

    private static void add(Map<String, Object> fields, String name, Object value) {
        if (name.isBlank() || name.length() > MAX_FIELD_NAME_LENGTH || fields.containsKey(name)
                || fields.size() >= MAX_FIELDS) {
            throw invalid("样本字段为空、重复，或超过长度及数量限制");
        }
        fields.put(name, value);
    }

    private static Object scalar(String value) {
        String input = value.strip();
        return switch (upper(input)) {
            case "TRUE" -> true;
            case "FALSE" -> false;
            case "NULL" -> null;
            default -> input.length() <= 64 && input.matches("-?(?:0|[1-9]\\d*)(?:\\.\\d+)?")
                    ? input.contains(".") ? new BigDecimal(input) : new BigInteger(input) : input;
        };
    }

    static String type(Object value) {
        return switch (value) {
            case null -> "NULL";
            case Boolean ignored -> "BOOLEAN";
            case Byte ignored -> "BIGINT";
            case Short ignored -> "BIGINT";
            case Integer ignored -> "BIGINT";
            case Long ignored -> "BIGINT";
            case BigInteger ignored -> "BIGINT";
            case Number ignored -> "DECIMAL";
            case List<?> ignored -> "ARRAY";
            case Map<?, ?> ignored -> "OBJECT";
            default -> "STRING";
        };
    }
}
