package org.apache.seatunnel.web.api.service.impl;

import org.apache.commons.lang3.StringUtils;
import org.apache.seatunnel.web.spi.bean.dto.command.GuideMultiJobContentCommand;
import org.apache.seatunnel.web.spi.bean.dto.command.JobDefinitionSaveCommand;
import org.apache.seatunnel.web.spi.bean.dto.config.GuideMultiJobContent;
import org.apache.seatunnel.web.spi.bean.vo.JobDefinitionOverviewVO;
import org.apache.seatunnel.web.spi.bean.vo.JobDefinitionOverviewVO.TableMapping;
import org.apache.seatunnel.web.spi.bean.vo.JobDefinitionOverviewVO.TableSelection;

import java.util.List;
import java.util.Objects;

final class JobDefinitionOverview {
    private JobDefinitionOverview() {}

    static JobDefinitionOverviewVO from(JobDefinitionSaveCommand command, String hocon) {
        return new JobDefinitionOverviewVO(tables(command), selection(command), hocon);
    }

    static TableSelection selection(JobDefinitionSaveCommand command) {
        if (!(command instanceof GuideMultiJobContentCommand multi) || multi.getContent() == null
                || multi.getContent().getDatapack() != null) {
            return null;
        }
        var content = multi.getContent();
        var source = content.getSource();
        var target = content.getTarget();
        var match = content.getTableMatch();
        String namespace = source == null ? null : StringUtils.isAnyBlank(source.getDatabase(), source.getSchemaName())
                ? StringUtils.defaultIfBlank(source.getDatabase(), source.getSchemaName())
                : source.getDatabase() + " / " + source.getSchemaName();
        return new TableSelection(match == null ? null : match.getMode(), match == null ? null : match.getKeyword(),
                namespace, source == null ? null : source.getTopic(), target == null ? null : target.getTopic());
    }

    static List<TableMapping> tables(JobDefinitionSaveCommand command) {
        if (!(command instanceof GuideMultiJobContentCommand multi) || multi.getContent() == null) {
            // Single-table and file tasks have source/target names in the existing definition summary.
            return List.of();
        }
        GuideMultiJobContent content = multi.getContent();
        var datapack = content.getDatapack();
        if (datapack != null) {
            if (datapack.getFiles() != null) {
                return datapack.getFiles().stream().filter(Objects::nonNull)
                        .filter(file -> StringUtils.isNotBlank(file.getFileName()))
                        .map(file -> new TableMapping(file.getFileName(),
                                StringUtils.substringBeforeLast(StringUtils.substringAfterLast(
                                        "/" + file.getFileName(), "/"), ".")))
                        .toList();
            }
            if (datapack.getMappings() != null) {
                return datapack.getMappings().stream().filter(Objects::nonNull)
                        .map(row -> new TableMapping(row.getFileName(), row.getTargetTable()))
                        .toList();
            }
            return List.of();
        }
        if (content.getTableMatch() == null || content.getTableMatch().getTables() == null) {
            return List.of();
        }
        if (content.getSource() != null
                && "MYSQL-CDC".equalsIgnoreCase(content.getSource().getPluginName())
                && StringUtils.equalsAny(content.getTableMatch().getMode(), "2", "4")) {
            // For MySQL CDC the pattern or database is authoritative, not the catalog's old snapshot.
            return List.of();
        }
        // The multi-table job routes selected tables to same-name targets unless it uses a shared topic.
        String topic = content.getTarget() == null ? null : content.getTarget().getTopic();
        return content.getTableMatch().getTables().stream().filter(StringUtils::isNotBlank)
                .map(table -> new TableMapping(table, StringUtils.defaultIfBlank(topic, table))).toList();
    }
}
