package org.apache.seatunnel.web.spi.bean.vo.governance;

/** 仅供模拟鉴权测试使用的签名和时间戳。 */
public record ClientAuthTestSignatureVO(long timestamp, String signature) {

    @Override
    public String toString() {
        return "ClientAuthTestSignatureVO[timestamp=" + timestamp + "]";
    }
}
