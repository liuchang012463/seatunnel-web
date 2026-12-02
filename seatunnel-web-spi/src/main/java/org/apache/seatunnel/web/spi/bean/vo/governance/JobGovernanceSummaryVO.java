package org.apache.seatunnel.web.spi.bean.vo.governance;

import java.util.List;

/** 任务配置快照，不代表引擎执行了加密或鉴权。 */
public record JobGovernanceSummaryVO(
        Long protocolRuleId,
        String protocolRuleName,
        String protocolVersion,
        Boolean protocolRuleApplied,
        Long encryptionKeyId,
        String encryptionKeyName,
        Integer encryptionKeyVersion,
        String encryptionAlgorithm,
        String encryptionScope,
        List<String> encryptedFields,
        Long clientAuthId,
        String clientAuthName) {
}
