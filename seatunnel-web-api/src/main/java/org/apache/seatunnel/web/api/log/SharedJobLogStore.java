package org.apache.seatunnel.web.api.log;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.annotation.PreDestroy;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.flywaydb.core.Flyway;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Repository;

import javax.sql.DataSource;
import java.io.IOException;
import java.io.InputStream;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.Objects;
import java.util.UUID;

/** Shared append-only storage. Each commit publishes bytes and their cursor together. */
@Repository
public class SharedJobLogStore implements AutoCloseable {
    static final int CHUNK_BYTES = 32 * 1024;
    private static final int STREAM_BYTES = 8 * CHUNK_BYTES;
    // Longer than the Engine client's read timeout. An expired writer cannot publish stale data.
    private static final long CLAIM_TTL_MS = 120_000L;
    private static final String KEY = "job_mode = ? AND instance_id = ?";
    private final DataSource dataSource;
    private final HikariDataSource postgresPool;

    public SharedJobLogStore(DataSource applicationDataSource,
            @Value("${seatunnel.job.log-postgres-url:}") String postgresUrl,
            @Value("${seatunnel.job.log-postgres-username:}") String username,
            @Value("${seatunnel.job.log-postgres-password:}") String password,
            @Value("${seatunnel.web.database.type:mysql}") String databaseType) {
        if (postgresUrl.isBlank()) {
            postgresPool = null;
            dataSource = applicationDataSource;
        } else {
            if (!postgresUrl.startsWith("jdbc:postgresql:")) {
                throw new IllegalArgumentException("Job log data source must use a PostgreSQL JDBC URL");
            }
            HikariConfig config = new HikariConfig();
            config.setJdbcUrl(postgresUrl);
            config.setUsername(username);
            config.setPassword(password);
            config.setPoolName("seatunnel-job-log");
            config.setMaximumPoolSize(8);
            postgresPool = new HikariDataSource(config);
            dataSource = postgresPool;
        }
        if (postgresPool != null || "postgresql".equals(databaseType)) {
            try {
                Flyway.configure().dataSource(dataSource).locations("classpath:db/job-log/postgresql")
                        .table("t_job_log_schema_history").baselineOnMigrate(true).baselineVersion("0")
                        .load().migrate();
            } catch (RuntimeException e) {
                close();
                throw e;
            }
        }
    }

    @PreDestroy
    @Override
    public void close() {
        if (postgresPool != null) {
            postgresPool.close();
        }
    }

    record Key(JobMode mode, long instanceId) {
        void bind(PreparedStatement statement, int index) throws SQLException {
            statement.setString(index, mode.name());
            statement.setLong(index + 1, instanceId);
        }
    }

    record EngineCursor(long bytes, String hash, boolean terminal) {
        static final EngineCursor EMPTY = new EngineCursor(0, "", false);
    }

    record Claim(String token, EngineCursor cursor) {}

    private record State(long size, EngineCursor engine, long attemptAt, String claim) {}

    long size(Key key) throws IOException {
        try (Connection conn = dataSource.getConnection()) {
            State state = select(conn, key, false);
            return state == null ? 0L : state.size();
        } catch (SQLException e) {
            throw storageError(e);
        }
    }

    /** Import a legacy file only into an empty archive, atomically with its Engine cursor. */
    boolean importLegacy(Key key, InputStream input, long size, EngineCursor engine) throws IOException {
        return locked(key, (conn, state) -> {
            if (state.size() > 0 || state.claim() != null) {
                return false;
            }
            long end = appendChunks(conn, key, 0, input, size);
            if (end > 0) {
                publish(conn, key, end, engine, null);
            }
            return end > 0;
        });
    }

    void append(Key key, InputStream input) throws IOException {
        locked(key, (conn, state) -> {
            long end = appendChunks(conn, key, state.size(), input, Long.MAX_VALUE);
            publish(conn, key, end, state.engine(), state.claim());
            return null;
        });
    }

    Claim claimEngine(Key key, boolean force, boolean terminal, long retryMs) throws IOException {
        return locked(key, (conn, state) -> {
            long now = System.currentTimeMillis();
            long age = now - state.attemptAt();
            if ((terminal && state.engine().terminal()) || (state.claim() != null && age < CLAIM_TTL_MS)
                    || (!force && age < retryMs)) {
                return null;
            }
            String token = UUID.randomUUID().toString();
            try (PreparedStatement query = conn.prepareStatement(
                    "UPDATE t_job_log_archive SET engine_attempt_at = ?, engine_claim = ? WHERE " + KEY)) {
                query.setLong(1, now);
                query.setString(2, token);
                key.bind(query, 3);
                query.executeUpdate();
            }
            return new Claim(token, state.engine());
        });
    }

    void finishEngine(Key key, Claim claim, InputStream input, EngineCursor engine) throws IOException {
        locked(key, (conn, state) -> {
            // A late collector must not overwrite a claim taken after it expired.
            if (Objects.equals(claim.token(), state.claim())) {
                long end = input == null ? state.size() : appendChunks(conn, key, state.size(), input, Long.MAX_VALUE);
                publish(conn, key, end, engine, null);
            }
            return null;
        });
    }

