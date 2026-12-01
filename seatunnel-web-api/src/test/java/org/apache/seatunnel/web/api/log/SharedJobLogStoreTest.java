package org.apache.seatunnel.web.api.log;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.apache.seatunnel.web.api.log.SharedJobLogStore.EngineCursor;
import org.apache.seatunnel.web.api.log.SharedJobLogStore.Key;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

class SharedJobLogStoreTest {
    @Test
    void sharesArchiveAcrossWritersWithTheApplicationDataSource() throws Exception {
        JdbcDataSource database = new JdbcDataSource();
        database.setURL("jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1");
        new ResourceDatabasePopulator(new ClassPathResource(
                "db/migration/h2/V1_0_66__create_job_log_archive.sql")).execute(database);
        verifySharedArchive(new SharedJobLogStore(database),
                new SharedJobLogStore(database), 42);
    }

    @Test
    void verifiesSameKeyAndIndependentWritesOnMysql() throws Exception {
        String url = System.getenv("TEST_JOB_LOG_MYSQL_URL");
        assumeTrue(url != null && !url.isBlank(), "no disposable MySQL configured");
        try (var poolA = mysql(url, "job-log-test-a"); var poolB = mysql(url, "job-log-test-b")) {
            try (var conn = poolA.getConnection(); var query = conn.createStatement()) {
                try (var result = query.executeQuery("SELECT VERSION(), @@default_storage_engine,"
                        + " @@transaction_isolation, @@innodb_flush_log_at_trx_commit")) {
                    assertTrue(result.next());
                    System.out.printf("MySQL %s, engine=%s, isolation=%s, durable commit=%d%n",
                            result.getString(1), result.getString(2), result.getString(3), result.getInt(4));
                    assertEquals("InnoDB", result.getString(2));
                }
                try (var tables = query.executeQuery("SHOW TABLES LIKE 't_job_log_archive'")) {
                    if (!tables.next()) {
                        new ResourceDatabasePopulator(new ClassPathResource(
                                "db/migration/mysql/V1_0_66__create_job_log_archive.sql")).execute(poolA);
                    }
                }
            }
            List<SharedJobLogStore> stores = List.of(new SharedJobLogStore(poolA), new SharedJobLogStore(poolB));
            long id = (System.nanoTime() & Long.MAX_VALUE) - 100;
            verifySharedArchive(stores.get(0), stores.get(1), id);
            verifyLockIsolation(poolA, stores, id + 1);
            exerciseConcurrentWrites(stores, id + 10, true);
            exerciseConcurrentWrites(stores, id + 20, false);
            verifyLargeWrite(stores, id + 40);
        }
    }

    private HikariDataSource mysql(String url, String name) {
        HikariConfig config = new HikariConfig();
        config.setJdbcUrl(url);
        config.setUsername(System.getenv("TEST_JOB_LOG_MYSQL_USER"));
        config.setPassword(System.getenv("TEST_JOB_LOG_MYSQL_PASSWORD"));
        config.setPoolName(name);
        config.setMaximumPoolSize(6);
        return new HikariDataSource(config);
    }

    private void verifyLockIsolation(HikariDataSource pool, List<SharedJobLogStore> stores, long id) throws Exception {
        Key hot = new Key(JobMode.BATCH, id);
        Key unrelated = new Key(JobMode.BATCH, id + 1);
        var store = stores.get(1);
        store.append(hot, utf8("committed\n"));
        var threads = Executors.newFixedThreadPool(2);
        try (var conn = pool.getConnection()) {
            conn.setAutoCommit(false);
            try (var lock = conn.prepareStatement(
                    "SELECT log_size FROM t_job_log_archive WHERE job_mode = ? AND instance_id = ? FOR UPDATE")) {
                hot.bind(lock, 1);
                try (var row = lock.executeQuery()) {
                    assertTrue(row.next());
                }
                CountDownLatch started = new CountDownLatch(1);
                Future<?> waiting = threads.submit(() -> {
                    started.countDown();
                    store.append(hot, utf8("waiting\n"));
                    return null;
                });
                assertTrue(started.await(2, TimeUnit.SECONDS));
                Future<Long> independent = threads.submit(() -> {
                    assertEquals(10, store.size(hot)); // Reader sees committed bytes without the lock.
                    store.append(unrelated, utf8("independent\n"));
                    return store.size(unrelated);
                });
                assertEquals(12L, independent.get(3, TimeUnit.SECONDS));
                assertFalse(waiting.isDone(), "same-key writer bypassed the row lock");
                conn.commit();
                waiting.get(3, TimeUnit.SECONDS);
            } finally {
                conn.rollback();
            }
        } finally {
            threads.shutdownNow();
        }
        assertEquals("committed\nwaiting\n", read(stores.get(0), hot));
    }

