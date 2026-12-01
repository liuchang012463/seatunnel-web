package org.apache.seatunnel.web.api.log;

import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/** Reads bounded UTF-8 pages from a growing per-instance log file. */
public final class JobLogFileReader {

    public static final int MAX_PAGE_BYTES = 256 * 1024;
    public static final int MAX_PAGE_LINES = 2_000;

    public record Page(String content, long startCursor, long endCursor, boolean hasOlder, boolean hasNewer) {
    }

    public Page read(Path path, Long afterCursor, Long beforeCursor) throws IOException {
        if (path == null || !Files.isRegularFile(path)) {
            return read(0L, (offset, length) -> new byte[0], afterCursor, beforeCursor);
        }
        try (RandomAccessFile file = new RandomAccessFile(path.toFile(), "r")) {
            return read(file.length(), (offset, length) -> {
                byte[] bytes = new byte[length];
                file.seek(offset);
                file.readFully(bytes);
                return bytes;
            }, afterCursor, beforeCursor);
        }
    }

    Page read(long size, ByteRange source, Long afterCursor, Long beforeCursor) throws IOException {
        if (afterCursor != null && beforeCursor != null) {
            throw new IllegalArgumentException("afterCursor and beforeCursor cannot both be set");
        }
        Long requested = afterCursor != null ? afterCursor : beforeCursor;
        long cursor = requested == null ? size : clamp(requested, size);
        boolean forward = afterCursor != null;
        long start = forward ? cursor : Math.max(0L, cursor - MAX_PAGE_BYTES);
        long end = forward ? Math.min(size, cursor + MAX_PAGE_BYTES) : cursor;
        if (start == end) {
            return new Page("", start, end, start > 0, end < size);
        }

        // A single bounded read serves line and UTF-8 alignment for files and database chunks alike.
        long base = !forward && start > 0 ? start - 1 : start;
        int length = (int) (end - base);
        byte[] bytes = source.read(base, length);
        if (bytes.length != length) {
            throw new IOException("Incomplete job log page");
        }
        int head = (int) (start - base);
        int tail = bytes.length;
        int lines = 0;
        if (forward) {
            for (int i = head; i < tail; i++) {
                if (bytes[i] == '\n' && ++lines == MAX_PAGE_LINES) {
                    tail = i + 1;
                    break;
                }
            }
        } else {
            for (int i = tail - 1; i >= head; i--) {
                if (bytes[i] == '\n' && ++lines == MAX_PAGE_LINES) {
                    head = i + 1;
                    break;
                }
            }
            if (head > 0 && head < tail && bytes[head - 1] != '\n') {
                for (int i = head; i < tail; i++) {
                    if (bytes[i] == '\n') {
                        head = i + 1;
                        break;
                    }
                }
            }
        }
        while (head < tail && isUtf8Continuation(bytes[head])) {
            head++;
        }
        if (tail > head) {
            int sequenceStart = tail - 1;
            while (sequenceStart > head && isUtf8Continuation(bytes[sequenceStart])) {
                sequenceStart--;
            }
            if (utf8Length(Byte.toUnsignedInt(bytes[sequenceStart])) > tail - sequenceStart) {
                tail = sequenceStart;
            }
        }
        return new Page(new String(bytes, head, tail - head, StandardCharsets.UTF_8),
                base + head, base + tail, base + head > 0L, base + tail < size);
    }

    @FunctionalInterface
    interface ByteRange {
        byte[] read(long offset, int length) throws IOException;
    }

    private boolean isUtf8Continuation(byte value) {
        return (value & 0xC0) == 0x80;
    }

    private int utf8Length(int firstByte) {
        if ((firstByte & 0xE0) == 0xC0) {
            return 2;
        }
        if ((firstByte & 0xF0) == 0xE0) {
            return 3;
        }
        if ((firstByte & 0xF8) == 0xF0) {
            return 4;
        }
        return 1;
    }

    private long clamp(Long cursor, long fileLength) {
        if (cursor == null || cursor <= 0L) {
            return 0L;
        }
        return Math.min(cursor, fileLength);
    }
}
