package org.apache.seatunnel.web.api.lake.file;

import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.FileLakeConfig;
import org.apache.seatunnel.web.dao.entity.JobDefinitionContentEntity;
import org.apache.seatunnel.web.dao.entity.JobDefinitionEntity;
import org.apache.seatunnel.web.dao.mapper.FileLakeConfigMapper;
import org.apache.seatunnel.web.dao.repository.JobDefinitionContentDao;
import org.apache.seatunnel.web.dao.repository.JobDefinitionDao;
import org.apache.seatunnel.web.spi.bean.dto.batch.BatchFileSyncJobSaveCommand;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class FileLakeTargetGuardTest {
    @Test
    void refusesEqualAndNestedPathsButAllowsSiblingsAndEditingOwnTask() {
        var configs = mock(FileLakeConfigMapper.class);
        var definitions = mock(JobDefinitionDao.class);
        var contents = mock(JobDefinitionContentDao.class);
        var guard = new FileLakeTargetGuard(configs, definitions, contents);
        var lake = new FileLakeConfig();
        lake.setSystemDataSourceId(42L);
        lake.setBasePath("/raw");
        when(configs.querySingleton()).thenReturn(lake);
        var other = new JobDefinitionEntity();
        other.setId(99L);
        other.setJobName("另一个同步");
        when(definitions.listFileSyncBySinkDatasourceId(42L)).thenReturn(List.of(other));
        when(contents.queryLatestByJobDefinitionIds(List.of(99L))).thenReturn(Map.of(99L,
                JobDefinitionContentEntity.builder().definitionContent("""
                        {"nodes":[{"data":{"nodeType":"sink","config":{"targetPath":"/raw/orders"}}}]}
                        """).build()));

        for (String path : List.of("/raw/orders/", "/raw/orders/2026", "/")) {
            var error = assertThrows(ServiceException.class, () -> guard.validate(command(1L, path), 42L));
            assertTrue(error.getMessage().contains("另一个同步"));
        }
        assertDoesNotThrow(() -> guard.validate(command(1L, "/raw/orders_backup"), 42L));
        assertDoesNotThrow(() -> guard.validate(command(99L, "/raw/orders"), 42L));
        assertDoesNotThrow(() -> guard.validate(command(1L, "/raw/orders"), 43L));
    }

    private static BatchFileSyncJobSaveCommand command(long id, String path) {
        var command = new BatchFileSyncJobSaveCommand();
        command.setId(id);
        command.setWorkflow(Map.of("nodes", List.of(Map.of("data",
                Map.of("nodeType", "sink", "config", Map.of("targetPath", path))))));
        return command;
    }
}
