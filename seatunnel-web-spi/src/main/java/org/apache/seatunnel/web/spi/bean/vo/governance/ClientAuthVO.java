package org.apache.seatunnel.web.spi.bean.vo.governance;

import java.util.Date;

/** 采集端凭证元数据，不包含 AppSecret。 */
public record ClientAuthVO(
        Long id,
        String appId,
        String name,
        String nodeType,
        String authType,
        String ipWhitelist,
        Date expireTime,
        String status,
        Date lastVerifyTime,
        String remark,
        long referencedJobCount,
        String tokenFingerprint,
        Integer defaultPort,
        Long encryptionKeyId,
        String maskedToken) {
}
