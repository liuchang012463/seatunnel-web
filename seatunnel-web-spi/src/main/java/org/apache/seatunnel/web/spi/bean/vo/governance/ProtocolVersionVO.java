package org.apache.seatunnel.web.spi.bean.vo.governance;

import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldDTO;

import java.util.List;

/** 协议版本及当前引用统计。 */
public record ProtocolVersionVO(
        Long id,
        Long protocolId,
        String version,
        String compatMode,
        List<ProtocolFieldDTO> fields,
        String samplePayload,
        String changeLog,
        String status,
        long referencedJobCount) {
}
