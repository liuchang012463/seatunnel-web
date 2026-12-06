package org.apache.seatunnel.web.api.log;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import java.nio.charset.StandardCharsets;
import java.io.IOException;
import java.io.BufferedReader;
import java.io.InputStreamReader;
/** 云边任务复用共享归档；输入必须已脱敏。 */
@Component
@RequiredArgsConstructor
public class CloudEdgeLogArchive {
    private final SharedJobLogStore store;
    private final JobLogService jobLogs;
    private final JobLogFileReader reader = new JobLogFileReader();
    public void append(long id, String content) throws IOException {
        store.append(new SharedJobLogStore.Key("CLOUD_EDGE", id), content.getBytes(StandardCharsets.UTF_8));
    }
    public void beginRun(long id) throws IOException {
        var key = new SharedJobLogStore.Key("CLOUD_EDGE", id);
        var claim = store.claimEngine(key, true, false, 0);
        if (claim != null) { store.finishEngine(key, claim, null, SharedJobLogStore.EngineCursor.EMPTY); }
    }
    public JobLogFileReader.Page page(long id, Long after, Long before) throws IOException {
        var key = new SharedJobLogStore.Key("CLOUD_EDGE", id);
        return reader.read(store.size(key), (offset, length) -> store.readRange(key, offset, length), after, before);
    }

    public JobLogErrorPage errors(long id, Integer page) throws IOException {
        var key = new SharedJobLogStore.Key("CLOUD_EDGE", id);
        boolean refreshing = jobLogs.isEngineLogRefreshPending(key);
        long size = store.size(key);
        try (var log = new BufferedReader(new InputStreamReader(store.open(key, size), StandardCharsets.UTF_8))) {
            var result = jobLogs.scanErrorPage(log, page, null);
            boolean pending = refreshing && (jobLogs.isEngineLogRefreshPending(key) || store.size(key) > size);
            return new JobLogErrorPage(result.total(), result.page(), result.pageSize(), result.hasMore(),
                    result.events(), pending);
        }
    }

    public void collect(long id, Long clientId, String engineJobId, boolean terminal) throws IOException {
        jobLogs.collectCloudEngineLog(new SharedJobLogStore.Key("CLOUD_EDGE", id), clientId, engineJobId, terminal, true);
    }

    public void schedule(long id, Long clientId, String engineJobId, boolean terminal) {
        jobLogs.scheduleCloudEngineLog(new SharedJobLogStore.Key("CLOUD_EDGE", id), clientId, engineJobId, terminal);
    }
}
