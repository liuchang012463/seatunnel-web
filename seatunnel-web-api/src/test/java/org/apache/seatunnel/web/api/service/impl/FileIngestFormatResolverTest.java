package org.apache.seatunnel.web.api.service.impl;

import org.apache.seatunnel.web.common.enums.JobDefinitionMode;
import org.apache.seatunnel.web.common.enums.TaskType;
import org.apache.seatunnel.web.dao.entity.JobDefinitionContentEntity;
import org.apache.seatunnel.web.dao.repository.JobDefinitionContentDao;
import org.apache.seatunnel.web.spi.bean.vo.BatchJobDefinitionVO;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FileIngestFormatResolverTest {

    @Test
    void resolveHandlesMultiAndSingleDatapacksAndFormats() {
        String multiDatapack = "{\"datapack\":{\"packageResourceId\":123,\"packageName\":\"a.datapack\"}}";
        assertEquals("datapack", FileIngestFormatResolver.resolve(JobDefinitionMode.GUIDE_MULTI, multiDatapack));

        String singleDatapackPath = """
                {
                  "nodes": [{
                    "data": {
                      "nodeType": "source",
                      "config": {
                        "fileFormatType": "csv",
                        "fileResource": {
                          "logicalPath": "/offline-datapack-9c87a51e-4d37-47b5-a24c-cc8722317e0e/FORCE_UNIT.csv"
                        }
                      }
                    }
                  }]
                }
                """;
        assertEquals("datapack", FileIngestFormatResolver.resolve(JobDefinitionMode.GUIDE_SINGLE, singleDatapackPath));
        assertEquals("datapack", FileIngestFormatResolver.resolve(JobDefinitionMode.GUIDE_SINGLE,
                singleDatapackPath.replace("/offline-datapack-", "/_system/datapack/offline-datapack-")));

        String excelContent = """
                {"nodes":[{"data":{"nodeType":"source","config":{"fileFormatType":"excel"}}}]}
                """;
        assertEquals("excel", FileIngestFormatResolver.resolve(JobDefinitionMode.GUIDE_SINGLE, excelContent));

        String sqliteContent = """
                {"nodes":[{"data":{"nodeType":"source","config":{"fileFormatType":"sqlite","connectorType":"DuckDB"}}}]}
                """;
        assertEquals("sqlite", FileIngestFormatResolver.resolve(JobDefinitionMode.GUIDE_SINGLE, sqliteContent));

        String extensionFallback = """
                {"nodes":[{"data":{"nodeType":"source","config":{"fileResource":{"name":"sample.duckdb"}}}}]}
                """;
        assertEquals("duckdb", FileIngestFormatResolver.resolve(JobDefinitionMode.GUIDE_SINGLE, extensionFallback));
    }

    @Test
    void enrichPagePopulatesOnlyFileIngestRecordsInSingleBatchQuery() {
        BatchJobDefinitionVO fileIngestVo = new BatchJobDefinitionVO();
        fileIngestVo.setId(101L);
        fileIngestVo.setTaskType(TaskType.FILE_INGEST);
        fileIngestVo.setMode(JobDefinitionMode.GUIDE_SINGLE);

        BatchJobDefinitionVO batchVo = new BatchJobDefinitionVO();
        batchVo.setId(102L);
        batchVo.setTaskType(TaskType.BATCH);
        batchVo.setMode(JobDefinitionMode.GUIDE_SINGLE);

        JobDefinitionContentDao contentDao = Mockito.mock(JobDefinitionContentDao.class);
        when(contentDao.queryLatestByJobDefinitionIds(List.of(101L)))
                .thenReturn(Map.of(
                        101L,
                        JobDefinitionContentEntity.builder()
                                .jobDefinitionId(101L)
                                .definitionContent("{\"nodes\":[{\"data\":{\"nodeType\":\"source\",\"config\":{\"fileFormatType\":\"csv\"}}}]}")
                                .build()
                ));

        FileIngestFormatResolver.enrichPage(List.of(fileIngestVo, batchVo), contentDao);

        assertEquals("csv", fileIngestVo.getFileFormatType());
        assertNull(batchVo.getFileFormatType());
        verify(contentDao).queryLatestByJobDefinitionIds(List.of(101L));
    }
}
