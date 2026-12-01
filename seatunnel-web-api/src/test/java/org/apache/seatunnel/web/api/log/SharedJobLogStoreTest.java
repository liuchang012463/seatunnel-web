package org.apache.seatunnel.web.api.log;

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
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;

import static org.junit.jupiter.api.Assertions.*;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

class SharedJobLogStoreTest {
    @Test
    void sharesArchiveAcrossWritersWithTheApplicationDataSource() throws Exception {
        JdbcDataSource database = new JdbcDataSource();
        database.setURL("jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1");
        new ResourceDatabasePopulator(new ClassPathResource(
                "db/migration/h2/V1_0_66__create_job_log_archive.sql")).execute(database);
        verifySharedArchive(new SharedJobLogStore(database, "", "", "", "h2"),
                new SharedJobLogStore(database, "", "", "", "h2"), 42);
    }

    @Test
    void sharesArchiveAcrossIndependentPostgresqlPools() throws Exception {
        String url = System.getenv("TEST_JOB_LOG_POSTGRES_URL");
        assumeTrue(url != null && !url.isBlank(), "no ephemeral PostgreSQL configured");
        String user = System.getenv().getOrDefault("TEST_JOB_LOG_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("TEST_JOB_LOG_POSTGRES_PASSWORD", "");
        try (var writer = new SharedJobLogStore(null, url, user, password, "mysql");
             var reader = new SharedJobLogStore(null, url, user, password, "mysql")) {
            verifySharedArchive(writer, reader, System.nanoTime() & Long.MAX_VALUE);
        }
    }

    private void verifySharedArchive(SharedJobLogStore writer, SharedJobLogStore reader, long id) throws Exception {
        Key key = new Key(JobMode.BATCH, id);
        Key otherMode = new Key(JobMode.STREAMING, id);
        String first = "a".repeat(SharedJobLogStore.CHUNK_BYTES - 1) + "引接\u0000\n";
        byte[] payload = first.getBytes(StandardCharsets.UTF_8);
        writer.append(key, new ByteArrayInputStream(payload));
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
            Callable<Void> web = () -> { reader.append(key, bytes("web\n")); return null; };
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
        try (InputStream broken = new InputStream() {
            private int index;
            @Override public int read() throws IOException {
                if (index++ == SharedJobLogStore.CHUNK_BYTES) {
                    throw new IOException("simulated stream failure after a chunk");
                }
                return 'a';
            }

            @Override public int read(byte[] block, int offset, int length) throws IOException {
                if (index >= SharedJobLogStore.CHUNK_BYTES) {
                    throw new IOException("simulated stream failure after a chunk");
                }
                int copied = Math.min(SharedJobLogStore.CHUNK_BYTES - index, length);
                java.util.Arrays.fill(block, offset, offset + copied, (byte) 'a');
                index += copied;
                return copied;
            }
        }) {
            assertThrows(IOException.class, () -> writer.append(key, broken));
        }
        assertEquals(size, reader.size(key));
        assertEquals(0, reader.readRange(key, size, 1).length);
    }

    private ByteArrayInputStream bytes(String value) {
        return new ByteArrayInputStream(value.getBytes(StandardCharsets.UTF_8));
    }
}