    private void exerciseConcurrentWrites(List<SharedJobLogStore> stores, long id, boolean sameKey) throws Exception {
        int workers = 12;
        int perWorker = 250;
        long[] durations = new long[workers * perWorker];
        var threads = Executors.newFixedThreadPool(workers);
        var ready = new CountDownLatch(workers);
        var start = new CountDownLatch(1);
        var futures = new ArrayList<Future<Void>>(workers);
        for (int worker = 0; worker < workers; worker++) {
            int index = worker;
            futures.add(threads.submit(() -> {
                var writer = stores.get(index % stores.size());
                Key key = new Key(JobMode.BATCH, sameKey ? id : id + index);
                ready.countDown();
                assertTrue(start.await(10, TimeUnit.SECONDS));
                for (int i = 0; i < perWorker; i++) {
                    long at = System.nanoTime();
                    writer.append(key, utf8(event(index, i) + "\n"));
                    durations[index * perWorker + i] = System.nanoTime() - at;
                }
                return null;
            }));
        }
        long elapsed;
        try {
            assertTrue(ready.await(10, TimeUnit.SECONDS));
            long at = System.nanoTime();
            start.countDown();
            for (var future : futures) {
                future.get(30, TimeUnit.SECONDS);
            }
            elapsed = System.nanoTime() - at;
        } finally {
            threads.shutdownNow();
        }

        Set<String> expected = new HashSet<>();
        for (int worker = 0; worker < workers; worker++) {
            for (int i = 0; i < perWorker; i++) {
                expected.add(event(worker, i));
            }
        }
        var reader = stores.get(1);
        int archiveCount = sameKey ? 1 : workers;
        for (int i = 0; i < archiveCount; i++) {
            Key key = new Key(JobMode.BATCH, id + i);
            List<String> lines = read(reader, key).lines().toList();
            assertEquals(sameKey ? durations.length : perWorker, lines.size());
            assertByteOffsets(reader, key, lines);
            for (String line : lines) {
                assertTrue(expected.remove(line), "duplicate or corrupted log entry: " + line);
            }
        }
        assertTrue(expected.isEmpty(), "lost log entries");
        Arrays.sort(durations);
        System.out.printf(Locale.ROOT,
                "MySQL concurrency (%s): %d writes, %d workers, %.0f writes/s, p50 %.2f ms, p95 %.2f ms, p99 %.2f ms%n",
                sameKey ? "one archive" : "separate archives", durations.length, workers,
                durations.length * 1e9 / elapsed, percentile(durations, .50), percentile(durations, .95),
                percentile(durations, .99));
    }

    private void assertByteOffsets(SharedJobLogStore reader, Key key, List<String> lines) throws Exception {
        long offset = 0;
        String first = lines.getFirst() + "\n";
        int firstBytes = utf8(first).length;
        assertArrayEquals(utf8(first), reader.readRange(key, offset, firstBytes));
        for (String line : lines) {
            offset += utf8(line).length + 1;
        }
        assertEquals(offset, reader.size(key));
        byte[] last = utf8(lines.getLast() + "\n");
        assertArrayEquals(last, reader.readRange(key, offset - last.length, last.length));
    }

