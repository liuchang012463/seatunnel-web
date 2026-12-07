package org.apache.seatunnel.web.api.offlineimport;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DatapackPackageInspectorTest {

    @TempDir Path workDir;

    private DatapackPackageInspector inspector;
    private OfflineImportProperties properties;

    @BeforeEach
    void setUp() {
        properties = new OfflineImportProperties();
        inspector = new DatapackPackageInspector(properties);
    }

    @Test
    void decryptsValidDataAndReturnsOneFormSchema() throws Exception {
        byte[] encrypted = encrypt(payload("DATA", 2, "\"id\":1,\"name\":\"alpha\""), "secret".toCharArray());

        DatapackPackageInspector.Inspection result = inspector.inspect(encrypted, "secret".toCharArray());

        assertEquals("DATA", result.packageType());
        assertEquals(2, result.recordCount());
        assertEquals("FORM_A", result.forms().get(0).formCode());
        assertEquals(2, result.forms().get(0).recordCount());
        assertEquals(Arrays.asList("id", "name"), result.forms().get(0).fields());
        assertEquals(64, result.fingerprint().length());
    }

    @Test
    void rejectsWrongPasswordAndAuthenticatedCiphertextTampering() throws Exception {
        byte[] encrypted = encrypt(payload("DATA", 2, "\"id\":1,\"name\":\"alpha\""), "secret".toCharArray());
        assertThrows(IllegalArgumentException.class,
                () -> inspector.inspect(encrypted, "wrong".toCharArray()));

        encrypted[encrypted.length - 1] ^= 0x01;
        assertThrows(IllegalArgumentException.class,
                () -> inspector.inspect(encrypted, "secret".toCharArray()));
    }

    @Test
    void rejectsUnsupportedTypesCountMismatchAndMalformedLength() throws Exception {
        assertThrows(IllegalArgumentException.class, () -> inspector.inspect(
                encrypt(payload("FEEDBACK", 2, "\"id\":1,\"name\":\"alpha\""), "secret".toCharArray()),
                "secret".toCharArray()));
        assertThrows(IllegalArgumentException.class, () -> inspector.inspect(
                encrypt(payload("DATA", 1, "\"id\":1,\"name\":\"alpha\""), "secret".toCharArray()),
                "secret".toCharArray()));

        byte[] malformed = encrypt(payload("DATA", 2, "\"id\":1,\"name\":\"alpha\""), "secret".toCharArray());
        ByteBuffer.wrap(malformed, 33, 4).putInt(12);
        assertThrows(IllegalArgumentException.class,
                () -> inspector.inspect(malformed, "secret".toCharArray()));
    }

    @Test
    void enforcesConfiguredByteAndRecordLimitsAndClampsRuntimeBudget() throws Exception {
        properties.setDatapackMaxFileBytes(64);
        assertThrows(IllegalArgumentException.class,
                () -> inspector.inspect(new byte[65], "secret".toCharArray()));

        properties.setDatapackMaxFileBytes(8L * 1024 * 1024);
        properties.setDatapackMaxRecords(1);
        byte[] twoRecords = encrypt(payload("DATA", 2, "\"id\":1,\"name\":\"alpha\""), "secret".toCharArray());
        assertThrows(IllegalArgumentException.class,
                () -> inspector.inspect(twoRecords, "secret".toCharArray()));

        properties.setDatapackMaxFileBytes(100L * 1024 * 1024);
        assertTrue(properties.getDatapackMaxFileBytes() <= 32L * 1024 * 1024);
        assertTrue(properties.getDatapackMaxFileBytes() <= Runtime.getRuntime().maxMemory() / 256L);
        properties.setDatapackMaxRecords(500_000);
        assertEquals(50_000, properties.getDatapackMaxRecords());
    }

    @Test
    void appliesSeparateDiskBackedCsvArchiveLimitsWithoutAHeapClamp() throws Exception {
        properties.setDatapackMaxFileBytes(64);
        properties.setDatapackCsvMaxFileBytes(256L * 1024);
        assertTrue(properties.getDatapackMaxFileBytes() <= 64);

        String largeCsv = "id,name\r\n" + "x".repeat(128 * 1024) + ",sample\r\n";
        byte[] encrypted = encrypt(
                zip(csvManifest(List.of("orders.csv"), 1), List.of("orders.csv"), List.of(largeCsv)),
                "secret".toCharArray());
        ArchiveInspection inspection =
                inspectCsvArchive(encrypted, "secret".toCharArray());
        assertEquals(List.of("orders.csv"), inspection.fileNames());

        properties.setDatapackCsvMaxFileBytes(128L * 1024 * 1024);
        assertEquals(128L * 1024 * 1024, properties.getDatapackCsvMaxFileBytes());
        assertEquals(512L * 1024 * 1024, new OfflineImportProperties().getDatapackCsvMaxFileBytes());
        properties.setDatapackCsvMaxExpandedBytes(128L * 1024);
        assertThrows(IllegalArgumentException.class, () -> inspectCsvArchive(encrypted, "secret".toCharArray()));
        assertTrue(properties.getDatapackMaxFileBytes() <= 64);
    }

    @Test
    void listsAllManifestCsvFilesAndExtractsOnlyTheSelectedZeroRowCsv() throws Exception {
        List<String> names = new ArrayList<>();
        List<String> rows = new ArrayList<>();
        for (int index = 0; index < 8; index++) {
            names.add("table-" + index + ".csv");
            rows.add(index == 7 ? "id,name\r\n" : "id,name\r\n" + index + ",sample\r\n");
        }
        byte[] encrypted = encrypt(zip(csvManifest(names, 0), names, rows), "secret".toCharArray());

        ArchiveInspection inspection =
                inspectCsvArchive(encrypted, "secret".toCharArray());

        assertEquals(names, inspection.fileNames());
        assertEquals(64, inspection.fingerprint().length());
        SelectedCsv selected = extractCsv(
                encrypted, "secret".toCharArray(), inspection.fingerprint(), names.get(7));
        assertArrayEquals("id,name\r\n".getBytes(StandardCharsets.UTF_8), selected.content());
        assertEquals(Map.of("id", "long", "name", "string"), selected.schema());
        assertEquals("NULL_7fe4", selected.nullValue());
    }

    @Test
    void batchSelectsOnlyRequestedMembersInRequestOrder() throws Exception {
        List<String> names = List.of("teams.csv", "assets.csv", "aux.csv");
        List<String> rows = List.of("id,name\r\n1,team\r\n", "id,name\r\n2,asset\r\n", "id,name\r\n3,aux\r\n");
        byte[] encrypted = encrypt(zip(csvManifest(names, 1), names, rows), "secret".toCharArray());
        String fingerprint = inspector.fingerprint(encrypted);
        List<SelectedCsv> selected = extractCsvs(
                encrypted, "secret".toCharArray(), fingerprint, List.of("assets.csv", "teams.csv"));

        assertEquals(List.of("assets.csv", "teams.csv"),
                selected.stream().map(SelectedCsv::fileName).toList());
        assertArrayEquals(rows.get(1).getBytes(StandardCharsets.UTF_8), selected.get(0).content());
        assertArrayEquals(rows.get(0).getBytes(StandardCharsets.UTF_8), selected.get(1).content());
        assertThrows(IllegalArgumentException.class, () -> extractCsvs(
                encrypted, "secret".toCharArray(), fingerprint, List.of("teams.csv", "missing.csv")));
        assertThrows(IllegalArgumentException.class, () -> extractCsvs(
                encrypted, "secret".toCharArray(), fingerprint, List.of("teams.csv", "teams.csv")));
    }

    @Test
    void listsLightStaticAndExternalTablesButDoesNotExposeAttachments() throws Exception {
        String attachment = "attachments/formABC/record123/fieldFile/source.csv";
        String externalCsv = "record_uuid,fieldFile\r\nrecord123,formABC/record123/fieldFile/source.csv\r\n";
        byte[] encrypted = lightPackage(List.of("orders.csv"), List.of("orders.csv", "formABC.csv",
                        "attachments/", attachment),
                List.of("id,name\r\n1,sample\r\n", externalCsv, "", "opaque attachment"));

        ArchiveInspection inspection =
                inspectCsvArchive(encrypted, "secret".toCharArray());
        assertEquals(List.of("orders.csv", "formABC.csv"), inspection.fileNames());
        List<SelectedCsv> selected = extractCsvs(
                encrypted, "secret".toCharArray(), inspection.fingerprint(), List.of("formABC.csv", "orders.csv"));
        assertArrayEquals(externalCsv.getBytes(StandardCharsets.UTF_8), selected.getFirst().content());
        assertEquals(List.of("record_uuid", "fieldFile"), new ArrayList<>(selected.getFirst().schema().keySet()));
        assertEquals(Map.of("record_uuid", "string", "fieldFile", "string"), selected.getFirst().schema());
        assertEquals("long", selected.getLast().schema().get("id"));
        assertThrows(IllegalArgumentException.class, () -> extractCsv(
                encrypted, "secret".toCharArray(), inspection.fingerprint(), attachment));
    }

    @Test
    void acceptsLightPackagesExportingOnlyExternalTables() throws Exception {
        byte[] encrypted = lightPackage(List.of(), List.of("formABC.csv"), List.of("record_uuid,fieldFile\r\n"));
        assertEquals(List.of("formABC.csv"), inspectCsvArchive(encrypted, "secret".toCharArray()).fileNames());
    }

    @Test
    void lightExtensionStillRejectsMissingDuplicateAndUnlistedTablesAndUnsafeAttachments() throws Exception {
        byte[] missing = lightPackage(List.of("orders.csv"), List.of("orders.csv"), List.of(""));
        byte[] duplicate = lightPackage(List.of("formABC.csv"), List.of("formABC.csv"), List.of(""));
        byte[] unlisted = lightPackage(List.of(), List.of("formABC.csv", "undeclared.csv"), List.of("", ""));
        byte[] unsafe = lightPackage(List.of(), List.of("formABC.csv", "attachments/../unsafe.pdf"), List.of("", ""));
        byte[] malformedAttachment = lightPackage(List.of(), List.of("formABC.csv",
                "attachments/formABC/tooFew.pdf"), List.of("", "contents"));
        for (byte[] encrypted : List.of(missing, duplicate, unlisted, unsafe, malformedAttachment)) {
            assertThrows(IllegalArgumentException.class,
                    () -> inspectCsvArchive(encrypted, "secret".toCharArray()));
        }
    }

    @Test
    void mapsDecimalColumnsToSeaTunnelPrecisionAndScale() throws Exception {
        List<String> names = List.of("decimal.csv");
        byte[] encrypted = encrypt(zip(
                csvManifest(names, 0, true, 12, 2), names, List.of("id,name,amount\r\n")),
                "secret".toCharArray());
        ArchiveInspection inspection =
                inspectCsvArchive(encrypted, "secret".toCharArray());

        SelectedCsv selected = extractCsv(
                encrypted, "secret".toCharArray(), inspection.fingerprint(), names.get(0));
        assertEquals("decimal(12,2)", selected.schema().get("amount"));

        byte[] maximumPrecision = encrypt(zip(
                csvManifest(names, 0, true, 65, 30), names, List.of("id,name,amount\r\n")),
                "secret".toCharArray());
        ArchiveInspection maximumInspection =
                inspectCsvArchive(maximumPrecision, "secret".toCharArray());
        SelectedCsv maximumSelected = extractCsv(
                maximumPrecision, "secret".toCharArray(), maximumInspection.fingerprint(), names.get(0));
        assertEquals("decimal(65,30)", maximumSelected.schema().get("amount"));
    }

    @Test
    void rejectsMissingOrUnsupportedDecimalPrecisionAndScale() throws Exception {
        List<String> names = List.of("decimal.csv");
        String csv = "id,name,amount\r\n";
        byte[] unsupportedPrecision = encrypt(zip(
                csvManifest(names, 0, true, 66, 2), names, List.of(csv)), "secret".toCharArray());
        assertThrows(IllegalArgumentException.class,
                () -> inspectCsvArchive(unsupportedPrecision, "secret".toCharArray()));

        byte[] invalidScale = encrypt(zip(
                csvManifest(names, 0, true, 65, 31), names, List.of(csv)), "secret".toCharArray());
        assertThrows(IllegalArgumentException.class,
                () -> inspectCsvArchive(invalidScale, "secret".toCharArray()));

        byte[] missingPrecision = encrypt(zip(
                csvManifest(names, 0, true, null, 2), names, List.of(csv)), "secret".toCharArray());
        assertThrows(IllegalArgumentException.class,
                () -> inspectCsvArchive(missingPrecision, "secret".toCharArray()));
    }

    @Test
    void rejectsUnlistedZipFilesAndUnsafeManifestPaths() throws Exception {
        List<String> names = List.of("orders.csv");
        List<String> rows = List.of("id\r\n");
        byte[] extraFile = encrypt(zipWithExtraFile(csvManifest(names, 0), names, rows), "secret".toCharArray());
        assertThrows(IllegalArgumentException.class,
                () -> inspectCsvArchive(extraFile, "secret".toCharArray()));

        List<String> traversal = List.of("../orders.csv");
        byte[] unsafe = encrypt(zip(csvManifest(traversal, 0), traversal, rows), "secret".toCharArray());
        assertThrows(IllegalArgumentException.class,
                () -> inspectCsvArchive(unsafe, "secret".toCharArray()));

        List<String> duplicate = List.of("orders.csv", "orders.csv");
        byte[] duplicateManifest = encrypt(zip(csvManifest(duplicate, 0), List.of("orders.csv"), rows), "secret".toCharArray());
        assertThrows(IllegalArgumentException.class,
                () -> inspectCsvArchive(duplicateManifest, "secret".toCharArray()));
    }

    @Test
    void rejectsTamperedTagAndDeletesTheUnauthenticatedZip() throws Exception {
        byte[] encrypted = lightPackage(List.of(), List.of("formABC.csv"), List.of("record_uuid,fieldFile\r\n"));
        encrypted[encrypted.length - 1] ^= 1;
        Path file = Files.write(workDir.resolve("encrypted.datapack"), encrypted);
        assertThrows(IllegalArgumentException.class, () -> inspector.openCsvArchive(file, "secret".toCharArray()));
        try (var files = Files.list(workDir)) {
            assertEquals(List.of(file), files.toList());
        }
    }

    @Test
    void rejectsOversizedAttachmentEvenWhenNotSelected() throws Exception {
        properties.setDatapackCsvMaxAttachmentBytes(3);
        byte[] encrypted = lightPackage(List.of(), List.of("formABC.csv",
                "attachments/formABC/record123/fieldFile/source.pdf"), List.of("record_uuid,fieldFile\r\n", "bytes"));
        assertThrows(IllegalArgumentException.class, () -> inspectCsvArchive(encrypted, "secret".toCharArray()));
    }

    private ArchiveInspection inspectCsvArchive(byte[] encrypted, char[] password) throws Exception {
        Path file = Files.createTempFile(workDir, "test-source-", ".datapack");
        try {
            Files.write(file, encrypted);
            try (var archive = inspector.openCsvArchive(file, password)) {
                return new ArchiveInspection(inspector.fingerprint(encrypted), archive.fileNames());
            }
        } finally {
            Files.deleteIfExists(file);
        }
    }

    private SelectedCsv extractCsv(byte[] encrypted, char[] password, String fingerprint, String name) throws Exception {
        return extractCsvs(encrypted, password, fingerprint, List.of(name)).getFirst();
    }

    private List<SelectedCsv> extractCsvs(byte[] encrypted, char[] password,
                                         String fingerprint, List<String> names) throws Exception {
        assertEquals(inspector.fingerprint(encrypted), fingerprint);
        Path file = Files.createTempFile(workDir, "test-source-", ".datapack");
        try {
            Files.write(file, encrypted);
            try (var archive = inspector.openCsvArchive(file, password)) {
                List<SelectedCsv> result = new ArrayList<>();
                for (var selection : archive.extractCsvs(names)) {
                    try (var input = archive.openCsv(selection)) {
                        result.add(new SelectedCsv(selection.fileName(), input.readAllBytes(),
                                selection.schema(), selection.nullValue()));
                    }
                }
                return result;
            }
        } finally {
            Files.deleteIfExists(file);
        }
    }

    private record ArchiveInspection(String fingerprint, List<String> fileNames) {
    }

    private record SelectedCsv(String fileName, byte[] content, Map<String, String> schema, String nullValue) {
    }

    private byte[] payload(String packageType, int declaredCount, String firstValues) {
        String secondRecord = firstValues.replace("id\":1", "id\":2").replace("alpha", "beta");
        String json = "{\"packageId\":\"pkg-1\",\"packageType\":\"" + packageType
                + "\",\"protocolVersion\":\"1\",\"sourceVersion\":1,"
                + "\"recordCounts\":{\"FORM_A\":" + declaredCount + "},\"records\":["
                + "{\"formCode\":\"FORM_A\",\"values\":{" + firstValues + "}},"
                + "{\"formCode\":\"FORM_A\",\"values\":{" + secondRecord + "}}]}";
        return json.getBytes(StandardCharsets.UTF_8);
    }

    private byte[] encrypt(byte[] plaintext, char[] password) throws Exception {
        byte[] salt = new byte[16];
        Arrays.fill(salt, (byte) 7);
        byte[] iv = new byte[12];
        Arrays.fill(iv, (byte) 3);
        PBEKeySpec keySpec = new PBEKeySpec(password, salt, 120000, 128);
        byte[] key = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(keySpec).getEncoded();
        keySpec.clearPassword();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
        byte[] ciphertext = cipher.doFinal(plaintext);
        ByteBuffer packageBytes = ByteBuffer.allocate(5 + salt.length + iv.length + 4 + ciphertext.length);
        packageBytes.put("DRPK1".getBytes(StandardCharsets.US_ASCII));
        packageBytes.put(salt);
        packageBytes.put(iv);
        packageBytes.putInt(ciphertext.length);
        packageBytes.put(ciphertext);
        Arrays.fill(key, (byte) 0);
        Arrays.fill(password, '\0');
        return packageBytes.array();
    }

    private byte[] csvManifest(List<String> fileNames, long rowCount) {
        return csvManifest(fileNames, rowCount, false, null, null);
    }

    private byte[] lightPackage(List<String> staticTables, List<String> entries, List<String> contents) throws Exception {
        String legacy = new String(csvManifest(staticTables, 1), StandardCharsets.UTF_8);
        String manifest = legacy.substring(0, legacy.length() - 1) + """
                ,"externalTables":[{"formKey":"formABC","formName":"调查表","schemaHash":"test-hash",
                "fileName":"formABC.csv","rowCount":1,"columns":["record_uuid","fieldFile"]}]}
                """;
        return encrypt(zip(manifest.getBytes(StandardCharsets.UTF_8), entries, contents), "secret".toCharArray());
    }

    private byte[] csvManifest(
            List<String> fileNames, long rowCount, boolean includeDecimal, Integer decimalPrecision, Integer decimalScale) {
        String decimalColumn = includeDecimal
                ? ", {\"ordinalPosition\":3,\"name\":\"amount\",\"type\":\"DECIMAL\",\"size\":"
                        + (decimalPrecision == null ? "null" : decimalPrecision)
                        + ",\"decimalDigits\":" + (decimalScale == null ? "null" : decimalScale)
                        + ",\"nullable\":true}"
                : "";
        String tables = fileNames.stream()
                .map(name -> "{\"fileName\":\"" + name + "\",\"rowCount\":" + rowCount
                        + ",\"columns\":[{\"ordinalPosition\":1,\"name\":\"id\",\"type\":\"BIGINT\","
                        + "\"size\":8,\"decimalDigits\":0,\"nullable\":false},"
                        + "{\"ordinalPosition\":2,\"name\":\"name\",\"type\":\"VARCHAR\","
                        + "\"size\":128,\"decimalDigits\":0,\"nullable\":true}"
                        + decimalColumn + "]}")
                .reduce((left, right) -> left + "," + right)
                .orElse("");
        return ("{\"packageId\":\"pkg-csv\",\"packageType\":\"TOTAL\",\"protocolVersion\":1,"
                + "\"sourceSiteCode\":\"source-1\",\"targetSiteCode\":\"target-1\",\"sourceVersion\":1,"
                + "\"generatedAt\":\"2026-11-13T08:00:00Z\",\"operatorName\":\"operator\","
                + "\"encryptionFormat\":\"DRPK1\",\"archiveFormat\":\"ZIP\","
                + "\"csvDialect\":\"RFC4180\",\"csvEncoding\":\"UTF-8\",\"csvBom\":false,"
                + "\"delimiter\":\",\",\"quoteCharacter\":\"\\\"\",\"quoteEscape\":\"\\\"\\\"\","
                + "\"nullValue\":\"NULL_7fe4\",\"lineEnding\":\"CRLF\","
                + "\"dateFormat\":\"yyyy-MM-dd\",\"dateTimeFormat\":\"yyyy-MM-dd HH:mm:ss.SSSSSSSSS\","
                + "\"decimalFormat\":\"plain\",\"createdMetadataFallback\":false,\"tables\":[" + tables + "]}")
                .getBytes(StandardCharsets.UTF_8);
    }

    private byte[] zip(byte[] manifest, List<String> fileNames, List<String> csvContents) throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(output, StandardCharsets.UTF_8)) {
            writeZipEntry(zip, "manifest.json", manifest);
            for (int index = 0; index < fileNames.size(); index++) {
                writeZipEntry(zip, fileNames.get(index), csvContents.get(index).getBytes(StandardCharsets.UTF_8));
            }
        }
        return output.toByteArray();
    }

    private byte[] zipWithExtraFile(byte[] manifest, List<String> fileNames, List<String> csvContents)
            throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(output, StandardCharsets.UTF_8)) {
            writeZipEntry(zip, "manifest.json", manifest);
            for (int index = 0; index < fileNames.size(); index++) {
                writeZipEntry(zip, fileNames.get(index), csvContents.get(index).getBytes(StandardCharsets.UTF_8));
            }
            writeZipEntry(zip, "unlisted.txt", new byte[] {1});
        }
        return output.toByteArray();
    }

    private void writeZipEntry(ZipOutputStream zip, String name, byte[] content) throws Exception {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(content);
        zip.closeEntry();
    }
}
