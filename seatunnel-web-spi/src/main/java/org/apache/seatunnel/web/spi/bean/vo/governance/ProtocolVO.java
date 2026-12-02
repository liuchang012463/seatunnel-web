package org.apache.seatunnel.web.spi.bean.vo.governance;

import org.apache.seatunnel.web.spi.bean.vo.ConnectorParamMetaVO;

import java.util.List;

/** 协议目录及详情，数据源类型保留 S3 与 MinIO 的区别。 */
public record ProtocolVO(
        Long id,
        String code,
        String name,
        String category,
        String connectorName,
        String dbType,
        List<String> dataSourceTypes,
        String transportType,
        boolean supportSource,
        boolean supportSink,
        String defaultVersion,
        Long defaultSecurityKeyId,
        boolean builtIn,
        boolean enabled,
        Object parameters,
        String remark,
        long dataSourceCount,
        long taskCount,
        List<ConnectorParamMetaVO> connectorParameters) {
}
