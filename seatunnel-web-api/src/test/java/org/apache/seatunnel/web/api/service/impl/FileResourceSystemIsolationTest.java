package org.apache.seatunnel.web.api.service.impl;

import org.apache.seatunnel.web.api.fileresource.FileResourcePathUtils;
import org.apache.seatunnel.web.api.fileresource.storage.FileResourceStorageProvider;
import org.apache.seatunnel.web.api.fileresource.storage.StorageObjectMetadata;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.core.fileresource.FileResourceReference;
import org.apache.seatunnel.web.dao.entity.FileResource;
import org.apache.seatunnel.web.dao.repository.FileResourceDao;
import org.apache.seatunnel.web.spi.bean.dto.FileResourceDirectoryDTO;
import org.apache.seatunnel.web.spi.bean.dto.FileResourceMultipartUploadRequestDTO;
import org.apache.seatunnel.web.spi.bean.vo.FileResourceVO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class FileResourceSystemIsolationTest {
    private static final int OWNER = 7;
    private static final String LEGACY = "/offline-datapack-1840f7df-f2a7-44c0-a365-1865aae240b5";
    private static final String INTERNAL = FileResourcePathUtils.datapackDirectory(
            UUID.fromString("27549e23-8502-4170-8287-7af71925a72c"));
    private static final String ATTACHMENTS = "/_system/datapack-attachments";
    private static final byte[] CSV = "id,name\r\n1,order\r\n".getBytes(StandardCharsets.UTF_8);

    private final Map<String, FileResource> rows = new HashMap<>();
    private final Map<String, byte[]> objects = new HashMap<>();
    private final FileResourceStorageProvider storage = mock(FileResourceStorageProvider.class);
    private final FileUploadRecordPersistenceService history = mock(FileUploadRecordPersistenceService.class);
    private final FileResourceServiceImpl service = new FileResourceServiceImpl();

    @BeforeEach
    void setUp() throws Exception {
        FileResourceDao dao = mock(FileResourceDao.class);
        CurrentUserProvider user = mock(CurrentUserProvider.class);
        when(user.getCurrentUserId()).thenReturn(OWNER);
        when(dao.queryActiveByOwnerId(OWNER)).thenAnswer(call -> rows.values().stream()
                .filter(row -> "READY".equals(row.getStatus())).toList());
        when(dao.queryByOwnerAndLogicalPath(eq(OWNER), anyString())).thenAnswer(call -> rows.get(call.getArgument(1)));
        when(dao.queryById(anyLong())).thenAnswer(call -> rows.values().stream()
                .filter(row -> row.getId().equals(call.getArgument(0))).findFirst().orElse(null));
        when(dao.insert(any(FileResource.class))).thenAnswer(call -> {
            FileResource row = call.getArgument(0);
            rows.put(row.getLogicalPath(), row);
            return 1;
        });
        when(storage.providerType()).thenReturn("S3_COMPATIBLE");
        when(storage.bucket()).thenReturn("test-bucket");
        when(storage.objectKey(anyString())).thenAnswer(call -> "resources" + call.getArgument(0));
        when(storage.upload(anyString(), any(InputStream.class), anyLong(), anyString())).thenAnswer(call -> {
            objects.put(call.getArgument(0), call.<InputStream>getArgument(1).readAllBytes());
            return "etag";
        });
        doAnswer(call -> {
            objects.remove(call.getArgument(0));
            return null;
        }).when(storage).delete(anyString());
        when(storage.head(anyString())).thenAnswer(call -> {
            byte[] data = objects.get(call.getArgument(0));
            return data == null ? null : new StorageObjectMetadata((long) data.length, "text/csv", "etag");
        });
        doAnswer(call -> {
            call.<OutputStream>getArgument(1).write(objects.get(call.getArgument(0)));
            return null;
        }).when(storage).download(anyString(), any(OutputStream.class));
        when(storage.executionReference(anyString())).thenAnswer(call -> new FileResourceReference(
                "S3_COMPATIBLE", "http://localhost:9000", "us-east-1", "test-bucket", "/resources",
                call.getArgument(0), "STATIC", "fixture", "fixture", true));

        ReflectionTestUtils.setField(service, "fileResourceDao", dao);
        ReflectionTestUtils.setField(service, "storageProvider", storage);
        ReflectionTestUtils.setField(service, "fileUploadRecordPersistenceService", history);
        ReflectionTestUtils.setField(service, "currentUserProvider", user);
    }

    @Test
    void userUploadWritesHistoryWithoutRegisteringMqNotification() {
        TransactionSynchronizationManager.initSynchronization();
        try {
            var results = service.upload("/", new MultipartFile[]{csv("orders.csv")}, null);
            assertEquals("/orders.csv", results.getFirst().getLogicalPath());
            verify(history).insert(any());
            assertTrue(TransactionSynchronizationManager.getSynchronizations().isEmpty());
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void singleAndBatchInternalRowsStayUsableByIdWithoutHistoryOrMq() {
        seed(1L, LEGACY, "DIRECTORY");
        FileResource legacyCsv = seed(2L, LEGACY + "/old.csv", "FILE");
        seed(3L, "/offline-datapack-notes", "DIRECTORY");
        seed(4L, "/_system-notes", "DIRECTORY");
        seed(5L, "/system", "DIRECTORY");
        // Before the namespace was reserved, a user could have uploaded objects at these paths.
        seed(6L, "/_system", "FILE");
        seed(7L, "/_system/datapack", "FILE");
        seed(8L, ATTACHMENTS, "DIRECTORY");
        seed(9L, ATTACHMENTS + "/form/answer/field/attachment.pdf", "FILE");
        FileResourceVO one = service.uploadInternalResources(INTERNAL,
                new MultipartFile[]{csv("one.csv")}, null).getFirst();
        var batch = service.uploadInternalResources(FileResourcePathUtils.datapackDirectory(UUID.randomUUID()),
                new MultipartFile[]{csv("two.csv"), csv("three.csv")}, null);
        assertEquals(List.of("two.csv", "three.csv"), batch.stream().map(FileResourceVO::getName).toList());
        assertEquals(INTERNAL + "/one.csv", one.getLogicalPath());
        assertEquals(List.of("_system-notes", "offline-datapack-notes", "system"),
                service.list("/").stream().map(FileResourceVO::getName).toList());
        assertTrue(service.list("/_SYSTEM/datapack").isEmpty());
        assertTrue(service.list(ATTACHMENTS).isEmpty());
        assertThrows(ServiceException.class, () -> service.delete(9L));
        assertTrue(service.list(LEGACY + "/").isEmpty());
        for (Long id : List.of(legacyCsv.getId(), one.getId(), batch.getFirst().getId(), batch.getLast().getId())) {
            FileResourceVO file = service.get(id);
            assertEquals(file.getObjectKey(), service.resolve(id).getObjectKey());
            assertTrue(service.preview(id, null).toString().contains("order"));
        }
        verifyNoInteractions(history);
        verify(storage, never()).createDirectory(anyString());
    }

    @Test
    void rejectsUserWritesIncludingRelativePathsThatCrossIntoSystemAreas() {
        FileResource hidden = seed(1L, INTERNAL + "/orders.csv", "FILE");
        FileResourceDirectoryDTO directory = new FileResourceDirectoryDTO();
        directory.setPath("/_SYSTEM/new");
        assertThrows(ServiceException.class, () -> service.createDirectory(directory));
        assertThrows(ServiceException.class, () -> service.upload(INTERNAL, new MultipartFile[]{csv("orders.csv")}, null));
        assertThrows(ServiceException.class, () -> service.upload("/", new MultipartFile[]{csv("orders.csv")},
                new String[]{LEGACY.substring(1) + "/new.csv"}));
        assertThrows(ServiceException.class, () -> service.upload("/", new MultipartFile[]{csv("orders.csv")},
                new String[]{"_system/datapack/orders.csv"}));
        FileResourceMultipartUploadRequestDTO multipart = new FileResourceMultipartUploadRequestDTO();
        multipart.setPath("/");
        multipart.setRelativePath("_system/datapack/orders.csv");
        multipart.setSize(50L);
        assertThrows(ServiceException.class, () -> service.initiateMultipartUpload(multipart));
        assertThrows(ServiceException.class, () -> service.delete(hidden.getId()));
        assertThrows(ServiceException.class,
                () -> service.uploadInternalResources("/_system/other", new MultipartFile[]{csv("new.csv")}, null));
        assertThrows(ServiceException.class,
                () -> service.uploadInternalResources(LEGACY, new MultipartFile[]{csv("new.csv")}, null));
        verify(storage, never()).ensureBucket();
        verifyNoInteractions(history);
    }

    @Test
    void failedInternalBatchCompensatesWithoutHistoryOrMq() {
        when(storage.upload(eq("resources" + INTERNAL + "/second.csv"),
                any(InputStream.class), anyLong(), anyString())).thenThrow(new IllegalStateException("fixture PUT failed"));
        assertThrows(ServiceException.class, () -> service.uploadInternalResources(INTERNAL,
                new MultipartFile[]{csv("first.csv"), csv("second.csv")}, null));
        assertFalse(objects.containsKey("resources" + INTERNAL + "/first.csv"));
        assertEquals("DELETED", rows.get(INTERNAL + "/first.csv").getStatus());
        assertTrue(service.list("/").isEmpty());
        verifyNoInteractions(history);
    }

    private static MockMultipartFile csv(String name) {
        return new MockMultipartFile("files", name, "text/csv", CSV);
    }

    private FileResource seed(Long id, String path, String type) {
        FileResource row = new FileResource();
        row.setId(id);
        row.setOwnerId(OWNER);
        row.setLogicalPath(path);
        row.setObjectKey("resources" + path);
        row.setName(FileResourcePathUtils.name(path));
        row.setResourceType(type);
        row.setStatus("READY");
        rows.put(path, row);
        if ("FILE".equals(type)) {
            objects.put(row.getObjectKey(), CSV);
        }
        return row;
    }
}
