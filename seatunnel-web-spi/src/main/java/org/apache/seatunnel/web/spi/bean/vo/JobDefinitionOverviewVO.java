package org.apache.seatunnel.web.spi.bean.vo;

import java.util.List;

/** Read-only configuration projection. It never includes the editor's raw workflow or environment. */
public record JobDefinitionOverviewVO(List<TableMapping> tables, TableSelection selection, String hocon) {
    public record TableMapping(String source, String target) {}

    public record TableSelection(String mode, String keyword, String namespace, String sourceTopic, String targetTopic) {}
}
