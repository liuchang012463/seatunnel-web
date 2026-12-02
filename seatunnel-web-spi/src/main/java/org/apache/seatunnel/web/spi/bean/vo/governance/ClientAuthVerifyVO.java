package org.apache.seatunnel.web.spi.bean.vo.governance;

import java.util.List;

/** 模拟鉴权的实际校验步骤和结果。 */
public record ClientAuthVerifyVO(boolean passed, List<Check> checks) {

    public record Check(String code, boolean passed, String message) {
    }
}
