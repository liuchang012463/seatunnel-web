package org.apache.seatunnel.web.api.lake.file;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.seatunnel.plugin.datasource.s3.client.S3ObjectStorageClient;
import org.apache.seatunnel.plugin.datasource.s3.param.S3ConnectionParam;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.DataSource;
import org.apache.seatunnel.web.dao.entity.FileLakeConfig;
import org.apache.seatunnel.web.dao.mapper.FileLakeConfigMapper;
import org.apache.seatunnel.web.dao.repository.DataSourceDao;
import org.apache.seatunnel.web.spi.enums.DbType;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class FileLakeServiceTest {
    private static final String KEY_PROPERTY = "seatunnel.web.datasource.master-key";
    private final FileLakeConfigMapper configs = mock(FileLakeConfigMapper.class);
    private final DataSourceDao sources = mock(DataSourceDao.class);
    private final S3ObjectStorageClient storage = mock(S3ObjectStorageClient.class);
    private final FileLakeService service = new FileLakeService(
            configs, sources, mock(CurrentUserProvider.class), storage);
    private String previousMasterKey;

    @BeforeEach
    void key() {
        previousMasterKey = System.getProperty(KEY_PROPERTY);
        System.setProperty(KEY_PROPERTY, "fixture-file-lake-key");
    }

    @AfterEach
    void restoreKey() {
        if (previousMasterKey == null) {
            System.clearProperty(KEY_PROPERTY);
        } else {
            System.setProperty(KEY_PROPERTY, previousMasterKey);
        }
    }

    @Test
    void initialSaveRequiresSecretAndFailedTestDoesNotPersist() {
        assertFalse(service.get().configured());
        assertThrows(ServiceException.class, () -> service.save(request(null, true)));
        verifyNoInteractions(storage);
        when(storage.checkDataSourceConnectivity(any())).thenThrow(new IllegalStateException("private detail"));
        var result = service.test(request("fixture-password", true));
        assertEquals("CONNECTED_FAILED", result.connStatus());
        assertFalse(result.lastError().contains("private detail"));
        assertThrows(ServiceException.class, () -> service.save(request("fixture-password", true)));
        verify(configs, never()).insert(any(FileLakeConfig.class));
        verifyNoInteractions(sources);
    }

    @Test
    void createsAndUpdatesProjectionAndPreservesStoredSecret() throws Exception {
        when(storage.checkDataSourceConnectivity(any())).thenAnswer(call -> {
            S3ConnectionParam parameter = call.getArgument(0);
            assertEquals("http://web-store:9000", parameter.getEndpoint());
            assertEquals("fixture-password", parameter.secretKey());
            return true;
        });
        assertEquals("CONNECTED_SUCCESS", service.test(request("fixture-password", true)).connStatus());
        var first = service.save(request("fixture-password", true));
        var row = ArgumentCaptor.forClass(FileLakeConfig.class);
        var source = ArgumentCaptor.forClass(DataSource.class);
        verify(configs).insert(row.capture());
        verify(sources).insert(source.capture());
        DataSource projection = source.getValue();
        assertEquals(DbType.S3, projection.getDbType());
        assertTrue(projection.getSystemManaged());
        assertFalse(projection.getSourceEnabled());
        assertTrue(projection.getSinkEnabled());
        assertEquals(FileLakeService.SYSTEM_KEY, projection.getSystemKey());
        var mapper = new ObjectMapper();
        var projected = mapper.readTree(projection.getConnectionParams());
        assertEquals("STATIC", projected.path("credentialMode").asText());
        assertEquals("http://engine-store:9000", projected.path("runtimeEndpoint").asText());
        assertTrue(projected.path("pathStyleAccess").asBoolean());
        assertEquals(row.getValue().getSecretKey(), projected.path("secretKey").asText());
        assertFalse(projection.getConnectionParams().contains("fixture-password"));

        when(configs.querySingleton()).thenReturn(row.getValue());
        when(sources.queryBySystemKey(FileLakeService.SYSTEM_KEY)).thenReturn(projection);
        assertTrue(service.get().hasSecretKey());
        assertFalse(mapper.valueToTree(service.get()).has("secretKey"));
        assertEquals("CONNECTED_SUCCESS", service.test(request("", false)).connStatus());
        var second = service.save(request("", false));
        assertEquals(first.systemDataSourceId(), second.systemDataSourceId());
        assertFalse(second.mqNotifyEnabled());
        verify(sources).updateById(projection);
        var update = ArgumentCaptor.forClass(FileLakeConfig.class);
        verify(configs).updateById(update.capture());
        assertEquals(row.getValue().getSecretKey(), update.getValue().getSecretKey());
    }

    private static FileLakeService.Request request(String secret, boolean enableMq) {
        return new FileLakeService.Request("文件数据湖", "http://web-store:9000/", "http://engine-store:9000",
                "fixture", "/", null, null, "access", secret, enableMq);
    }
}
