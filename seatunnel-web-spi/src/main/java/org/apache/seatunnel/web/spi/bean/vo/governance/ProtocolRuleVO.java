package org.apache.seatunnel.web.spi.bean.vo.governance;

import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldMappingDTO;

import java.util.List;
import java.util.Date;

/** 规则列表及已发布的规则快照。 */
public record ProtocolRuleVO(
        Long id,
        String code,
        String name,
        Long sourceProtocolId,
        String sourceVersion,
        Long targetProtocolId,
        String targetVersion,
        String sourceFormat,
        String targetFormat,
        Object parseConfig,
        List<ProtocolFieldMappingDTO> fieldMappings,
        String status,
        String remark,
        long referencedJobCount,
        Date updateTime) {
}
