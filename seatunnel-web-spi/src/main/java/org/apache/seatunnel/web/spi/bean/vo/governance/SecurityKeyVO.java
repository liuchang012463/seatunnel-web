package org.apache.seatunnel.web.spi.bean.vo.governance;

import java.util.Date;

/** 密钥元数据，不包含密钥材料。 */
public record SecurityKeyVO(
        Long id,
        String keyCode,
        String name,
        String algorithm,
        String cipherMode,
        String usageScene,
        String fingerprintSm3,
        Integer version,
        Date expireTime,
        String status,
        String remark,
        long referencedJobCount) {
}
