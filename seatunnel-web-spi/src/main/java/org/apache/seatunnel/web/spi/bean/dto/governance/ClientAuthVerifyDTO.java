package org.apache.seatunnel.web.spi.bean.dto.governance;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.ToString;

/** 模拟采集端请求，不用于生产流量鉴权。 */
@Data
public class ClientAuthVerifyDTO {

    private String sourceIp;

    @NotBlank
    @ToString.Exclude
    private String token;

    @ToString.Exclude
    private String payload;

    private Long timestamp;

    @ToString.Exclude
    private String signature;
}
