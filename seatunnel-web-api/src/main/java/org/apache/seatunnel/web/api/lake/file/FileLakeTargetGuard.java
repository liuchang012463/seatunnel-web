package org.apache.seatunnel.web.api.lake.file;

import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.plugin.datasource.s3.client.ObjectStoragePathUtils;
import org.apache.seatunnel.web.common.utils.JSONUtils;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.JobDefinitionEntity;
import org.apache.seatunnel.web.dao.mapper.FileLakeConfigMapper;
import org.apache.seatunnel.web.dao.repository.JobDefinitionContentDao;
import org.apache.seatunnel.web.dao.repository.JobDefinitionDao;
import org.apache.seatunnel.web.spi.bean.dto.batch.BatchFileSyncJobSaveCommand;
import org.springframework.stereotype.Component;

import java.util.Objects;

@Component
@RequiredArgsConstructor
public class FileLakeTargetGuard {
    private final FileLakeConfigMapper configs;
    private final JobDefinitionDao definitions;
    private final JobDefinitionContentDao contents;

    public void validate(BatchFileSyncJobSaveCommand command, Long sinkId) {
        if (sinkId == null) {
            return;
        }
        var lake = configs.querySingleton();
        if (lake == null || !Objects.equals(sinkId, lake.getSystemDataSourceId())) {
            return;
        }
        String path = targetPath(JSONUtils.parseObject(JSONUtils.toJsonString(command.getWorkflow()), JsonNode.class));
        if (path == null || path.isBlank()) {
            throw new ServiceException("请选择文件数据湖的目标目录");
        }
        String target = ObjectStoragePathUtils.resolveWithinBase(lake.getBasePath(), path);
        var peers = definitions.listFileSyncBySinkDatasourceId(sinkId).stream()
                .filter(entry -> !Objects.equals(entry.getId(), command.getId())).toList();
        if (peers.isEmpty()) {
            return;
        }
        var latest = contents.queryLatestByJobDefinitionIds(peers.stream().map(JobDefinitionEntity::getId).toList());
        for (var existing : peers) {
            var content = latest.get(existing.getId());
            if (content == null) {
                continue;
            }
            String existingPath = targetPath(JSONUtils.parseObject(content.getDefinitionContent(), JsonNode.class));
            if (existingPath == null || existingPath.isBlank()) {
                continue;
            }
            String existingTarget = ObjectStoragePathUtils.normalizeAbsolute(existingPath);
            if ("/".equals(existingTarget)) {
                existingTarget = lake.getBasePath();
            }
            // Compare complete path segments, so /archive does not clash with /archive2.
            String one = ObjectStoragePathUtils.toDirectoryPrefix(target);
            String other = ObjectStoragePathUtils.toDirectoryPrefix(existingTarget);
            if (one.startsWith(other) || other.startsWith(one)) {
                throw new ServiceException("文件数据湖目标目录与文件同步任务「" + existing.getJobName()
                        + "」的目录 " + existingTarget + " 重叠，请选择独立目录");
            }
        }
    }

    private static String targetPath(JsonNode workflow) {
        if (workflow == null) {
            return null;
        }
        for (JsonNode node : workflow.path("nodes")) {
            var data = node.path("data");
            if ("sink".equals(data.path("nodeType").asText())) {
                return data.path("config").path("targetPath").asText(data.path("targetPath").asText(null));
            }
        }
        return null;
    }
}