    byte[] readRange(Key key, long start, int length) throws IOException {
        if (length <= 0) {
            return new byte[0];
        }
        // Include the one chunk starting before start, then the indexed range up to the end.
        String sql = "SELECT byte_offset, payload FROM t_job_log_chunk WHERE " + KEY
                + " AND byte_offset >= COALESCE((SELECT MAX(byte_offset) FROM t_job_log_chunk WHERE "
                + KEY + " AND byte_offset <= ?), ?) AND byte_offset < ? ORDER BY byte_offset";
        byte[] result = new byte[length];
        int count = 0;
        try (Connection conn = dataSource.getConnection(); PreparedStatement query = conn.prepareStatement(sql)) {
            key.bind(query, 1);
            key.bind(query, 3);
            query.setLong(5, start);
            query.setLong(6, start);
            query.setLong(7, start + length);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    byte[] bytes = rows.getBytes(2);
                    int skip = (int) Math.max(0, start - rows.getLong(1));
                    int copy = Math.min(length - count, bytes.length - skip);
                    if (copy > 0) {
                        System.arraycopy(bytes, skip, result, count, copy);
                        count += copy;
                    }
                }
            }
        } catch (SQLException e) {
            throw storageError(e);
        }
        return count == length ? result : Arrays.copyOf(result, count);
    }

    /** Reads from a fixed committed length without pinning a connection during browser downloads. */
    InputStream open(Key key, long size) {
        return new InputStream() {
            private long offset;
            private byte[] buffer = new byte[0];
            private int position;

            private boolean ready() throws IOException {
                if (position < buffer.length) {
                    return true;
                }
                if (offset >= size) {
                    return false;
                }
                int length = (int) Math.min(STREAM_BYTES, size - offset);
                buffer = readRange(key, offset, length);
                if (buffer.length != length) {
                    throw new IOException("Incomplete job log archive");
                }
                offset += length;
                position = 0;
                return true;
            }

            @Override
            public int read() throws IOException {
                return ready() ? Byte.toUnsignedInt(buffer[position++]) : -1;
            }

            @Override
            public int read(byte[] output, int from, int length) throws IOException {
                Objects.checkFromIndexSize(from, length, output.length);
                if (length == 0) {
                    return 0;
                }
                if (!ready()) {
                    return -1;
                }
                int copied = Math.min(length, buffer.length - position);
                System.arraycopy(buffer, position, output, from, copied);
                position += copied;
                return copied;
            }
        };
    }

    private State select(Connection conn, Key key, boolean lock) throws SQLException {
        try (PreparedStatement query = conn.prepareStatement(
                "SELECT log_size, engine_bytes, engine_hash, engine_terminal, engine_attempt_at, engine_claim"
                        + " FROM t_job_log_archive WHERE " + KEY + (lock ? " FOR UPDATE" : ""))) {
            key.bind(query, 1);
            try (ResultSet result = query.executeQuery()) {
                return result.next() ? new State(result.getLong(1),
                        new EngineCursor(result.getLong(2), result.getString(3), result.getBoolean(4)),
                        result.getLong(5), result.getString(6)) : null;
            }
        }
    }

    private void publish(Connection conn, Key key, long size, EngineCursor engine, String claim) throws SQLException {
        try (PreparedStatement update = conn.prepareStatement("UPDATE t_job_log_archive SET log_size = ?,"
                + " engine_bytes = ?, engine_hash = ?, engine_terminal = ?, engine_claim = ? WHERE " + KEY)) {
            update.setLong(1, size);
            update.setLong(2, engine.bytes());
            update.setString(3, engine.hash());
            update.setBoolean(4, engine.terminal());
            update.setString(5, claim);
            key.bind(update, 6);
            update.executeUpdate();
        }
    }

    private long appendChunks(Connection conn, Key key, long offset, InputStream input, long remaining) throws SQLException, IOException {
        try (PreparedStatement insert = conn.prepareStatement(
                "INSERT INTO t_job_log_chunk (job_mode, instance_id, byte_offset, payload) VALUES (?, ?, ?, ?)")) {
            byte[] bytes = new byte[CHUNK_BYTES];
            int read;
            while (remaining > 0 && (read = input.readNBytes(bytes, 0, (int) Math.min(remaining, bytes.length))) > 0) {
                remaining -= read;
                key.bind(insert, 1);
                insert.setLong(3, offset);
                insert.setBytes(4, read == bytes.length ? bytes : Arrays.copyOf(bytes, read));
                insert.executeUpdate();
                offset += read;
            }
        }
        return offset;
    }

    private <T> T locked(Key key, Transaction<T> operation) throws IOException {
        try (Connection conn = dataSource.getConnection()) {
            // Create the key row in autocommit first so a duplicate key doesn't poison PostgreSQL's transaction.
            if (select(conn, key, false) == null) {
                try (PreparedStatement create = conn.prepareStatement(
                        "INSERT INTO t_job_log_archive (job_mode, instance_id) VALUES (?, ?)")) {
                    key.bind(create, 1);
                    create.executeUpdate();
                } catch (SQLException e) {
                    if (!"23505".equals(e.getSQLState()) && e.getErrorCode() != 1062) {
                        throw e;
                    }
                }
            }
            conn.setAutoCommit(false);
            try {
                State state = select(conn, key, true);
                T result = operation.run(conn, state);
                conn.commit();
                return result;
            } catch (SQLException | IOException | RuntimeException e) {
                try {
                    conn.rollback();
                } catch (SQLException rollback) {
                    e.addSuppressed(rollback);
                }
                throw e;
            }
        } catch (SQLException e) {
            throw storageError(e);
        }
    }

    private IOException storageError(SQLException e) {
        // Driver messages may include SQL values. Keep those out of application logs.
        return new IOException("Job log storage failed (SQLSTATE " + e.getSQLState() + ")");
    }

    @FunctionalInterface
    private interface Transaction<T> {
        T run(Connection conn, State state) throws IOException, SQLException;
    }
}
