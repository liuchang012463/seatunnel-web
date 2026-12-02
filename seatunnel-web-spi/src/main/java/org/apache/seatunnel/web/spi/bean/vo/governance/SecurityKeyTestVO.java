package org.apache.seatunnel.web.spi.bean.vo.governance;

/** 算法自检输出，不代表链路加密已生效。 */
public record SecurityKeyTestVO(
        boolean passed,
        String operation,
        String output,
        String iv,
        long elapsedMillis,
        String message) {

    @Override
    public String toString() {
        return "SecurityKeyTestVO[passed=" + passed + ", operation=" + operation
                + ", elapsedMillis=" + elapsedMillis + "]";
    }
}
