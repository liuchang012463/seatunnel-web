package org.apache.seatunnel.web.api.log;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import java.nio.charset.StandardCharsets;
import java.io.IOException;
/** 云边任务复用共享归档；输入必须已脱敏。 */
@Component
@RequiredArgsConstructor
public class CloudEdgeLogArchive {
    private final SharedJobLogStore store;
    public void append(long id, String content) throws IOException {
        store.append(new SharedJobLogStore.Key("CLOUD_EDGE", id), content.getBytes(StandardCharsets.UTF_8));
    }
    public void beginRun(long id) throws IOException {
        var key = new SharedJobLogStore.Key("CLOUD_EDGE", id);
        var claim = store.claimEngine(key, true, false, 0);
        if (claim != null) { store.finishEngine(key, claim, null, SharedJobLogStore.EngineCursor.EMPTY); }
    }
    public String tail(long id) throws IOException {
        var key = new SharedJobLogStore.Key("CLOUD_EDGE", id);
        long size = store.size(key);
        try (var input = store.open(key, size)) {
            input.skipNBytes(Math.max(0, size - 262144));
            return new String(input.readNBytes(262144), StandardCharsets.UTF_8);
        }
    }
    public void engineSnapshot(long id, String snapshot, boolean terminal) throws IOException {
        var key = new SharedJobLogStore.Key("CLOUD_EDGE", id);
        var claim = store.claimEngine(key, false, terminal, 5000);
        if (claim == null) { return; }
        byte[] bytes = snapshot.getBytes(StandardCharsets.UTF_8);
        var previous = claim.cursor();
        int from = previous.bytes() <= bytes.length && previous.hash().equals(hash(java.util.Arrays.copyOf(bytes, (int) previous.bytes())))
                ? (int) previous.bytes() : 0;
        try (var input = new java.io.ByteArrayInputStream(bytes, from, bytes.length - from)) {
            store.finishEngine(key, claim, input, new SharedJobLogStore.EngineCursor(bytes.length, hash(bytes), terminal));
        }
    }
    private static String hash(byte[] bytes) {
        try { return java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (java.security.NoSuchAlgorithmException ex) { throw new IllegalStateException(ex); }
    }
}