    private void verifyLargeWrite(List<SharedJobLogStore> stores, long id) throws Exception {
        Key key = new Key(JobMode.BATCH, id);
        byte[] payload = new byte[16 * 1024 * 1024];
        new java.util.Random(42).nextBytes(payload);
        var writer = stores.get(0);
        var reader = stores.get(1);
        var claim = writer.claimEngine(key, false, false, 0);
        assertNotNull(claim);
        long started = System.nanoTime();
        writer.finishEngine(key, claim, new ByteArrayInputStream(payload), new EngineCursor(payload.length, "hash", false));
        long elapsed = System.nanoTime() - started;
        assertArrayEquals(payload, reader.open(key, reader.size(key)).readAllBytes());
        System.out.printf(Locale.ROOT, "MySQL Engine batch: 16 MiB in %.0f ms (%.1f MiB/s)%n",
                elapsed / 1e6, 16e9 / elapsed);
    }

    private String event(int worker, int sequence) {
        return "worker=" + worker + " line=" + sequence + " 引接已完成";
    }

    private double percentile(long[] nanos, double p) {
        return nanos[(int) Math.ceil(nanos.length * p) - 1] / 1e6;
    }

    private String read(SharedJobLogStore store, Key key) throws IOException {
        try (InputStream input = store.open(key, store.size(key))) {
            return new String(input.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private byte[] utf8(String value) {
        return value.getBytes(StandardCharsets.UTF_8);
    }

    private void verifySharedArchive(SharedJobLogStore writer, SharedJobLogStore reader, long id) throws Exception {
        Key key = new Key(JobMode.BATCH, id);
        Key otherMode = new Key(JobMode.STREAMING, id);
        String first = "a".repeat(SharedJobLogStore.CHUNK_BYTES - 1) + "引接\u0000\n";
        byte[] payload = first.getBytes(StandardCharsets.UTF_8);
        writer.append(key, payload);
        assertEquals(0, reader.size(otherMode));
        assertEquals(payload.length, reader.size(key));
        assertArrayEquals(payload, reader.open(key, payload.length).readAllBytes());
        String tail = new JobLogFileReader().read(payload.length,
                (from, length) -> reader.readRange(key, from, length), null, null).content();
        assertEquals(first, tail);

        // No other backend can take a live claim, and writes to the Web log remain independent.
        var claim = writer.claimEngine(key, false, false, 30_000);
        assertNotNull(claim);
        assertNull(reader.claimEngine(key, true, true, 30_000));

        var pool = Executors.newFixedThreadPool(2);
        try {
            Callable<Void> web = () -> { reader.append(key, utf8("web\n")); return null; };
            Callable<Void> engine = () -> {
                writer.finishEngine(key, claim, bytes("engine\n"), new EngineCursor(7, "hash", true));
                return null;
            };
            for (var result : pool.invokeAll(java.util.List.of(web, engine))) {
                result.get();
            }
        } finally {
            pool.shutdownNow();
        }
        assertNull(reader.claimEngine(key, true, true, 30_000));
        byte[] rest = reader.readRange(key, payload.length, 11);
        String end = new String(rest, StandardCharsets.UTF_8);
        assertTrue(end.equals("web\nengine\n") || end.equals("engine\nweb\n"), end);

        long size = reader.size(key);
        var failingKey = new Key(JobMode.STREAMING, id);
        var failingClaim = writer.claimEngine(failingKey, false, false, 0);
        int batchBytes = SharedJobLogStore.CHUNK_BYTES * 8;
        try (InputStream broken = new InputStream() {
            private int index;
            @Override public int read() throws IOException {
                if (index++ == batchBytes) {
                    throw new IOException("simulated stream failure after a chunk");
                }
                return 'a';
            }

            @Override public int read(byte[] block, int offset, int length) throws IOException {
                if (index >= batchBytes) {
                    throw new IOException("simulated stream failure after a chunk");
                }
                int copied = Math.min(batchBytes - index, length);
                java.util.Arrays.fill(block, offset, offset + copied, (byte) 'a');
                index += copied;
                return copied;
            }
        }) {
            assertThrows(IOException.class, () -> writer.finishEngine(failingKey, failingClaim, broken,
                    new EngineCursor(batchBytes, "hash", true)));
        }
        assertEquals(size, reader.size(key));
        assertEquals(0, reader.readRange(key, size, 1).length);
        assertEquals(0L, reader.size(failingKey));
        assertEquals(0, reader.readRange(failingKey, 0, batchBytes).length);
    }

    private ByteArrayInputStream bytes(String value) {
        return new ByteArrayInputStream(value.getBytes(StandardCharsets.UTF_8));
    }
}
