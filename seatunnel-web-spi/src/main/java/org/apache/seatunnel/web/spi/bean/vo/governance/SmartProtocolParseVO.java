package org.apache.seatunnel.web.spi.bean.vo.governance;

import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldMappingDTO;

import java.util.List;

/** 结构化解析结果；parseEngine 区分 LLM 和 LOCAL_RULE。 */
public record SmartProtocolParseVO(
        String parseEngine,
        String format,
        List<ProtocolFieldDTO> fields,
        List<ProtocolFieldMappingDTO> suggestedMappings) {
}
