package org.apache.seatunnel.web.spi.bean.vo.governance;

/** 仅在创建或重置凭证时返回的响应。 */
public record ClientAuthIssuedVO(Long id, String appId, String appSecret) {

    @Override
    public String toString() {
        return "ClientAuthIssuedVO[id=" + id + ", appId=" + appId + "]";
    }
}
