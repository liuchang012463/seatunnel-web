package org.apache.seatunnel.web.api.log;

import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.common.enums.JobStatus;
import org.apache.seatunnel.web.dao.entity.JobInstance;
import org.apache.seatunnel.web.dao.repository.JobInstanceDao;
import org.apache.seatunnel.web.dao.repository.StreamingJobInstanceDao;
import org.apache.seatunnel.web.engine.client.rest.SeaTunnelRestClient;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
import org.h2.jdbcx.JdbcDataSource;
import org.springframework.test.util.ReflectionTestUtils;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.junit.jupiter.api.extension.ExtendWith;

import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.StandardOpenOption;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class JobLogServiceTest {

    @Mock
    private JobInstanceDao jobInstanceDao;

    @Mock
    private StreamingJobInstanceDao streamingJobInstanceDao;

    @Mock
    private SeaTunnelRestClient seaTunnelRestClient;

    @Spy
    private JobLogParser jobLogParser = new JobLogParser();

    @InjectMocks
    private JobLogService jobLogService;

    @TempDir
    Path tempDir;

    private SharedJobLogStore store;

    @BeforeEach
    void useSharedArchive() {
        JdbcDataSource database = new JdbcDataSource();
        database.setURL("jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1");
        org.springframework.jdbc.datasource.init.ResourceDatabasePopulator schema =
                new org.springframework.jdbc.datasource.init.ResourceDatabasePopulator(
                        new org.springframework.core.io.ClassPathResource(
                                "db/migration/h2/V1_0_66__create_job_log_archive.sql"));
        schema.execute(database);
        store = new SharedJobLogStore(database);
        ReflectionTestUtils.setField(jobLogService, "logStore", store);
    }

    private String archived(long id) throws Exception {
        SharedJobLogStore.Key key = new SharedJobLogStore.Key(JobMode.BATCH, id);
        try (var input = store.open(key, store.size(key))) {
            return new String(input.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    @Test
    void persistsEngineSnapshotOnceByContentHashAndReturnsCompleteDocument() throws Exception {
        Path logPath = tempDir.resolve("job-1.log");
        Files.writeString(logPath, "[2026-08-05 10:00:00] [INFO] submit\n", StandardCharsets.UTF_8);

        JobInstance instance = JobInstance.builder()
                .id(1L)
                .jobDefinitionId(10L)
                .clientId(2L)
                .engineJobId("engine-1")
                .jobStatus(JobStatus.FINISHED)
                .runtimeConfig("source { plugin = Jdbc }")
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(1L)).thenReturn(instance);
        CountDownLatch fetched = new CountDownLatch(1);
        when(seaTunnelRestClient.writeMasterJobLogFile(eq(2L), eq("engine-1"), any(OutputStream.class)))
                .thenAnswer(invocation -> {
                    OutputStream output = invocation.getArgument(2);
                    byte[] bytes = "engine failure: connection refused".getBytes(StandardCharsets.UTF_8);
                    output.write(bytes);
                    fetched.countDown();
                    return (long) bytes.length;
                });

        jobLogService.persistEngineLog(1L, JobMode.BATCH);
        jobLogService.persistEngineLog(1L, JobMode.BATCH);
        assertTrue(fetched.await(2, TimeUnit.SECONDS));
        awaitCollectionFinished(1L);

        String stored = archived(1L);
        assertTrue(stored.contains("submit"));
        assertTrue(stored.contains("engine failure: connection refused"));
        assertEquals(1, count(stored, "=== SEA TUNNEL ENGINE LOG SNAPSHOT"));
        assertTrue(jobLogService.getFullContent(1L, JobMode.BATCH).contains("engine failure"));
        verify(seaTunnelRestClient, times(1))
                .writeMasterJobLogFile(eq(2L), eq("engine-1"), any(OutputStream.class));
    }

    @Test
    void appendsOnlyNewEngineLogBytesAndPacesActiveCollectionButRunsTerminalCollection() throws Exception {
        Path logPath = tempDir.resolve("job-7.log");
        Files.writeString(logPath, "web start\n", StandardCharsets.UTF_8);
        JobInstance instance = JobInstance.builder()
                .id(7L)
                .clientId(2L)
                .engineJobId("engine-7")
                .jobStatus(JobStatus.RUNNING)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(7L)).thenReturn(instance);
        AtomicReference<String> engineLog = new AtomicReference<>("first line\n");
        CountDownLatch firstFetchCompleted = new CountDownLatch(1);
        when(seaTunnelRestClient.writeMasterJobLogFile(eq(2L), eq("engine-7"), any(OutputStream.class)))
                .thenAnswer(invocation -> {
                    byte[] bytes = engineLog.get().getBytes(StandardCharsets.UTF_8);
                    ((OutputStream) invocation.getArgument(2)).write(bytes);
                    firstFetchCompleted.countDown();
                    return (long) bytes.length;
                });

        jobLogService.persistEngineLog(7L, JobMode.BATCH);
        jobLogService.persistEngineLog(7L, JobMode.BATCH);
        assertTrue(firstFetchCompleted.await(2, TimeUnit.SECONDS));
        awaitCollectionFinished(7L);
        verify(seaTunnelRestClient, times(1)).writeMasterJobLogFile(eq(2L), eq("engine-7"), any(OutputStream.class));

        instance.setJobStatus(JobStatus.FINISHED);
        engineLog.set("first line\nsecond line\n");
        jobLogService.persistFinalEngineLog(7L, JobMode.BATCH);
        jobLogService.persistFinalEngineLog(7L, JobMode.BATCH);

        String stored = archived(7L);
        assertEquals(1, stored.lines().filter(line -> line.contains("first line")).count());
        assertTrue(stored.contains("second line"));
        assertTrue(stored.contains("delta=true fromBytes="));
        verify(seaTunnelRestClient, times(3)).writeMasterJobLogFile(eq(2L), eq("engine-7"), any(OutputStream.class));
    }

    @Test
    void returnsTailAndSearchBeforeAMergedSlowEngineRefreshCompletes() throws Exception {
        Path logPath = tempDir.resolve("job-10.log");
        JobInstance instance = JobInstance.builder()
                .id(10L)
                .clientId(2L)
                .engineJobId("engine-10")
                .jobStatus(JobStatus.RUNNING)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(10L)).thenReturn(instance);

        CountDownLatch remoteReadStarted = new CountDownLatch(1);
        CountDownLatch releaseRemoteRead = new CountDownLatch(1);
        when(seaTunnelRestClient.writeMasterJobLogFile(eq(2L), eq("engine-10"), any(OutputStream.class)))
                .thenAnswer(invocation -> {
                    remoteReadStarted.countDown();
                    if (!releaseRemoteRead.await(5, TimeUnit.SECONDS)) {
                        throw new IllegalStateException("test did not release the Engine fixture");
                    }
                    return 0L;
                });

        FutureTask<JobLogTailResult> tailRequest = new FutureTask<>(
                () -> jobLogService.tail(10L, JobMode.BATCH, null, null));
        Thread requestThread = new Thread(tailRequest, "job-log-tail-test");
        requestThread.start();
        try {
            assertTrue(remoteReadStarted.await(2, TimeUnit.SECONDS));
            JobLogTailResult tail = tailRequest.get(500, TimeUnit.MILLISECONDS);
            assertEquals(JobLogAvailability.PENDING, tail.availability());
            assertEquals("", tail.content());

            JobLogSearchResult search = jobLogService.search(
                    10L, JobMode.BATCH, "missing", null, null, null, 1, 10);
            assertEquals(0L, search.total());
            jobLogService.persistEngineLog(10L, JobMode.BATCH);
            verify(seaTunnelRestClient, times(1)).writeMasterJobLogFile(eq(2L), eq("engine-10"), any(OutputStream.class));
        } finally {
            releaseRemoteRead.countDown();
            requestThread.join(1_000L);
            awaitCollectionFinished(10L);
        }
    }

    @Test
    void importsACompletedLegacyFrameWithoutDuplicatingIt() throws Exception {
        Path logPath = tempDir.resolve("job-11.log");
        Files.writeString(logPath, "web start\n", StandardCharsets.UTF_8);
        JobInstance instance = JobInstance.builder()
                .id(11L)
                .clientId(2L)
                .engineJobId("engine-11")
                .jobStatus(JobStatus.RUNNING)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(11L)).thenReturn(instance);

        AtomicReference<String> engineLog = new AtomicReference<>("first line\n");
        when(seaTunnelRestClient.writeMasterJobLogFile(eq(2L), eq("engine-11"), any(OutputStream.class)))
                .thenAnswer(invocation -> {
                    byte[] bytes = engineLog.get().getBytes(StandardCharsets.UTF_8);
                    ((OutputStream) invocation.getArgument(2)).write(bytes);
                    return (long) bytes.length;
                });

        writeLegacyNodeArchive(logPath, "engine-11", engineLog.get());
        engineLog.set("first line\nsecond line\n");
        String updatedSnapshot = engineLog.get();
        String hash = sha256(updatedSnapshot);
        String completedFrame = System.lineSeparator()
                + "=== SEA TUNNEL ENGINE LOG SNAPSHOT sha256=" + hash
                + " node=__master_shared_logs__ delta=true fromBytes=11 engineJobId=engine-11 ==="
                + System.lineSeparator()
                + "second line\n"
                + System.lineSeparator()
                + "=== END SEA TUNNEL ENGINE LOG SNAPSHOT ==="
                + System.lineSeparator();
        Files.writeString(logPath, completedFrame, StandardCharsets.UTF_8, StandardOpenOption.APPEND);
        long lengthAfterInterruptedAppend = Files.size(logPath);

        jobLogService.persistFinalEngineLog(11L, JobMode.BATCH);

        String stored = archived(11L);
        assertEquals(lengthAfterInterruptedAppend, Files.size(logPath));
        assertEquals(1, count(stored, "second line"));
        assertEquals(1, count(stored, "sha256=" + hash));
        assertEquals(Files.readString(logPath), stored);
    }

    @Test
    void importsOnlyCompleteLegacyFramesBeforeAppendingTheUpdatedSnapshot() throws Exception {
        Path logPath = tempDir.resolve("job-12.log");
        Files.writeString(logPath, "web start\n", StandardCharsets.UTF_8);
        JobInstance instance = JobInstance.builder()
                .id(12L)
                .clientId(2L)
                .engineJobId("engine-12")
                .jobStatus(JobStatus.FINISHED)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(12L)).thenReturn(instance);

        AtomicReference<String> engineLog = new AtomicReference<>("first line\n");
        when(seaTunnelRestClient.writeMasterJobLogFile(eq(2L), eq("engine-12"), any(OutputStream.class)))
                .thenAnswer(invocation -> {
                    byte[] bytes = engineLog.get().getBytes(StandardCharsets.UTF_8);
                    ((OutputStream) invocation.getArgument(2)).write(bytes);
                    return (long) bytes.length;
                });

        writeLegacyNodeArchive(logPath, "engine-12", engineLog.get());
        Files.writeString(logPath, "web event after Engine output\n", StandardCharsets.UTF_8, StandardOpenOption.APPEND);

        engineLog.set("first line\nsecond line\n");
        String hash = sha256(engineLog.get());
        String incompleteFrame = System.lineSeparator()
                + "=== SEA TUNNEL ENGINE LOG SNAPSHOT sha256=" + hash
                + " node=__master_shared_logs__ delta=true fromBytes=11 engineJobId=engine-12 ==="
                + System.lineSeparator()
                + "second line\n";
        Files.writeString(logPath, incompleteFrame, StandardCharsets.UTF_8, StandardOpenOption.APPEND);

        jobLogService.persistFinalEngineLog(12L, JobMode.BATCH);

        String stored = archived(12L);
        assertTrue(stored.startsWith("web start\n"));
        assertTrue(stored.contains("web event after Engine output"));
        assertEquals(1, count(stored, "first line"));
        assertEquals(1, count(stored, "second line"));
        assertEquals(1, count(stored, "sha256=" + hash));
        assertEquals(2, count(stored, "=== END SEA TUNNEL ENGINE LOG SNAPSHOT ==="));
        verify(seaTunnelRestClient, times(1)).writeMasterJobLogFile(eq(2L), eq("engine-12"), any(OutputStream.class));
    }

    @Test
    void analyzesTheBoundedLocalTailWhileEngineRefreshRunsInBackground() throws Exception {
        Path logPath = tempDir.resolve("job-13.log");
        StringBuilder content = new StringBuilder();
        for (int index = 0; index < JobLogFileReader.MAX_PAGE_LINES + 1; index++) {
            content.append("[2026-08-05 10:00:00] [INFO] submit started");
            if (index < JobLogFileReader.MAX_PAGE_LINES) {
                content.append(System.lineSeparator());
            }
        }
        Files.writeString(logPath, content, StandardCharsets.UTF_8);

        JobInstance instance = JobInstance.builder()
                .id(13L)
                .clientId(2L)
                .engineJobId("engine-13")
                .jobStatus(JobStatus.RUNNING)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(13L)).thenReturn(instance);

        CountDownLatch remoteReadStarted = new CountDownLatch(1);
        CountDownLatch releaseRemoteRead = new CountDownLatch(1);
        when(seaTunnelRestClient.writeMasterJobLogFile(eq(2L), eq("engine-13"), any(OutputStream.class)))
                .thenAnswer(invocation -> {
                    remoteReadStarted.countDown();
                    if (!releaseRemoteRead.await(5, TimeUnit.SECONDS)) {
                        throw new IllegalStateException("test did not release the Engine fixture");
                    }
                    return 0L;
                });

        FutureTask<JobLogAnalysisResult> analysisTask = new FutureTask<>(
                () -> jobLogService.analyze(13L, JobMode.BATCH));
        Thread requestThread = new Thread(analysisTask, "job-log-analysis-test");
        requestThread.start();
        try {
            assertTrue(remoteReadStarted.await(2, TimeUnit.SECONDS));
            JobLogAnalysisResult analysis = analysisTask.get(500, TimeUnit.MILLISECONDS);
            assertEquals(JobLogFileReader.MAX_PAGE_LINES, analysis.totalLines());
        } finally {
            releaseRemoteRead.countDown();
            requestThread.join(1_000L);
            awaitCollectionFinished(13L);
        }
    }

    @Test
    void searchesCompleteDocumentByKeywordAndLevel() throws Exception {
        Path logPath = tempDir.resolve("job-2.log");
        Files.writeString(logPath, """
                [2026-08-05 10:00:00] [INFO] submit started
                [2026-08-05 10:00:01] [ERROR] timeout while reading source
                [2026-08-05 10:00:02] [WARN] retry scheduled
                """, StandardCharsets.UTF_8);

        JobInstance instance = JobInstance.builder()
                .id(2L)
                .clientId(2L)
                .jobStatus(JobStatus.FINISHED)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(2L)).thenReturn(instance);

        JobLogSearchResult result = jobLogService.search(
                2L,
                JobMode.BATCH,
                "timeout",
                "ERROR",
                null,
                null,
                1,
                10
        );

        assertEquals(1, result.total());
        assertEquals(1, result.entries().size());
        assertTrue(result.entries().get(0).message().contains("timeout"));
    }

    @Test
    void tailsAndStreamsThePersistedDocument() throws Exception {
        Path logPath = tempDir.resolve("job-6.log");
        String content = "[2026-08-05 10:00:00] [INFO] first line\n"
                + "[2026-08-05 10:00:01] [ERROR] second line\n";
        Files.writeString(logPath, content, StandardCharsets.UTF_8);

        JobInstance instance = JobInstance.builder()
                .id(6L)
                .clientId(2L)
                .jobStatus(JobStatus.FINISHED)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(6L)).thenReturn(instance);

        JobLogTailResult tail = jobLogService.tail(6L, JobMode.BATCH, null, null);
        // A backend without the original local file can still page, search and download.
        Files.delete(logPath);
        assertEquals(content, jobLogService.tail(6L, JobMode.BATCH, null, null).content());
        assertEquals(1, jobLogService.search(6L, JobMode.BATCH, "second", null, null, null, 1, 10).total());
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        jobLogService.writeFullContent(6L, JobMode.BATCH, output);

        assertEquals(JobLogAvailability.RETAINED, tail.availability());
        assertEquals(content, tail.content());
        assertEquals(content, output.toString(StandardCharsets.UTF_8));
    }

    @Test
    void analyzesTheSameCompleteDocument() throws Exception {
        Path logPath = tempDir.resolve("job-3.log");
        Files.writeString(logPath, """
                [2026-08-05 10:00:00] [INFO] submit started
                [2026-08-05 10:00:01] [INFO] rows=10 bytes=2048
                [2026-08-05 10:00:02] [INFO] running source task
                [2026-08-05 10:00:03] [ERROR] connection refused
                """, StandardCharsets.UTF_8);

        JobInstance instance = JobInstance.builder()
                .id(3L)
                .clientId(2L)
                .jobStatus(JobStatus.FINISHED)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(3L)).thenReturn(instance);

        JobLogAnalysisResult analysis = jobLogService.analyze(3L, JobMode.BATCH);

        assertEquals(4, analysis.totalLines());
        assertEquals(1, analysis.operationRecords().size());
        assertEquals(1, analysis.dataSnapshots().size());
        assertEquals(1, analysis.executionFlow().size());
        assertEquals(1, analysis.errors().size());
        assertEquals("提交任务", analysis.operationRecords().get(0).operation());
        assertEquals("记录数据快照", analysis.dataSnapshots().get(0).operation());
        assertEquals("推进执行", analysis.executionFlow().get(0).operation());
    }

    @Test
    void groupsReplayIntoNamedSectionsAndKeepsNormalizedSteps() throws Exception {
        Path logPath = tempDir.resolve("job-4.log");
        Files.writeString(logPath, """
                [2026-08-05 10:00:00] [INFO] submit started
                [2026-08-05 10:00:01] [INFO] running source task
                [2026-08-05 10:00:03] [ERROR] connection refused
                """, StandardCharsets.UTF_8);

        JobInstance instance = JobInstance.builder()
                .id(4L)
                .clientId(2L)
                .jobStatus(JobStatus.FINISHED)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(4L)).thenReturn(instance);

        JobLogReplayResult replay = jobLogService.replay(4L, JobMode.BATCH);

        assertEquals(3, replay.totalSections());
        assertEquals(3, replay.totalSteps());
        assertEquals(3000L, replay.durationMs());
        assertEquals("任务操作", replay.sections().get(0).title());
        assertEquals(1L, replay.sections().get(0).steps().get(0).sequence());
        assertEquals("异常处理", replay.sections().get(2).title());
        assertEquals("记录异常", replay.sections().get(2).steps().get(0).operation());
        assertTrue(replay.sections().get(2).steps().get(0).detail().contains("connection refused"));
        assertEquals(1, replay.sections().get(2).steps().get(0).logs().size());
    }

    @Test
    void capsReplayStepsAtTenAndKeepsAllRawLogsInEachStep() throws Exception {
        Path logPath = tempDir.resolve("job-5.log");
        StringBuilder content = new StringBuilder();
        for (int index = 0; index < 15; index++) {
            content.append(switch (index % 3) {
                case 0 -> "[2026-08-05 10:00:00] [INFO] submit started";
                case 1 -> "[2026-08-05 10:00:01] [INFO] running source task";
                default -> "[2026-08-05 10:00:02] [ERROR] connection refused";
            }).append(System.lineSeparator());
        }
        Files.writeString(logPath, content, StandardCharsets.UTF_8);

        JobInstance instance = JobInstance.builder()
                .id(5L)
                .clientId(2L)
                .jobStatus(JobStatus.FINISHED)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(5L)).thenReturn(instance);

        JobLogReplayResult replay = jobLogService.replay(5L, JobMode.BATCH);

        assertTrue(replay.totalSteps() <= 10);
        assertEquals(15, replay.sections().stream()
                .flatMap(section -> section.steps().stream())
                .mapToInt(step -> step.logs().size())
                .sum());
        assertTrue(replay.sections().stream().allMatch(section -> section.steps().size() == 1));
    }

    @Test
    void downloadsThroughTheConfiguredEndpointOncePerRoundWithoutListingNodes() throws Exception {
        Path logPath = tempDir.resolve("job-20.log");
        Files.writeString(logPath, "web start\n", StandardCharsets.UTF_8);
        JobInstance instance = JobInstance.builder()
                .id(20L)
                .clientId(2L)
                .engineJobId("engine-20")
                .jobStatus(JobStatus.RUNNING)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(20L)).thenReturn(instance);
        AtomicReference<String> sharedLog = new AtomicReference<>("shared line one\n");
        when(seaTunnelRestClient.writeMasterJobLogFile(eq(2L), eq("engine-20"), any(OutputStream.class)))
                .thenAnswer(invocation -> {
                    byte[] bytes = sharedLog.get().getBytes(StandardCharsets.UTF_8);
                    ((OutputStream) invocation.getArgument(2)).write(bytes);
                    return (long) bytes.length;
                });

        jobLogService.persistEngineLog(20L, JobMode.BATCH);
        awaitCollectionFinished(20L);
        jobLogService.persistEngineLog(20L, JobMode.BATCH);
        awaitCollectionFinished(20L);
        verify(seaTunnelRestClient, times(1)).writeMasterJobLogFile(
                eq(2L), eq("engine-20"), any(OutputStream.class));

        instance.setJobStatus(JobStatus.FINISHED);
        sharedLog.set("shared line one\nshared line two\n");
        jobLogService.persistFinalEngineLog(20L, JobMode.BATCH);

        String stored = archived(20L);
        assertEquals(1, count(stored, "shared line one"));
        assertEquals(1, count(stored, "shared line two"));
        assertTrue(stored.contains("node=__master_shared_logs__"));
        assertTrue(stored.contains("delta=true fromBytes="));

        // A second read of the unchanged terminal file confirms the stable snapshot, then the
        // collected terminal stops contacting Engine at all.
        jobLogService.persistFinalEngineLog(20L, JobMode.BATCH);
        jobLogService.persistFinalEngineLog(20L, JobMode.BATCH);

        verify(seaTunnelRestClient, times(3)).writeMasterJobLogFile(
                eq(2L), eq("engine-20"), any(OutputStream.class));
        verify(seaTunnelRestClient, never()).jobLogFiles(anyLong(), anyString());
        verify(seaTunnelRestClient, never()).writeJobLogFile(
                anyLong(), anyString(), any(SeaTunnelRestClient.NodeLogFile.class), any(OutputStream.class));
    }

    @Test
    void reusesAVerifiedLegacyNodeCursor() throws Exception {
        Path logPath = tempDir.resolve("job-21.log");
        Files.writeString(logPath, "web start\n", StandardCharsets.UTF_8);
        JobInstance instance = JobInstance.builder()
                .id(21L)
                .clientId(2L)
                .engineJobId("engine-21")
                .jobStatus(JobStatus.FINISHED)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(21L)).thenReturn(instance);
        writeLegacyNodeArchive(logPath, "engine-21", "first line\n");

        when(seaTunnelRestClient.writeMasterJobLogFile(eq(2L), eq("engine-21"), any(OutputStream.class)))
                .thenAnswer(invocation -> {
                    byte[] bytes = "first line\nsecond line\n".getBytes(StandardCharsets.UTF_8);
                    ((OutputStream) invocation.getArgument(2)).write(bytes);
                    return (long) bytes.length;
                });
        jobLogService.persistFinalEngineLog(21L, JobMode.BATCH);

        String stored = archived(21L);
        assertEquals(1, count(stored, "first line"));
        assertEquals(1, count(stored, "second line"));
        assertTrue(stored.contains("delta=true fromBytes=11"));
        assertTrue(stored.contains("node=__master_shared_logs__"));
        verify(seaTunnelRestClient, times(1)).writeMasterJobLogFile(
                eq(2L), eq("engine-21"), any(OutputStream.class));
    }

    @Test
    void doesNotReuseAMismatchedLegacyNodeCursor() throws Exception {
        Path logPath = tempDir.resolve("job-22.log");
        Files.writeString(logPath, "web start\n", StandardCharsets.UTF_8);
        JobInstance instance = JobInstance.builder()
                .id(22L)
                .clientId(2L)
                .engineJobId("engine-22")
                .jobStatus(JobStatus.FINISHED)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(22L)).thenReturn(instance);
        writeLegacyNodeArchive(logPath, "engine-22", "old node content\n");

        when(seaTunnelRestClient.writeMasterJobLogFile(eq(2L), eq("engine-22"), any(OutputStream.class)))
                .thenAnswer(invocation -> {
                    byte[] bytes = "different shared content\n".getBytes(StandardCharsets.UTF_8);
                    ((OutputStream) invocation.getArgument(2)).write(bytes);
                    return (long) bytes.length;
                });
        jobLogService.persistFinalEngineLog(22L, JobMode.BATCH);

        String stored = archived(22L);
        assertEquals(1, count(stored, "old node content"));
        assertEquals(1, count(stored, "different shared content"));
        assertTrue(stored.contains("node=__master_shared_logs__"));
        // The prefix hash did not match, so the shared file is archived from its beginning.
        assertTrue(!stored.contains("delta=true fromBytes="));
    }

    @Test
    void downloadFailureKeepsTheArchivedContentAndCursorForTheNextRetry() throws Exception {
        Path logPath = tempDir.resolve("job-23.log");
        Files.writeString(logPath, "web start\n", StandardCharsets.UTF_8);
        JobInstance instance = JobInstance.builder()
                .id(23L)
                .clientId(2L)
                .engineJobId("engine-23")
                .jobStatus(JobStatus.FINISHED)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(23L)).thenReturn(instance);
        AtomicInteger attempts = new AtomicInteger();
        when(seaTunnelRestClient.writeMasterJobLogFile(eq(2L), eq("engine-23"), any(OutputStream.class)))
                .thenAnswer(invocation -> {
                    int attempt = attempts.incrementAndGet();
                    if (attempt == 2) {
                        throw new IllegalStateException("engine rest endpoint unavailable");
                    }
                    String content = attempt == 1 ? "first line\n" : "first line\nsecond line\n";
                    byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
                    ((OutputStream) invocation.getArgument(2)).write(bytes);
                    return (long) bytes.length;
                });

        jobLogService.persistFinalEngineLog(23L, JobMode.BATCH);
        String firstFetch = archived(23L);
        assertEquals(1, count(firstFetch, "first line"));

        jobLogService.persistFinalEngineLog(23L, JobMode.BATCH);
        assertEquals(firstFetch, archived(23L));

        jobLogService.persistFinalEngineLog(23L, JobMode.BATCH);
        String recovered = archived(23L);
        assertEquals(1, count(recovered, "first line"));
        assertEquals(1, count(recovered, "second line"));
        assertTrue(recovered.contains("delta=true fromBytes=11"));
        assertEquals(3, attempts.get());
    }

    private void writeLegacyNodeArchive(Path logPath, String engineJobId, String content) throws Exception {
        String node = "master:8080";
        String hash = sha256(content);
        Files.writeString(logPath, """

                === SEA TUNNEL ENGINE LOG SNAPSHOT sha256=%s node=%s engineJobId=%s ===
                %s
                === END SEA TUNNEL ENGINE LOG SNAPSHOT ===
                """.formatted(hash, node, engineJobId, content), StandardCharsets.UTF_8, StandardOpenOption.APPEND);
        String prefix = "node." + sha256(node);
        Path statePath = logPath.resolveSibling(logPath.getFileName() + ".engine-state");
        Files.writeString(statePath, """
                formatVersion=2
                terminalCollected=false
                %s.name=%s
                %s.bytes=%d
                %s.hash=%s
                """.formatted(prefix, node, prefix, content.getBytes(StandardCharsets.UTF_8).length, prefix, hash),
                StandardCharsets.UTF_8);
    }

    private long count(String value, String target) {
        return value.lines().filter(line -> line.contains(target)).count();
    }

    private void awaitCollectionFinished(long id) throws Exception {
        Set<?> queued = (Set<?>) ReflectionTestUtils.getField(JobLogService.class, "SCHEDULED_ENGINE_COLLECTIONS");
        SharedJobLogStore.Key key = new SharedJobLogStore.Key(JobMode.BATCH, id);
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (queued.contains(key) && System.nanoTime() < deadline) {
            Thread.sleep(10L);
        }
        assertTrue(!queued.contains(key), "Engine log collection still running");
    }

    @Test
    void pagesEarlyAndLateArchiveFailuresWithStackFramesAndSurroundingLines() throws Exception {
        Path logPath = tempDir.resolve("job-full-archive.log");
        try (var writer = Files.newBufferedWriter(logPath, StandardCharsets.UTF_8)) {
            for (int index = 1; index <= 20; index++) writer.write("[INFO] before " + index + "\r\n");
            writer.write("[ERROR] early failure password=not-for-display\r\n");
            writer.write("Caused by: java.sql.SQLException: bad table\r\n");
            for (int index = 1; index <= 100; index++) writer.write("\tat example.Writer.write(Writer.java:" + index + ")\r\n");
            for (int index = 1; index <= 20; index++) writer.write("[INFO] after " + index + "\r\n");
            // Hundreds of tables share one archive. Fill it past the tail and frontend page caps.
            String info = "[INFO] copied " + "x".repeat(250) + " rows\n";
            for (int table = 0; table < 100; table++) {
                for (int line = 0; line < 800; line++) writer.write(info);
            }
            writer.write("[WARN] warning with a stack\n\tat example.Warning.warn(Warning.java:1)\n");
            writer.write("[ERROR] final failure\n");
        }
        assertTrue(Files.size(logPath) >= 20L * 1024 * 1024);
        when(jobInstanceDao.queryById(89L)).thenReturn(JobInstance.builder()
                .id(89L).jobStatus(JobStatus.FAILED).logPath(logPath.toString()).build());

        var first = jobLogService.errors(89L, JobMode.BATCH, 1, 2);
        assertEquals(4, first.total());
        assertTrue(first.hasMore());
        assertEquals(21, first.events().getFirst().lineNumber());
        String firstContext = String.join("\n", first.events().getFirst().lines());
        assertTrue(firstContext.contains("before 6"));
        assertTrue(firstContext.contains("Caused by: java.sql.SQLException"));
        assertTrue(!firstContext.contains("not-for-display"));
        var last = jobLogService.errors(89L, JobMode.BATCH, 2, 2);
        assertTrue(!last.hasMore());
        assertTrue(last.events().getFirst().lines().stream().anyMatch(line -> line.contains("Writer.java:100")));
        assertTrue(last.events().getFirst().lines().stream().anyMatch(line -> line.contains("after 15")));
        assertTrue(last.events().getLast().summary().contains("final failure"));

        var errors = jobLogService.search(89L, JobMode.BATCH, "", "ERROR", null, null, 1, 10);
        assertEquals(103, errors.total());
        assertTrue(errors.entries().get(1).raw().startsWith("Caused by:"));
        var warnings = jobLogService.search(89L, JobMode.BATCH, null, "WARN", null, null, 1, 10);
        assertEquals(2, warnings.total());
        assertTrue(warnings.entries().get(1).raw().contains("Warning.java"));
    }

    @Test
    void keepsErrorStackAcrossDeltaFramesButNotIndependentEngineRuns() throws Exception {
        var key = new SharedJobLogStore.Key(JobMode.BATCH, 90L);
        String archive = """
                === SEA TUNNEL ENGINE LOG SNAPSHOT engineJobId=100 ===
                [ERROR] root cause

                === END SEA TUNNEL ENGINE LOG SNAPSHOT ===

                === SEA TUNNEL ENGINE LOG SNAPSHOT delta=true fromBytes=100 engineJobId=100 ===
                Caused by: java.sql.SQLException
                \tat example.Writer.write(Writer.java:61)

                === END SEA TUNNEL ENGINE LOG SNAPSHOT ===

                === SEA TUNNEL ENGINE LOG SNAPSHOT engineJobId=101 ===
                \tat example.Other.run(Other.java:1)
                === END SEA TUNNEL ENGINE LOG SNAPSHOT ===
                """;
        store.append(key, archive.getBytes(StandardCharsets.UTF_8));
        when(jobInstanceDao.queryById(90L)).thenReturn(JobInstance.builder()
                .id(90L).jobStatus(JobStatus.FAILED).build());

        var search = jobLogService.search(90L, JobMode.BATCH, null, "ERROR", "ENGINE", null, 1, 10);
        assertEquals(3, search.total());
        assertTrue(search.entries().getLast().raw().contains("Writer.java:61"));
        var errors = jobLogService.errors(90L, JobMode.BATCH, 1, 10);
        assertEquals(1, errors.total());
        assertTrue(errors.events().getFirst().lines().stream().anyMatch(line -> line.contains("Writer.java:61")));
    }

    @Test
    void includesFifteenFollowingLinesEvenWhenErrorsAreAdjacent() throws Exception {
        var content = "[ERROR] first\n[ERROR] second\n"
                + java.util.stream.IntStream.rangeClosed(1, 15)
                    .mapToObj(index -> "[INFO] after " + index).collect(java.util.stream.Collectors.joining("\n"));
        try (var reader = new java.io.BufferedReader(new java.io.StringReader(content))) {
            var page = jobLogService.scanErrorPage(reader, 1, 2);
            assertEquals(2, page.total());
            assertTrue(page.events().getFirst().lines().getLast().endsWith("after 14"));
            assertTrue(page.events().getLast().lines().getLast().endsWith("after 15"));
        }
    }

    @Test
    void extractErrorContextCapturesSurroundingLinesAndOmitsUnrelatedNoise() throws Exception {
        Path logPath = tempDir.resolve("job-huge.log");
        StringBuilder content = new StringBuilder();
        for (int i = 1; i <= 40; i++) {
            content.append("[2026-12-01 10:00:00] [INFO] heartbeat noise line ").append(i).append('\n');
        }
        content.append("[2026-12-01 10:00:01] [INFO] statement summary total=10 failed=0\n");
        content.append("[2026-12-01 10:00:02] [INFO] step before error A\n");
        content.append("[2026-12-01 10:00:03] [ERROR] Connection refused jdbc password=topsecret\n");
        content.append("Caused by: java.net.ConnectException: Connection refused\n");
        content.append("[2026-12-01 10:00:04] [INFO] cleanup after error A\n");
        for (int i = 1; i <= 40; i++) {
            content.append("[2026-12-01 10:01:00] [INFO] trailing irrelevant line ").append(i).append('\n');
        }
        Files.writeString(logPath, content.toString(), StandardCharsets.UTF_8);

        JobInstance instance = JobInstance.builder()
                .id(88L)
                .jobDefinitionId(880L)
                .jobStatus(JobStatus.FAILED)
                .logPath(logPath.toString())
                .build();
        when(jobInstanceDao.queryById(88L)).thenReturn(instance);

        var extracted = jobLogService.extractErrorContext(88L, JobMode.BATCH, 2, 100, 10_000);
        String joined = String.join("\n", extracted);

        assertTrue(joined.contains("step before error A"));
        assertTrue(joined.contains("[ERROR] Connection refused"));
        assertTrue(joined.contains("cleanup after error A"));
        org.junit.jupiter.api.Assertions.assertFalse(joined.contains("topsecret"));
        org.junit.jupiter.api.Assertions.assertFalse(joined.contains("heartbeat noise line 1\n"));
        org.junit.jupiter.api.Assertions.assertFalse(joined.contains("trailing irrelevant line 40"));
    }

    private String sha256(String value) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(digest);
    }
}
