package org.apache.seatunnel.web.api.offlineimport;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.apache.seatunnel.web.api.controller.DatapackAttachmentController;
import org.apache.seatunnel.web.api.fileresource.storage.FileResourceStorageProvider;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.api.service.FileResourceService;
import org.apache.seatunnel.web.api.service.impl.OfflineImportTaskServiceImpl;
import org.apache.seatunnel.web.dao.entity.FileResource;
import org.apache.seatunnel.web.dao.entity.User;
import org.apache.seatunnel.web.dao.mapper.DatapackAttachmentMapper;
import org.apache.seatunnel.web.dao.repository.FileResourceDao;
import org.apache.seatunnel.web.spi.bean.dto.OfflineDatapackCsvBatchSelectDTO;
import org.apache.seatunnel.web.spi.bean.dto.OfflineDatapackCsvSelectDTO;
import org.apache.seatunnel.web.spi.bean.vo.FileResourceVO;
import org.flywaydb.core.Flyway;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.multipart.MultipartFile;

import javax.crypto.Cipher;
import javax.crypto.CipherOutputStream;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.DataOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class DatapackAttachmentImportTest {
    private static final String PNG_KEY = "formA/answer-01/image/照片.png";
    private static final String PDF_KEY = "formA/answer-01/document/附件.pdf";
    private static final String OTHER_KEY = "formB/answer-02/document/not-selected.pdf";
    private static final byte[] PNG = { (byte) 0x89, 0x50, 0x4e, 0x47, 1, 2, 3 };
    private static final byte[] PDF = "%PDF-1.4\nfixture".getBytes(StandardCharsets.UTF_8);
    private static final String CSV = "record_uuid,document,image\r\nanswer-01," + PDF_KEY + "," + PNG_KEY + "\r\n";
    private static final String SYSTEM_OBJECT = "resources/_system/datapack-attachments/";

    @TempDir Path fixtureDir;

    @Test
    void importsSelectedAttachmentsFromLargeArchiveAndSupportsIdempotentCrossUserDownloads() throws Exception {
        Path pack = preparePack(true, null);
        assertTrue(Files.size(pack) > 64L * 1024 * 1024);
        var database = new JdbcDataSource();
        database.setURL("jdbc:h2:mem:datapack_attachments;MODE=MySQL;DATABASE_TO_UPPER=false;DB_CLOSE_DELAY=-1");
        database.setUser("sa");
        Flyway.configure().dataSource(database).locations("classpath:db/migration/h2").load().migrate();
        var mapperConfig = new MybatisConfiguration();
        mapperConfig.setEnvironment(new Environment("test", new JdbcTransactionFactory(), database));
        mapperConfig.setMapUnderscoreToCamelCase(true);
        mapperConfig.addMapper(DatapackAttachmentMapper.class);
        var factory = new MybatisSqlSessionFactoryBuilder().build(mapperConfig);
        try (var session = factory.openSession(true)) {
            var mapper = session.getMapper(DatapackAttachmentMapper.class);
            var fixture = setup(pack, mapper);
            char[] password = password();
            var verified = fixture.service().inspectDatapackCsv(74L, password);
            assertArrayEquals(new char[password.length], password);
            assertEquals(List.of("static.csv", "formA.csv", "formB.csv"), verified.getFileNames());
            assertScratchEmpty(fixture.work());
            assertTrue(fixture.stored().isEmpty());

            var request = new OfflineDatapackCsvBatchSelectDTO();
            request.setFileResourceId(74L);
            request.setPassword(password());
            request.setPackageFingerprint(verified.getPackageFingerprint());
            request.setFileNames(List.of("formA.csv", "static.csv"));
            var batch = fixture.service().selectDatapackCsvBatch(request);
            assertEquals(Integer.valueOf(2), batch.getFirst().getAttachmentCount());
            assertNull(batch.getLast().getAttachmentCount());
            assertEquals(List.of("record_uuid", "document", "image"), batch.getFirst().getColumnNames());
            assertScratchEmpty(fixture.work());
            assertEquals(List.of(SYSTEM_OBJECT + PDF_KEY, SYSTEM_OBJECT + PNG_KEY),
                    fixture.stored().keySet().stream().sorted().toList());
            assertArrayEquals(PNG, fixture.stored().get(SYSTEM_OBJECT + PNG_KEY));
            assertArrayEquals(PDF, fixture.stored().get(SYSTEM_OBJECT + PDF_KEY));
            verify(fixture.files(), never()).upload(anyString(), any(MultipartFile[].class), any());

            // The second user has a valid session, but is not the package owner.
            var otherUser = new User();
            otherUser.setId(88);
            when(fixture.user().requireCurrentUser()).thenReturn(otherUser);
            var records = fixture.attachments().query("answer-01", "formA", null);
            assertEquals(2, records.size());
            var first = fixture.attachments().findForDownload(PDF_KEY);
            assertEquals(7, first.getCreateUserId());
            assertEquals(74L, first.getPackageResourceId());
            assertEquals(first.getId(), fixture.attachments().query(null, null, PDF_KEY).getFirst().id());
            assertTrue(fixture.attachments().query("answer-01", "formB", null).isEmpty());
            assertTrue(fixture.attachments().query(null, null, OTHER_KEY).isEmpty());

            var mvc = MockMvcBuilders.standaloneSetup(new DatapackAttachmentController(fixture.attachments())).build();
            mvc.perform(get("/api/v1/datapack-attachments").param("recordUuid", "answer-01").param("formKey", "formA"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.length()").value(2))
                    .andExpect(jsonPath("$.data[0].bucket").doesNotExist())
                    .andExpect(jsonPath("$.data[0].objectKey").doesNotExist());
            verifyDownload(mvc, get("/api/v1/datapack-attachments/{id}/download", first.getId()), PDF, "application/pdf");
            verifyDownload(mvc, get("/api/v1/datapack-attachments/download").param("storageKey", PNG_KEY), PNG, "image/png");

            mvc.perform(get("/api/v1/datapack-attachments/download").param("storageKey", OTHER_KEY))
                    .andExpect(status().isNotFound());

            // Import the same key again, through the single-selection path. H2 exercises the real UPSERT.
            var single = new OfflineDatapackCsvSelectDTO();
            single.setFileResourceId(74L);
            single.setPassword(password());
            single.setFileName("formA.csv");
            single.setPackageFingerprint("0".repeat(64));
            assertThrows(IllegalArgumentException.class, () -> fixture.service().selectDatapackCsv(single));
            assertScratchEmpty(fixture.work());
            single.setPassword(password());
            single.setPackageFingerprint(verified.getPackageFingerprint());
            assertEquals(Integer.valueOf(2), fixture.service().selectDatapackCsv(single).getAttachmentCount());
            assertEquals(first.getId(), fixture.attachments().findForDownload(PDF_KEY).getId());
            assertEquals(2, fixture.attachments().query("answer-01", null, null).size());
            assertScratchEmpty(fixture.work());
        }
    }

    @Test
    void rejectsUnsafeAttachmentPathAndClearsAllScratchFilesWithoutUploading() throws Exception {
        for (String key : List.of("attachments/../bad.txt", "attachments/formA/answer-01/short.pdf")) {
            Path pack = preparePack(false, key);
            var mapper = mock(DatapackAttachmentMapper.class);
            var fixture = setup(pack, mapper);
            assertThrows(IllegalArgumentException.class, () -> fixture.service().inspectDatapackCsv(74L, password()));
            assertScratchEmpty(fixture.work());
            verifyNoInteractions(mapper);
            assertTrue(fixture.stored().isEmpty());
        }
    }

    private static void verifyDownload(MockMvc mvc,
                                       org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request,
                                       byte[] expected, String mime) throws Exception {
        var initial = mvc.perform(request).andExpect(request().asyncStarted()).andReturn();
        mvc.perform(asyncDispatch(initial))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", mime))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Content-Disposition",
                        org.hamcrest.Matchers.containsString("filename*=UTF-8''")))
                .andExpect(content().bytes(expected));
    }

    private Fixture setup(Path pack, DatapackAttachmentMapper mapper) throws Exception {
        var user = mock(CurrentUserProvider.class);
        when(user.getCurrentUserId()).thenReturn(7);
        var storage = mock(FileResourceStorageProvider.class);
        when(storage.bucket()).thenReturn("platform-test");
        when(storage.objectKey(anyString())).thenAnswer(call -> "resources" + call.getArgument(0));
        doAnswer(call -> {
            String key = call.getArgument(0);
            if ("source.datapack".equals(key)) {
                Files.copy(pack, call.<OutputStream>getArgument(1));
            } else {
                call.<OutputStream>getArgument(1).write(storedByKey.get(key));
            }
            return null;
        }).when(storage).download(anyString(), any(OutputStream.class));

        when(storage.upload(anyString(), any(InputStream.class), anyLong(), anyString())).thenAnswer(call -> {
            byte[] contents = call.<InputStream>getArgument(1).readAllBytes();
            assertEquals(call.<Long>getArgument(2).longValue(), contents.length);
            storedByKey.put(call.getArgument(0), contents);
            return "etag";
        });
        var files = mock(FileResourceService.class);
        var input = new FileResourceVO();
        input.setName("source.datapack");
        input.setResourceType("FILE");
        when(files.get(74L)).thenReturn(input);
        when(files.uploadInternalResources(anyString(), any(MultipartFile[].class), any(String[].class))).thenAnswer(call -> {
            MultipartFile[] csvs = call.getArgument(1);
            var results = new java.util.ArrayList<FileResourceVO>();
            for (var csv : csvs) {
                try (var stream = csv.getInputStream()) {
                    if ("formA.csv".equals(csv.getOriginalFilename())) {
                        assertEquals(CSV, new String(stream.readAllBytes(), StandardCharsets.UTF_8));
                    }
                }
                var resource = new FileResourceVO();
                resource.setName(csv.getOriginalFilename());
                results.add(resource);
            }
            return results;
        });
        var resource = new FileResource();
        resource.setResourceType("FILE");
        resource.setOwnerId(7);
        resource.setStatus("READY");
        resource.setObjectKey("source.datapack");
        resource.setSize(Files.size(pack));
        var dao = mock(FileResourceDao.class);
        when(dao.queryById(74L)).thenReturn(resource);

        Path work = Files.createTempDirectory(fixtureDir, "work-");
        var settings = new OfflineImportProperties();
        settings.setWorkDir(work.toString());
        var service = new OfflineImportTaskServiceImpl();
        var attachments = new DatapackAttachmentService(mapper, storage, user);
        ReflectionTestUtils.setField(service, "currentUserProvider", user);
        ReflectionTestUtils.setField(service, "fileResourceService", files);
        ReflectionTestUtils.setField(service, "fileResourceDao", dao);
        ReflectionTestUtils.setField(service, "storageProvider", storage);
        ReflectionTestUtils.setField(service, "offlineImportProperties", settings);
        ReflectionTestUtils.setField(service, "datapackPackageInspector", new DatapackPackageInspector(settings));
        ReflectionTestUtils.setField(service, "datapackAttachmentService", attachments);
        return new Fixture(service, attachments, user, files, storedByKey, work);
    }

    private final Map<String, byte[]> storedByKey = new HashMap<>();

    private record Fixture(OfflineImportTaskServiceImpl service, DatapackAttachmentService attachments,
                           CurrentUserProvider user, FileResourceService files, Map<String, byte[]> stored, Path work) {
    }

    private static void assertScratchEmpty(Path path) throws Exception {
        try (var files = Files.list(path)) {
            assertEquals(0L, files.count());
        }
    }

    private Path preparePack(boolean large, String invalidEntry) throws Exception {
        Path plaintext = Files.createTempFile(fixtureDir, "fixture-", ".zip");
        try (var zip = new ZipOutputStream(Files.newOutputStream(plaintext), StandardCharsets.UTF_8)) {
            writeEntry(zip, "manifest.json", """
                    {"packageType":"TOTAL","protocolVersion":"1","encryptionFormat":"DRPK1",
                     "archiveFormat":"ZIP","csvDialect":"RFC4180","csvEncoding":"UTF-8","csvBom":false,
                     "delimiter":",","quoteCharacter":"\\"","quoteEscape":"\\"\\"","nullValue":"NULL_fixture",
                     "dateFormat":"yyyy-MM-dd","dateTimeFormat":"yyyy-MM-dd HH:mm:ss",
                     "tables":[{"fileName":"static.csv","rowCount":0,
                                "columns":[{"ordinalPosition":1,"name":"n","type":"BIGINT"}]}],
                     "externalTables":[
                       {"formKey":"formA","fileName":"formA.csv","rowCount":1,"columns":["record_uuid","document","image"]},
                       {"formKey":"formB","fileName":"formB.csv","rowCount":1,"columns":["record_uuid","document"]}]}
                    """.getBytes(StandardCharsets.UTF_8));
            writeEntry(zip, "formA.csv", CSV.getBytes(StandardCharsets.UTF_8));
            writeEntry(zip, "formB.csv", ("record_uuid,document\r\nanswer-02," + OTHER_KEY).getBytes(StandardCharsets.UTF_8));
            writeEntry(zip, "static.csv", "n\r\n".getBytes(StandardCharsets.UTF_8));
            writeEntry(zip, "attachments/" + PDF_KEY, PDF);
            writeEntry(zip, "attachments/" + PNG_KEY, PNG);
            writeEntry(zip, "attachments/" + OTHER_KEY, PDF);
            if (large) {
                zip.setLevel(Deflater.NO_COMPRESSION);
                byte[] chunk = new byte[64 * 1024];
                for (int member = 0; member < 4; member++) {
                    zip.putNextEntry(new ZipEntry("attachments/formB/answer-02/field" + member + "/large.bin"));
                    for (int part = 0; part < 17 * 16; part++) {
                        zip.write(chunk);
                    }
                    zip.closeEntry();
                }
            }
            if (invalidEntry != null) {
                writeEntry(zip, invalidEntry, PDF);
            }
        }

        Path result = Files.createTempFile(fixtureDir, "encrypted-", ".datapack");
        byte[] salt = new byte[16];
        byte[] iv = new byte[12];
        var random = new SecureRandom();
        random.nextBytes(salt);
        random.nextBytes(iv);
        var keySpec = new PBEKeySpec(password(), salt, 120000, 128);
        var key = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(keySpec).getEncoded();
        var cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
        try (var output = new DataOutputStream(Files.newOutputStream(result))) {
            output.write("DRPK1".getBytes(StandardCharsets.US_ASCII));
            output.write(salt);
            output.write(iv);
            output.writeInt(Math.toIntExact(Files.size(plaintext) + 16));
            try (var encrypted = new CipherOutputStream(output, cipher)) {
                Files.copy(plaintext, encrypted);
            }
        } finally {
            Files.deleteIfExists(plaintext);
        }
        return result;
    }

    private static void writeEntry(ZipOutputStream zip, String name, byte[] content) throws Exception {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(content);
        zip.closeEntry();
    }

    private static char[] password() {
        return "test-password".toCharArray();
    }
}
