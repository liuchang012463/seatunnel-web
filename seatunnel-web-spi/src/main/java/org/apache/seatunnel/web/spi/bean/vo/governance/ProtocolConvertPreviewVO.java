package org.apache.seatunnel.web.spi.bean.vo.governance;

import java.util.List;

/** 样本转换的输入、输出和提示信息。 */
public record ProtocolConvertPreviewVO(
        Object source,
        Object target,
        List<String> warnings) {
}
