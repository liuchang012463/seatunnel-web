package org.apache.seatunnel.web.api.metadata;

import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** Owns bounded asynchronous exports and their short-lived, local download artifacts. */
@Slf4j
@Service
public class MetadataMarkdownExportService {

    private static final Duration RETENTION = Duration.ofMinutes(30);
    private static final int MAX_JOBS = 64;
    private final Map<UUID, Job> jobs = new HashMap<>();
    private final ThreadPoolExecutor coordinator = new ThreadPoolExecutor(
            1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(8),
            Thread.ofPlatform().daemon().name("metadata-markdown-job-", 0).factory());
    private final ExecutorService workers = Executors.newFixedThreadPool(MetadataMarkdownExporter.WORKERS,
            Thread.ofPlatform().daemon().name("metadata-markdown-schema-", 0).factory());
    private final DataExplorationService exploration;
    private final MetadataMarkdownExporter exporter;

    public MetadataMarkdownExportService(DataExplorationService exploration, MetadataMarkdownExporter exporter) {
        this.exploration = exploration;
        this.exporter = exporter;
    }

    public synchronized Snapshot start(int userId, long dataSourceId) {
        cleanExpired();
        for (Job job : jobs.values()) {
            if (job.userId == userId && job.dataSourceId == dataSourceId && !job.snapshot.state().isFinished()) {
                return job.snapshot;
            }
        }
        if (jobs.size() >= MAX_JOBS || coordinator.getQueue().remainingCapacity() == 0 || coordinator.isShutdown()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "导出任务较多，请稍后重试。");
        }
        Job job = new Job(userId, dataSourceId);
        Snapshot queued = job.snapshot;
        jobs.put(queued.jobId(), job);
        coordinator.execute(() -> run(job));
        log.info("Queued metadata Markdown export jobId={} dataSourceId={}", queued.jobId(), dataSourceId);
        return queued;
    }

    public synchronized Snapshot status(int userId, UUID jobId) {
        return requireOwnedJob(userId, jobId).snapshot;
    }

    public synchronized Download download(int userId, UUID jobId) throws IOException {
        Job job = requireOwnedJob(userId, jobId);
        if (job.snapshot.state() != State.SUCCEEDED) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "导出尚未完成，没有可下载的文档。");
        }
        long size = Files.size(job.archive);
        return new Download(job.filename, size, new InputStreamResource(Files.newInputStream(job.archive)));
    }

    private Job requireOwnedJob(int userId, UUID jobId) {
        Job job = jobs.get(jobId);
        if (job == null || job.userId != userId || job.expiredAt(Instant.now())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "导出任务不存在或已过期，请重新导出。");
        }
        return job;
    }

    private void run(Job job) {
        Path workDir = null;
        try {
            job.update(State.DISCOVERING, 0, null);
            String service = exploration.markdownExportServiceFqn(job.dataSourceId);
            workDir = Files.createTempDirectory("seatunnel-metadata-export-");
            Path archive = workDir.resolve("export.zip");
            exporter.write(service, workDir, archive, workers, job);
            synchronized (this) {
                if (coordinator.isShutdown()) {
                    return;
                }
                job.archive = archive;
                job.filename = MetadataMarkdownExporter.fileSegment(OpenMetadataFqn.unquote(service)) + ".zip";
                job.finishedAt = Instant.now();
                job.update(State.SUCCEEDED, job.snapshot.totalSchemas(), null);
                workDir = null; // The completed job now owns the archive until expiry.
            }
            log.info("Completed metadata Markdown export jobId={} dataSourceId={} schemas={} tables={}",
                    job.snapshot.jobId(), job.dataSourceId, job.snapshot.completedSchemas(), job.snapshot.exportedTables());
        } catch (Exception error) {
            if (error instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            log.warn("Metadata Markdown export failed jobId={} dataSourceId={}",
                    job.snapshot.jobId(), job.dataSourceId, error);
            synchronized (this) {
                job.finishedAt = Instant.now();
                job.update(State.FAILED, job.snapshot.totalSchemas(), "导出失败，请确认数据源元数据已同步后重试。");
            }
        } finally {
            deleteWorkDir(workDir);
        }
    }

    @Scheduled(fixedDelay = 60_000)
    synchronized void cleanExpired() {
        Instant now = Instant.now();
        jobs.values().removeIf(job -> job.expiredAt(now)
                && deleteWorkDir(job.archive == null ? null : job.archive.getParent()));
    }

    @PreDestroy
    synchronized void close() {
        coordinator.shutdownNow();
        workers.shutdownNow();
        jobs.values().forEach(job -> deleteWorkDir(job.archive == null ? null : job.archive.getParent()));
        jobs.clear();
    }

    private static boolean deleteWorkDir(Path directory) {
        if (directory == null) {
            return true;
        }
        try (var files = Files.walk(directory)) {
            for (Path file : files.sorted(Comparator.reverseOrder()).toList()) {
                Files.deleteIfExists(file);
            }
            return true;
        } catch (IOException error) {
            log.warn("Could not remove metadata Markdown export temporary files", error);
            return false;
        }
    }

    public enum State {
        QUEUED, DISCOVERING, EXPORTING, PACKAGING, SUCCEEDED, FAILED;

        boolean isFinished() {
            return this == SUCCEEDED || this == FAILED;
        }
    }

    public record Snapshot(UUID jobId, State state, int completedSchemas, int totalSchemas,
                           long exportedTables, String error) {}

    public record Download(String filename, long size, InputStreamResource body) {}

    private static final class Job implements MetadataMarkdownExporter.Progress {
        private final int userId;
        private final long dataSourceId;
        private volatile Snapshot snapshot = new Snapshot(UUID.randomUUID(), State.QUEUED, 0, 0, 0, null);
        private Instant finishedAt;
        private Path archive;
        private String filename;

        private Job(int userId, long dataSourceId) {
            this.userId = userId;
            this.dataSourceId = dataSourceId;
        }

        private synchronized void update(State state, int totalSchemas, String error) {
            snapshot = new Snapshot(snapshot.jobId(), state, snapshot.completedSchemas(), totalSchemas,
                    snapshot.exportedTables(), error);
        }

        private boolean expiredAt(Instant now) {
            return finishedAt != null && !now.isBefore(finishedAt.plus(RETENTION));
        }

        @Override
        public void discovered(int schemas) {
            update(State.EXPORTING, schemas, null);
        }

        @Override
        public synchronized void tableWritten() {
            snapshot = new Snapshot(snapshot.jobId(), snapshot.state(), snapshot.completedSchemas(),
                    snapshot.totalSchemas(), snapshot.exportedTables() + 1, null);
        }

        @Override
        public synchronized void schemaWritten() {
            snapshot = new Snapshot(snapshot.jobId(), snapshot.state(), snapshot.completedSchemas() + 1,
                    snapshot.totalSchemas(), snapshot.exportedTables(), null);
        }

        @Override
        public void packaging() {
            update(State.PACKAGING, snapshot.totalSchemas(), null);
        }
    }
}
