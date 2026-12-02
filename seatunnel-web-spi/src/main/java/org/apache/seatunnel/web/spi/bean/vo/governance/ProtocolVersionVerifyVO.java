package org.apache.seatunnel.web.spi.bean.vo.governance;

import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldDTO;

import java.util.List;

/** 版本兼容校验结果。 */
public record ProtocolVersionVerifyVO(
        boolean compatible,
        String version,
        List<ProtocolFieldDTO> fields,
        List<String> errors) {
}
