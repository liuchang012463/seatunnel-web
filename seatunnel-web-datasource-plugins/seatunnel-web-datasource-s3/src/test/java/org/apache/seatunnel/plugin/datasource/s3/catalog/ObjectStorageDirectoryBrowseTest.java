package org.apache.seatunnel.plugin.datasource.s3.catalog;

import org.apache.seatunnel.plugin.datasource.s3.client.ObjectStorageClient;
import org.apache.seatunnel.plugin.datasource.s3.param.MinioConnectionParam;
import org.apache.seatunnel.plugin.datasource.s3.param.ObjectStorageConnectionParam;
import org.apache.seatunnel.plugin.datasource.s3.param.S3ConnectionParam;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ObjectStorageDirectoryBrowseTest {
    @Test
    void s3AndMinioExposeAnEmptyRootAndParentsOnlyWithinTheirPrefix() {
        for (ObjectStorageConnectionParam param : List.of(new S3ConnectionParam(), new MinioConnectionParam())) {
            param.setBasePath("/team/reports");
            var client = mock(ObjectStorageClient.class);
            when(client.listEntries(eq(param), anyString())).thenReturn(List.of());
            var catalog = new ObjectStorageCatalog(param, client);
            var root = catalog.browse("/");
            assertEquals("/team/reports", root.rootPath());
            assertEquals(root.rootPath(), root.currentPath());
            assertNull(root.parentPath());
            assertEquals(List.of(), root.entries());
            assertEquals(root.rootPath(), catalog.browse("/team/reports/daily").parentPath());
            assertEquals("/team/reports/daily", catalog.browse("/team/reports/daily/nested").parentPath());
            assertThrows(IllegalArgumentException.class, () -> catalog.browse("/team/reports-archive"));
            assertThrows(IllegalArgumentException.class, () -> catalog.browse("/team/reports/../archive"));
            verify(client, times(3)).listEntries(eq(param), anyString());
        }
    }
}
