package org.apache.seatunnel.web.spi.bean.vo.governance;
/** 仅创建/轮换响应携带 AES Base64 材料。 */
public record SecurityKeyIssuedVO(SecurityKeyVO key, String secretKeyBase64) {
    @Override public String toString() { return "SecurityKeyIssuedVO[key=" + key.id() + "]"; }
}
