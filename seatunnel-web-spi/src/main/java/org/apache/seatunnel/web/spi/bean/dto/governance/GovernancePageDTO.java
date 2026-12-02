package org.apache.seatunnel.web.spi.bean.dto.governance;

import jakarta.validation.constraints.Positive;
import lombok.Data;
import lombok.EqualsAndHashCode;
import org.apache.seatunnel.web.spi.bean.dto.pagination.PaginationBaseDTO;

/** 协议规则与安全配置列表共用的分页及筛选条件。 */
@Data
@EqualsAndHashCode(callSuper = true)
public class GovernancePageDTO extends PaginationBaseDTO {

    private String keyword;
    private String category;
    private String status;
    private String algorithm;
    private String nodeType;
    private Boolean enabled;

    @Positive
    private Long sourceProtocolId;

    @Positive
    private Long targetProtocolId;
}
