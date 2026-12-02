package org.apache.seatunnel.web.spi.bean.vo.governance;


/** 转换能力矩阵中的一个来源和去向组合。 */
public record ProtocolMatrixCellVO(
        Long sourceProtocolId,
        Long targetProtocolId,
        boolean supported,
        long publishedRuleCount) {
}
