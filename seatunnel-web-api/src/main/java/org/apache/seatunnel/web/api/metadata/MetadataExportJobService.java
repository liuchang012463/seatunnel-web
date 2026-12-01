package org.apache.seatunnel.web.api.metadata;

import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.spi.bean.dto.DataInventoryFilterDTO;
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
public class MetadataExportJobService {

    private static final Duration RETENTION = Duration.ofMinutes(30);
    private static final int MAX_JOBS = 64;
    private final Map<UUID, Job> jobs = new HashMap<>();
    private final ThreadPoolExecutor coordinator = new ThreadPoolExecutor(
            1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(8),
            Thread.ofPlatform().daemon().name("metadata-export-job-", 0).factory());
    private final ExecutorService workers = Executors.newFixedThreadPool(MetadataMarkdownExporter.WORKERS,
            Thread.ofPlatform().daemon().name("metadata-markdown-schema-", 0).factory());
    private final DataExplorationService exploration;
    private final MetadataMarkdownExporter markdown;
    private final DataExplorationExportService xlsx;

    public MetadataExportJobService(DataExplorationService exploration, MetadataMarkdownExporter markdown,
                                    DataExplorationExportService xlsx) {
        this.exploration = exploration;
        this.markdown = markdown;
        this.xlsx = xlsx;
    }

    public synchronized Snapshot start(int userId, long dataSourceId, Format format) {
        cleanExpired();
        for (Job job : jobs.values()) {
            if (job.userId == userId && job.dataSourceId == dataSourceId && job.format == format
                    && !job.snapshot.state().isFinished()) {
                return job.snapshot;
            }
        }
        if (jobs.size() >= MAX_JOBS || coordinator.getQueue().remainingCapacity() == 0 || coordinator.isShutdown()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "导出任务较多，请稍后重试。");
        }
        Job job = new Job(userId, dataSourceId, format);
        Snapshot queued = job.snapshot;
        jobs.put(queued.jobId(), job);
        coordinator.execute(() -> run(job));
        log.info("Queued metadata export jobId={} dataSourceId={} format={}", queued.jobId(), dataSourceId, format);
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
        return new Download(job.filename, job.format, size, new InputStreamResource(Files.newInputStream(job.archive)));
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
            String service = exploration.exportServiceFqn(job.dataSourceId);
            workDir = Files.createTempDirectory("seatunnel-metadata-export-");
            Path file = workDir.resolve("export" + job.format.suffix);
            if (job.format == Format.MARKDOWN) {
                markdown.write(service, workDir, file, workers, job);
            } else {
                var filter = new DataInventoryFilterDTO();
                filter.setDataSourceId(job.dataSourceId);
                try (var output = Files.newOutputStream(file)) {
                    xlsx.write(filter, output, job);
                }
            }
            synchronized (this) {
                if (coordinator.isShutdown()) {
                    return;
                }
                job.archive = file;
                job.filename = MetadataMarkdownExporter.fileSegment(OpenMetadataFqn.unquote(service)) + job.format.suffix;
                job.finishedAt = Instant.now();
                job.update(State.SUCCEEDED, job.snapshot.totalSchemas(), null);
                workDir = null; // The completed job now owns the archive until expiry.
            }
            log.info("Completed metadata export jobId={} dataSourceId={} format={} schemas={} tables={}",
                    job.snapshot.jobId(), job.dataSourceId, job.format,
                    job.snapshot.completedSchemas(), job.snapshot.exportedTables());
        } catch (Exception error) {
            if (error instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            log.warn("Metadata export failed jobId={} dataSourceId={} format={}",
                    job.snapshot.jobId(), job.dataSourceId, job.format, error);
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
            log.warn("Could not remove metadata export temporary files", error);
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

    public enum Format {
        MARKDOWN(".zip", "application/zip"),
        XLSX(".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

        private final String suffix;
        private final String mediaType;

        Format(String suffix, String mediaType) {
            this.suffix = suffix;
            this.mediaType = mediaType;
        }

        public String mediaType() {
            return mediaType;
        }
    }

    public record Download(String filename, Format format, long size, InputStreamResource body) {}

    interface Progress {
        void discovered(int schemas);
        void tableWritten();
        void schemaWritten();
        void packaging();
    }

    private static final class Job implements Progress {
        private final int userId;
        private final long dataSourceId;
        private final Format format;
        private volatile Snapshot snapshot = new Snapshot(UUID.randomUUID(), State.QUEUED, 0, 0, 0, null);
        private Instant finishedAt;
        private Path archive;
        private String filename;

        private Job(int userId, long dataSourceId, Format format) {
            this.userId = userId;
            this.dataSourceId = dataSourceId;
            this.format = format;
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
