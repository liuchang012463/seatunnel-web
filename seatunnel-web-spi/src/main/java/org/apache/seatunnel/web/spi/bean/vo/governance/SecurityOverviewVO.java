package org.apache.seatunnel.web.spi.bean.vo.governance;

import java.math.BigDecimal;


/** 安全概览；配置率不代表传输链路加密生效率。 */
public record SecurityOverviewVO(
        String cryptoSelfCheckStatus,
        boolean staticEncryptionEnabled,
        long activeKeyCount,
        long expiringKeyCount,
        long authorizedClientCount,
        long revokedClientCount,
        long configuredTaskCount,
        long totalTaskCount,
        BigDecimal configuredTaskPercentage) {
}
