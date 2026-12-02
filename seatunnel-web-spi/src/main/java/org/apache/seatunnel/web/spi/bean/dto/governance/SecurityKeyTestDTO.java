package org.apache.seatunnel.web.spi.bean.dto.governance;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.ToString;

/** 算法测试台请求；只允许使用脱敏测试样本。 */
@Data
public class SecurityKeyTestDTO {

    @NotBlank
    private String operation;

    @ToString.Exclude
    private String input;

    @ToString.Exclude
    private String iv;

    @ToString.Exclude
    private String signature;
}
