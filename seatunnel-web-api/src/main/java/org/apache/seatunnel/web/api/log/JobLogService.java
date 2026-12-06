package org.apache.seatunnel.web.api.log;

import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.api.metrics.JobExecutionLogger;
import org.apache.seatunnel.web.api.log.SharedJobLogStore.Key;
import org.apache.seatunnel.web.api.log.SharedJobLogStore.Claim;
import org.apache.seatunnel.web.api.log.SharedJobLogStore.EngineCursor;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.JobInstance;
import org.apache.seatunnel.web.dao.entity.StreamingJobInstance;
import org.apache.seatunnel.web.dao.repository.JobInstanceDao;
import org.apache.seatunnel.web.dao.repository.StreamingJobInstanceDao;
import org.apache.seatunnel.web.engine.client.rest.SeaTunnelRestClient;
import org.apache.seatunnel.web.spi.enums.Status;
import org.springframework.stereotype.Service;
import org.apache.seatunnel.web.common.utils.NonNullFunctions;
import org.apache.seatunnel.web.api.utils.HoconSensitiveMaskUtil;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.SequenceInputStream;
import java.io.UncheckedIOException;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.HexFormat;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/** Archives the Web and Engine log document in a database shared by every backend. */
@Service
@Slf4j
public class JobLogService {

    private static final String ENGINE_SNAPSHOT_MARKER = "=== SEA TUNNEL ENGINE LOG SNAPSHOT";
    private static final String ENGINE_SNAPSHOT_END_MARKER = "=== END SEA TUNNEL ENGINE LOG SNAPSHOT ===";
    private static final int MAX_REPLAY_STEPS = 10;
    private static final long ENGINE_LOG_RETRY_INTERVAL_MS = 30_000L;
    private static final int MAX_MASKABLE_LOG_LINE_CHARS = 64 * 1024;
    private static final int MAX_SEARCH_LOG_LINE_CHARS = 16 * 1024;
    private static final int DEFAULT_ERROR_CONTEXT_LINES = 15;
    private static final int DEFAULT_ERROR_MAX_TOTAL_LINES = 240;
    private static final int DEFAULT_ERROR_MAX_CHARS = 14_000;
    private static final int MAX_SINGLE_ERROR_WINDOW_LINES = 80;
    private static final int ERROR_FALLBACK_TAIL_LINES = 25;
    private static final Pattern EXPLICIT_ERROR_LEVEL_LINE = Pattern.compile(
            "^\\s*(?:\\[[^\\]]+]\\s+\\[(?:ERROR|FATAL)]|(?:\\d{4}-\\d{2}-\\d{2}[ T]\\d{2}:[^\\s]+\\s+)?(?:\\[(?:ERROR|FATAL)]|(?:ERROR|FATAL)\\b)).*"
    );
    private static final Pattern ERROR_KEYWORD_LINE = Pattern.compile(
            "(?i)(?:\\b(?:exception|error|fatal|failed|failure)\\b|caused by:|stack trace|异常|失败)"
    );
    private static final Pattern BENIGN_COUNT_NOISE = Pattern.compile(
            "(?i)\\b(?:error(?:message|count)?|failed(?:statements)?|failures?)\\s*(?:=|:|：)\\s*(?:0|null|none|false)\\b"
    );
    // Keep the existing archive cursor key so upgrades continue from the same offset.
    private static final String CONFIGURED_ENDPOINT_CURSOR = "__master_shared_logs__";
    private static final Set<Key> SCHEDULED_ENGINE_COLLECTIONS = ConcurrentHashMap.newKeySet();
    private static final ThreadPoolExecutor ENGINE_LOG_EXECUTOR = createEngineLogExecutor();

    @Resource
    private JobInstanceDao jobInstanceDao;

    @Resource
    private StreamingJobInstanceDao streamingJobInstanceDao;

    @Resource
    private SeaTunnelRestClient seaTunnelRestClient;

    @Resource
    private JobLogParser jobLogParser;

    @Resource
    private SharedJobLogStore logStore;

    private final JobLogFileReader jobLogFileReader = new JobLogFileReader();

    private static ThreadPoolExecutor createEngineLogExecutor() {
        AtomicInteger threadNumber = new AtomicInteger();
        ThreadFactory threadFactory = task -> {
            Thread thread = new Thread(task, "engine-log-collection-" + threadNumber.incrementAndGet());
            thread.setDaemon(true);
            return thread;
        };
        return new ThreadPoolExecutor(
                2, 4, 60L, TimeUnit.SECONDS, new ArrayBlockingQueue<>(64),
                threadFactory, new ThreadPoolExecutor.AbortPolicy());
    }

    /**
     * Returns the bounded tail currently available for an instance. Engine output is
     * persisted separately so analysis and diagnosis never materialize an unbounded log.
     */
    public String getFullContent(Long instanceId, JobMode requestedMode) {
        JobLogContext context = resolve(instanceId, requestedMode);
        collectEngineLog(context);
        String retainedContent = readRetainedTail(context);

        if (StringUtils.isBlank(retainedContent)) {
            throw new ServiceException(Status.BATCH_JOB_INSTANCE_LOG_NOT_EXIST);
        }

        return retainedContent;
    }

    /** Writes a complete persisted log directly to the response stream without buffering it in memory. */
    public void writeFullContent(Long instanceId, JobMode requestedMode, OutputStream output) throws IOException {
        JobLogContext context = resolve(instanceId, requestedMode);
        collectEngineLog(context);
        LogDocument document = document(context);
        if (document.size() == 0L) {
            throw new ServiceException(Status.BATCH_JOB_INSTANCE_LOG_NOT_EXIST);
        }
        try (InputStream input = document.open()) {
            input.transferTo(output);
        }
    }

    public JobExecutionLogger createLogger(Long instanceId, JobMode mode, String legacyPath) {
        Key key = new Key(mode, instanceId);
        return new JobExecutionLogger(mode + ":" + instanceId, entry -> {
            importLegacyIfPresent(key, legacyPath);
            logStore.append(key, (entry + System.lineSeparator()).getBytes(StandardCharsets.UTF_8));
        });
    }

    /**
     * Collects Engine log updates during monitoring. The persisted cursor limits
     * background fetches to one attempt per instance every 30 seconds.
     */
    public void persistEngineLog(Long instanceId, JobMode requestedMode) {
        JobLogContext context = resolve(instanceId, requestedMode);
        scheduleEngineLogCollection(context);
    }

    private void scheduleEngineLogCollection(JobLogContext context) {
        if (context == null || !context.hasEngineLogReference()) {
            return;
        }
        scheduleEngineLogCollection(key(context), () -> collectEngineLog(context));
    }

    private void scheduleEngineLogCollection(Key key, Runnable collection) {
        if (!SCHEDULED_ENGINE_COLLECTIONS.add(key)) {
            return;
        }
        try {
            ENGINE_LOG_EXECUTOR.execute(() -> {
                try {
                    collection.run();
                } finally {
                    SCHEDULED_ENGINE_COLLECTIONS.remove(key);
                }
            });
        } catch (RejectedExecutionException e) {
            SCHEDULED_ENGINE_COLLECTIONS.remove(key);
            log.warn("Engine log refresh queue is full, instanceId={}, jobMode={}",
                    key.instanceId(), key.mode());
        }
    }

    /** Performs one final collection after the job status has been persisted. */
    public void persistFinalEngineLog(Long instanceId, JobMode requestedMode) {
        JobLogContext context = resolve(instanceId, requestedMode);
        collectEngineLog(context, true);
    }

    /** Reads one bounded page from the persisted log without contacting Engine. */
    public JobLogTailResult tail(Long instanceId,
                                 JobMode requestedMode,
                                 Long afterCursor,
                                 Long beforeCursor) {
        JobLogContext context = resolve(instanceId, requestedMode);
        // Read the committed archive immediately; fetching more Engine logs runs off-request.
        scheduleEngineLogCollection(context);
        try {
            LogDocument document = document(context);
            JobLogFileReader.Page page = document.page(afterCursor, beforeCursor);
            JobLogAvailability availability = document.size() > 0L ? JobLogAvailability.RETAINED
                    : context.hasEngineLogReference() ? JobLogAvailability.PENDING : JobLogAvailability.UNAVAILABLE;
            return new JobLogTailResult(instanceId, context.jobMode().name(), availability, page.content(),
                    page.startCursor(), page.endCursor(), page.hasOlder(), page.hasNewer());
        } catch (IOException e) {
            throw new UncheckedIOException("Read job log page failed, instanceId=" + instanceId, e);
        }
    }

    public JobLogSearchResult search(Long instanceId,
                                     JobMode requestedMode,
                                     String keyword,
                                     String level,
                                     String source,
                                     String category,
                                     Integer page,
                                     Integer pageSize) {
        JobLogContext context = resolve(instanceId, requestedMode);
        scheduleEngineLogCollection(context);
        String normalizedKeyword = StringUtils.defaultString(keyword).trim().toLowerCase(Locale.ROOT);
        String normalizedLevel = StringUtils.defaultString(level).trim().toUpperCase(Locale.ROOT);
        String normalizedSource = StringUtils.defaultString(source).trim().toUpperCase(Locale.ROOT);
        String normalizedCategory = StringUtils.defaultString(category).trim().toUpperCase(Locale.ROOT);
        int safePage = page == null || page < 1 ? 1 : page;
        int safePageSize = pageSize == null || pageSize < 1 ? 100 : Math.min(pageSize, 500);
        long firstMatch = ((long) safePage - 1L) * safePageSize;
        List<JobLogEntry> pageEntries = new ArrayList<>(safePageSize);
        long totalMatches = 0L;

        JobLogParser.StreamParser parser = jobLogParser.stream();
        try (BufferedReader reader = document(context).reader()) {
            String rawLine;
            while ((rawLine = readBoundedLine(reader, MAX_SEARCH_LOG_LINE_CHARS)) != null) {
                JobLogEntry entry = parser.accept(rawLine);
                if (entry == null || !matches(entry, normalizedKeyword, normalizedLevel, normalizedSource, normalizedCategory)) {
                    continue;
                }
                if (totalMatches >= firstMatch && pageEntries.size() < safePageSize) {
                    pageEntries.add(entry);
                }
                totalMatches++;
            }
        } catch (IOException e) {
            throw new UncheckedIOException("Search job log failed, instanceId=" + instanceId, e);
        }
        long nextMatch = firstMatch + pageEntries.size();

        return new JobLogSearchResult(
                keyword,
                level,
                source,
                category,
                totalMatches,
                safePage,
                safePageSize,
                nextMatch < totalMatches,
                pageEntries
        );
    }

    /** Scans the archive from the beginning, retaining only the requested error windows. */
    public JobLogErrorPage errors(Long instanceId, JobMode mode, Integer page, Integer pageSize) {
        JobLogContext context = resolve(instanceId, mode);
        scheduleEngineLogCollection(context);
        Key key = key(context);
        boolean refreshing = SCHEDULED_ENGINE_COLLECTIONS.contains(key);
        try {
            LogDocument document = document(context);
            JobLogErrorPage result;
            try (BufferedReader reader = document.reader()) {
                result = scanErrorPage(reader, page, pageSize);
            }
            // The archive is read at a fixed committed size. Offer a brief retry if collection
            // is ongoing or published more content after this scan took its snapshot.
            boolean pending = refreshing && (SCHEDULED_ENGINE_COLLECTIONS.contains(key)
                    || logStore.size(key) > document.size());
            result = new JobLogErrorPage(result.total(), result.page(), result.pageSize(), result.hasMore(),
                    result.events(), pending);
            if (result.total() != 0) {
                return result;
            }
            String summary = resolveErrorSummary(instanceId, context.jobMode());
            if (StringUtils.isBlank(summary)) {
                return result;
            }
            String masked = boundedContextLine(formatContextLine(0, "INSTANCE", summary));
            return new JobLogErrorPage(1, result.page(), result.pageSize(), false,
                    result.page() == 1 ? List.of(new JobLogErrorPage.Event(0, masked, List.of(masked))) : List.of(), pending);
        } catch (IOException e) {
            throw new UncheckedIOException("Read job log errors failed, instanceId=" + instanceId, e);
        }
    }

    public JobLogErrorPage scanErrorPage(BufferedReader reader, Integer page, Integer pageSize) throws IOException {
        int safePage = page == null ? 1 : Math.max(1, page);
        int size = pageSize == null ? 10 : Math.clamp(pageSize, 1, 20);
        long offset = ((long) safePage - 1) * size;
        long total = 0;
        long mainLine = 0;
        String errorSource = "";
        boolean stackOpen = false;
        var events = new ArrayList<JobLogErrorPage.Event>(size);
        var windows = new ArrayList<ErrorWindow>(size);
        var previous = new ArrayDeque<JobLogEntry>(DEFAULT_ERROR_CONTEXT_LINES);
        JobLogParser.StreamParser parser = jobLogParser.stream();
        String rawLine;
        while ((rawLine = readBoundedLine(reader, MAX_SEARCH_LOG_LINE_CHARS)) != null) {
            JobLogEntry entry = parser.accept(rawLine);
            if (entry == null) {
                if (parser.newEngineStream() && "ENGINE".equals(errorSource)) {
                    stackOpen = false;
                }
                continue;
            }
            // Synthetic blank lines between frames must not terminate a Java stack.
            if (rawLine.isBlank()) {
                continue;
            }
            boolean stack = parser.continuation() && stackOpen && entry.source().equals(errorSource);
            boolean error = "ERROR".equals(entry.level())
                    || (!parser.explicitLevel() && !parser.continuation() && isErrorTriggerLine(rawLine));
            // A long stack continues in another bounded window. Leave room for both context buffers.
            boolean nextSegment = stack && entry.lineNumber() - mainLine
                    >= MAX_SINGLE_ERROR_WINDOW_LINES - 2 * DEFAULT_ERROR_CONTEXT_LINES;
            if ((error && !stack) || nextSegment) {
                mainLine = entry.lineNumber();
                if (total >= offset && events.size() < size) {
                    var context = new ArrayList<String>();
                    var window = new ErrorWindow(mainLine, mainLine, context);
                    for (JobLogEntry line : previous) {
                        window.append(line.lineNumber(), contextLine(line));
                    }
                    events.add(new JobLogErrorPage.Event(mainLine, contextLine(entry), context));
                    windows.add(window);
                }
                total++;
            }
            stackOpen = stack || error;
            if (error) {
                errorSource = entry.source();
            }
            String formatted = null;
            for (var iterator = windows.iterator(); iterator.hasNext();) {
                ErrorWindow window = iterator.next();
                if (window.lines().size() >= MAX_SINGLE_ERROR_WINDOW_LINES
                        || (!stack && entry.lineNumber() - window.lastTriggerLine > DEFAULT_ERROR_CONTEXT_LINES)) {
                    iterator.remove();
                    continue;
                }
                if (formatted == null) {
                    formatted = contextLine(entry);
                }
                window.append(entry.lineNumber(), formatted);
                if ((stack || error) && window.initialTriggerLine == mainLine) {
                    window.lastTriggerLine = entry.lineNumber();
                }
            }
            if (previous.size() == DEFAULT_ERROR_CONTEXT_LINES) {
                previous.removeFirst();
            }
            previous.addLast(entry);
        }
        return new JobLogErrorPage(total, safePage, size, offset + events.size() < total, events);
    }

    private String contextLine(JobLogEntry entry) {
        return boundedContextLine(formatContextLine(entry.lineNumber(), entry.source(), entry.raw()));
    }

    private String boundedContextLine(String line) {
        return line.length() > 4096 ? line.substring(0, 4096) + " … [已截断]" : line;
    }

    /** Reads one line without allowing a single malformed or giant line to consume unbounded memory. */
    private String readBoundedLine(BufferedReader reader, int maxChars) throws IOException {
        StringBuilder line = new StringBuilder(Math.min(1024, maxChars));
        boolean oversized = false;
        boolean readAny = false;
        int current;
        while ((current = reader.read()) != -1) {
            readAny = true;
            if (current == '\n') {
                return oversized ? "[omitted oversized log line]" : stripTrailingCarriageReturn(line);
            }
            if (!oversized) {
                if (line.length() >= maxChars) {
                    line.setLength(0);
                    oversized = true;
                } else {
                    line.append((char) current);
                }
            }
        }
        if (!readAny) {
            return null;
        }
        return oversized ? "[omitted oversized log line]" : stripTrailingCarriageReturn(line);
    }

    private String stripTrailingCarriageReturn(StringBuilder line) {
        if (!line.isEmpty() && line.charAt(line.length() - 1) == '\r') {
            line.setLength(line.length() - 1);
        }
        return line.toString();
    }

    public JobLogAnalysisResult analyze(Long instanceId, JobMode requestedMode) {
        List<JobLogEntry> entries = parseEntries(instanceId, requestedMode);
        return new JobLogAnalysisResult(
                instanceId,
                requestedMode.name(),
                entries.size(),
                countByLevel(entries, "ERROR"),
                countByLevel(entries, "WARN"),
                structuredEntriesByCategory(entries, JobLogParser.CATEGORY_OPERATION),
                structuredEntriesByCategory(entries, JobLogParser.CATEGORY_DATA_SNAPSHOT),
                structuredEntriesByCategory(entries, JobLogParser.CATEGORY_EXECUTION_FLOW),
                entriesByCategory(entries, JobLogParser.CATEGORY_ERROR),
                structuredEntriesByCategory(entries, JobLogParser.CATEGORY_TIMELINE)
        );
    }

    /**
     * Streams the full persisted log and extracts error lines together with ±{@value #DEFAULT_ERROR_CONTEXT_LINES}
     * surrounding lines, merging overlapping windows and dropping irrelevant INFO noise before LLM diagnosis.
     */
    public List<String> extractErrorContext(Long instanceId, JobMode requestedMode) {
        return extractErrorContext(
                instanceId,
                requestedMode,
                DEFAULT_ERROR_CONTEXT_LINES,
                DEFAULT_ERROR_MAX_TOTAL_LINES,
                DEFAULT_ERROR_MAX_CHARS
        );
    }

    public List<String> extractErrorContext(Long instanceId,
                                            JobMode requestedMode,
                                            int contextLines,
                                            int maxTotalLines,
                                            int maxChars) {
        int safeContext = Math.max(0, Math.min(contextLines, 50));
        int safeMaxLines = Math.clamp(maxTotalLines, 10, 1_000);
        int safeMaxChars = Math.max(512, maxChars);

        JobLogContext context = resolve(instanceId, requestedMode);
        scheduleEngineLogCollection(context);
        Deque<IndexedLine> preBuffer = new ArrayDeque<>(safeContext + 1);
        Deque<String> fallbackTail = new ArrayDeque<>(ERROR_FALLBACK_TAIL_LINES);
        List<ErrorWindow> windows = new ArrayList<>();
        Deque<ErrorWindow> recentWindows = new ArrayDeque<>();
        long omittedWindows = 0;
        ErrorWindow activeWindow = null;
        long lastCapturedLine = 0L;
        int postRemaining = 0;
        boolean inEngineSection = false;
        long lineNumber = 0L;

        try (BufferedReader reader = document(context).reader()) {
            String rawLine;
            while ((rawLine = readBoundedLine(reader, MAX_SEARCH_LOG_LINE_CHARS)) != null) {
                lineNumber++;
                if (rawLine.contains(ENGINE_SNAPSHOT_MARKER)) {
                    inEngineSection = true;
                    continue;
                }
                if (rawLine.contains(ENGINE_SNAPSHOT_END_MARKER)) {
                    inEngineSection = false;
                    continue;
                }

                String source = inEngineSection ? "ENGINE" : "WEB";
                String formatted = boundedContextLine(formatContextLine(lineNumber, source, rawLine));
                if (fallbackTail.size() >= ERROR_FALLBACK_TAIL_LINES) {
                    fallbackTail.pollFirst();
                }
                fallbackTail.addLast(formatted);

                if (isErrorTriggerLine(rawLine)) {
                    if (activeWindow == null || activeWindow.lines().size() >= MAX_SINGLE_ERROR_WINDOW_LINES) {
                        if (activeWindow != null) {
                            omittedWindows += keepDiagnosisWindow(windows, recentWindows, activeWindow, safeMaxLines);
                        }
                        activeWindow = new ErrorWindow(lineNumber, lineNumber, new ArrayList<>());
                        for (IndexedLine buffered : preBuffer) {
                            if (buffered.lineNumber() > lastCapturedLine) {
                                activeWindow.append(buffered.lineNumber(), buffered.text());
                                lastCapturedLine = buffered.lineNumber();
                            }
                        }
                    }
                    if (lineNumber > lastCapturedLine) {
                        activeWindow.append(lineNumber, formatted);
                        lastCapturedLine = lineNumber;
                    }
                    postRemaining = safeContext;
                } else if (postRemaining > 0 && activeWindow != null) {
                    if (lineNumber > lastCapturedLine) {
                        activeWindow.append(lineNumber, formatted);
                        lastCapturedLine = lineNumber;
                    }
                    postRemaining--;
                    if (postRemaining == 0 || activeWindow.lines().size() >= MAX_SINGLE_ERROR_WINDOW_LINES) {
                        omittedWindows += keepDiagnosisWindow(windows, recentWindows, activeWindow, safeMaxLines);
                        activeWindow = null;
                    }
                }

                if (safeContext > 0) {
                    if (preBuffer.size() >= safeContext) {
                        preBuffer.pollFirst();
                    }
                    preBuffer.addLast(new IndexedLine(lineNumber, formatted));
                }
            }
        } catch (IOException e) {
            log.warn("Extract error context from job log failed, instanceId={}", instanceId, e);
        }

        if (activeWindow != null) {
            omittedWindows += keepDiagnosisWindow(windows, recentWindows, activeWindow, safeMaxLines);
        }
        windows.addAll(recentWindows);

        if (windows.isEmpty()) {
            List<String> tail = enforceCharBudget(new ArrayList<>(fallbackTail), safeMaxChars);
            if (tail.isEmpty()) {
                String summary = resolveErrorSummary(instanceId, requestedMode);
                if (StringUtils.isNotBlank(summary)) {
                    return List.of("L0 [INSTANCE] " + HoconSensitiveMaskUtil.maskSensitiveText(summary));
                }
            }
            return tail;
        }

        return flattenWindowsWithBudget(windows, safeMaxLines, safeMaxChars, omittedWindows);
    }

    private int keepDiagnosisWindow(List<ErrorWindow> head, Deque<ErrorWindow> tail, ErrorWindow window, int maxLines) {
        // At least one line per window. The final budget trims the retained first and last windows further.
        if (head.size() < Math.max(1, maxLines / 3)) {
            head.add(window);
            return 0;
        }
        tail.addLast(window);
        if (tail.size() > maxLines) {
            tail.removeFirst();
            return 1;
        }
        return 0;
    }

    /** Returns the persisted instance error message when its archived log is absent or empty. */
    public String resolveErrorSummary(Long instanceId, JobMode requestedMode) {
        if (instanceId == null || instanceId <= 0) {
            return null;
        }
        if (requestedMode == JobMode.BATCH) {
            JobInstance instance = jobInstanceDao.queryById(instanceId);
            return instance == null ? null : instance.getErrorMessage();
        }
        if (requestedMode == JobMode.STREAMING) {
            StreamingJobInstance streamingInstance = streamingJobInstanceDao.queryById(instanceId);
            return streamingInstance == null ? null : streamingInstance.getErrorMessage();
        }
        JobInstance batch = jobInstanceDao.queryById(instanceId);
        if (batch != null && StringUtils.isNotBlank(batch.getErrorMessage())) {
            return batch.getErrorMessage();
        }
        StreamingJobInstance streaming = streamingJobInstanceDao.queryById(instanceId);
        return streaming == null ? null : streaming.getErrorMessage();
    }

    private List<String> flattenWindowsWithBudget(List<ErrorWindow> windows, int maxLines, int maxChars, long preOmitted) {
        List<ErrorWindow> keptHead = new ArrayList<>();
        Deque<ErrorWindow> keptTail = new ArrayDeque<>();
        int headLineBudget = Math.max(1, maxLines / 3);
        int usedLines = 0;
        int splitIndex = 0;

        while (splitIndex < windows.size()) {
            ErrorWindow window = windows.get(splitIndex);
            if (!keptHead.isEmpty() && usedLines + window.lines().size() > headLineBudget) {
                break;
            }
            keptHead.add(window);
            usedLines += window.lines().size();
            splitIndex++;
        }

        int tailLineBudget = Math.max(1, maxLines - usedLines);
        int tailLinesUsed = 0;
        int tailStartIndex = windows.size();
        for (int i = windows.size() - 1; i >= splitIndex; i--) {
            ErrorWindow window = windows.get(i);
            if (!keptTail.isEmpty() && tailLinesUsed + window.lines().size() > tailLineBudget) {
                break;
            }
            keptTail.addFirst(window);
            tailLinesUsed += window.lines().size();
            tailStartIndex = i;
        }

        List<String> result = new ArrayList<>();
        long prevEndLine = 0L;
        for (ErrorWindow window : keptHead) {
            appendWindow(result, window, prevEndLine);
            prevEndLine = window.endLine();
        }
        long omittedWindows = preOmitted + tailStartIndex - splitIndex;
        if (omittedWindows > 0) {
            result.add("... [已省略中间 " + omittedWindows + " 段错误日志窗口，保留首尾关键错误上下文] ...");
            prevEndLine = keptTail.peekFirst() == null ? prevEndLine : keptTail.peekFirst().startLine() - 1;
        }
        for (ErrorWindow window : keptTail) {
            appendWindow(result, window, prevEndLine);
            prevEndLine = window.endLine();
        }
        return enforceCharBudget(result, maxChars);
    }

    private void appendWindow(List<String> target, ErrorWindow window, long prevEndLine) {
        if (prevEndLine > 0L && window.startLine() > prevEndLine + 1L) {
            target.add("... [省略 L" + (prevEndLine + 1L) + " - L" + (window.startLine() - 1L) + " 正常日志] ...");
        }
        target.addAll(window.lines());
    }

    private List<String> enforceCharBudget(List<String> lines, int maxChars) {
        List<String> bounded = new ArrayList<>(lines.size());
        int chars = 0;
        for (String line : lines) {
            if (line == null) {
                continue;
            }
            String truncated = line.length() > 800 ? line.substring(0, 800) + "...[line truncated]" : line;
            if (!bounded.isEmpty() && chars + truncated.length() + 1 > maxChars) {
                bounded.add("... [错误上下文达到字符上限，剩余片段已截断] ...");
                break;
            }
            bounded.add(truncated);
            chars += truncated.length() + 1;
        }
        return bounded;
    }

    private String formatContextLine(long lineNumber, String source, String rawLine) {
        String masked = HoconSensitiveMaskUtil.maskSensitiveText(rawLine);
        return "L" + lineNumber + " [" + source + "] " + StringUtils.defaultString(masked);
    }

    private boolean isErrorTriggerLine(String rawLine) {
        if (StringUtils.isBlank(rawLine)) {
            return false;
        }
        if (EXPLICIT_ERROR_LEVEL_LINE.matcher(rawLine).matches()) {
            return true;
        }
        if (!ERROR_KEYWORD_LINE.matcher(rawLine).find()) {
            return false;
        }
        String withoutBenignNoise = BENIGN_COUNT_NOISE.matcher(rawLine).replaceAll("");
        return ERROR_KEYWORD_LINE.matcher(withoutBenignNoise).find();
    }

    private record IndexedLine(long lineNumber, String text) {
    }

    private static final class ErrorWindow {
        private long startLine;
        private long endLine;
        private final List<String> lines;
        private final long initialTriggerLine;
        private long lastTriggerLine;

        private ErrorWindow(long startLine, long endLine, List<String> lines) {
            this.startLine = startLine;
            this.endLine = endLine;
            this.lines = lines;
            this.initialTriggerLine = startLine;
            this.lastTriggerLine = startLine;
        }

        private void append(long lineNumber, String line) {
            if (lines.isEmpty()) {
                startLine = lineNumber;
            }
            endLine = lineNumber;
            lines.add(line);
        }

        private long startLine() {
            return startLine;
        }

        private long endLine() {
            return endLine;
        }

        private List<String> lines() {
            return lines;
        }
    }

    public JobLogReplayResult replay(Long instanceId, JobMode requestedMode) {
        List<JobLogEntry> entries = parseEntries(instanceId, requestedMode);
        List<JobLogReplaySection> sections = replaySections(entries);
        Long durationMs = entries.stream()
                .map(NonNullFunctions.from(JobLogEntry::elapsedMs))
                .filter(Objects::nonNull)
                .max(Comparator.naturalOrder())
                .orElse(null);
        int totalSteps = sections.stream().mapToInt(section -> section.steps().size()).sum();
        return new JobLogReplayResult(
                instanceId,
                requestedMode.name(),
                sections.size(),
                totalSteps,
                durationMs,
                sections
        );
    }

    private List<JobLogEntry> parseEntries(Long instanceId, JobMode requestedMode) {
        JobLogContext context = resolve(instanceId, requestedMode);
        scheduleEngineLogCollection(context);
        String retainedContent = readRetainedTail(context);
        if (StringUtils.isBlank(retainedContent)) {
            throw new ServiceException(Status.BATCH_JOB_INSTANCE_LOG_NOT_EXIST);
        }
        return jobLogParser.parse(retainedContent);
    }

    private int countByLevel(List<JobLogEntry> entries, String level) {
        return (int) entries.stream().filter(entry -> level.equals(entry.level())).count();
    }

    private List<JobLogEntry> entriesByCategory(List<JobLogEntry> entries, String category) {
        return entries.stream().filter(entry -> category.equals(entry.category())).toList();
    }

    private List<JobLogStructuredRecord> structuredEntriesByCategory(List<JobLogEntry> entries, String category) {
        return entries.stream()
                .filter(entry -> category.equals(entry.category()))
                .map(jobLogParser::toStructuredRecord)
                .toList();
    }

    private List<JobLogReplaySection> replaySections(List<JobLogEntry> entries) {
        List<List<JobLogEntry>> groups = new ArrayList<>();
        List<JobLogEntry> current = new ArrayList<>();
        String currentCategory = null;

        for (JobLogEntry entry : entries) {
            if (currentCategory != null && !currentCategory.equals(entry.category())) {
                groups.add(current);
                current = new ArrayList<>();
            }
            currentCategory = entry.category();
            current.add(entry);
        }
        if (!current.isEmpty()) {
            groups.add(current);
        }

        while (groups.size() > MAX_REPLAY_STEPS) {
            int mergeIndex = 0;
            int smallestPair = Integer.MAX_VALUE;
            for (int index = 0; index < groups.size() - 1; index++) {
                int pairSize = groups.get(index).size() + groups.get(index + 1).size();
                if (pairSize < smallestPair) {
                    smallestPair = pairSize;
                    mergeIndex = index;
                }
            }

            List<JobLogEntry> merged = new ArrayList<>(groups.get(mergeIndex));
            merged.addAll(groups.get(mergeIndex + 1));
            groups.set(mergeIndex, merged);
            groups.remove(mergeIndex + 1);
        }

        List<JobLogReplaySection> sections = new ArrayList<>();
        for (int index = 0; index < groups.size(); index++) {
            sections.add(toReplaySection(index + 1, groups.get(index)));
        }
        return sections;
    }

    private JobLogReplaySection toReplaySection(int sectionNumber, List<JobLogEntry> entries) {
        String category = entries.get(0).category();
        List<JobLogReplayStep> steps = List.of(toReplayStep(entries));
        Long startElapsed = entries.get(0).elapsedMs();
        Long endElapsed = entries.get(entries.size() - 1).elapsedMs();
        Long durationMs = startElapsed == null || endElapsed == null
                ? null
                : Math.max(0L, endElapsed - startElapsed);
        return new JobLogReplaySection(
                "section-" + sectionNumber,
                sectionTitle(category),
                category,
                entries.get(0).timestamp(),
                entries.get(entries.size() - 1).timestamp(),
                durationMs,
                steps
        );
    }

    private JobLogReplayStep toReplayStep(List<JobLogEntry> entries) {
        List<JobLogStructuredRecord> records = entries.stream()
                .map(jobLogParser::toStructuredRecord)
                .toList();
        JobLogStructuredRecord record = records.get(0);
        String operation = records.size() == 1 ? record.operation() : sectionTitle(record.category());
        String target = distinctValues(records.stream().map(NonNullFunctions.from(JobLogStructuredRecord::target)).toList(), "-");
        String source = distinctValues(records.stream().map(NonNullFunctions.from(JobLogStructuredRecord::source)).toList(), "-");
        String detail = records.size() == 1
                ? record.detail()
                : "本阶段包含 " + entries.size() + " 条日志，右侧保留该阶段全部原始日志。";
        return new JobLogReplayStep(
                record.sequence(),
                record.lineNumber(),
                record.timestamp(),
                record.elapsedMs(),
                source,
                record.category(),
                records.size() == 1 ? record.eventType() : "LOG_GROUP",
                operation,
                target,
                aggregateStatus(records),
                detail,
                sectionTitle(record.category()),
                entries.stream()
                        .filter(entry -> entry != null)
                        .map(NonNullFunctions.from(JobLogEntry::raw))
                        .toList()
        );
    }

    private String distinctValues(List<String> values, String fallback) {
        String result = values.stream()
                .filter(StringUtils::isNotBlank)
                .distinct()
                .collect(Collectors.joining("、"));
        return StringUtils.defaultIfBlank(result, fallback);
    }

    private String aggregateStatus(List<JobLogStructuredRecord> records) {
        if (records.stream().anyMatch(record -> "失败".equals(record.status()))) {
            return "失败";
        }
        if (records.stream().anyMatch(record -> "警告".equals(record.status()))) {
            return "警告";
        }
        return records.get(records.size() - 1).status();
    }

    private String sectionTitle(String category) {
        return switch (category) {
            case JobLogParser.CATEGORY_OPERATION -> "任务操作";
            case JobLogParser.CATEGORY_DATA_SNAPSHOT -> "数据读取";
            case JobLogParser.CATEGORY_EXECUTION_FLOW -> "执行流程";
            case JobLogParser.CATEGORY_ERROR -> "异常处理";
            default -> "时序记录";
        };
    }

    public JobLogContext resolve(Long instanceId, JobMode requestedMode) {
        if (instanceId == null || instanceId <= 0) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "instanceId");
        }

        if (requestedMode == JobMode.BATCH) {
            JobInstance instance = jobInstanceDao.queryById(instanceId);
            if (instance == null) {
                throw new ServiceException(Status.BATCH_JOB_INSTANCE_NOT_EXIST);
            }
            return new JobLogContext(
                    instance.getId(),
                    instance.getJobDefinitionId(),
                    instance.getClientId(),
                    instance.getEngineJobId(),
                    JobMode.BATCH,
                    instance.getRuntimeConfig(),
                    instance.getLogPath(),
                    instance.getJobStatus() == null ? null : instance.getJobStatus().name()
            );
        }

        if (requestedMode == JobMode.STREAMING) {
            StreamingJobInstance instance = streamingJobInstanceDao.queryById(instanceId);
            if (instance == null) {
                throw new ServiceException(Status.BATCH_JOB_INSTANCE_NOT_EXIST);
            }
            return new JobLogContext(
                    instance.getId(),
                    instance.getJobDefinitionId(),
                    instance.getClientId(),
                    instance.getEngineJobId(),
                    JobMode.STREAMING,
                    instance.getRuntimeConfig(),
                    instance.getLogPath(),
                    instance.getJobStatus() == null ? null : instance.getJobStatus().name()
            );
        }

        JobInstance batchInstance = jobInstanceDao.queryById(instanceId);
        if (batchInstance != null) {
            return resolve(instanceId, JobMode.BATCH);
        }

        StreamingJobInstance streamingInstance = streamingJobInstanceDao.queryById(instanceId);
        if (streamingInstance != null) {
            return resolve(instanceId, JobMode.STREAMING);
        }

        throw new ServiceException(Status.BATCH_JOB_INSTANCE_NOT_EXIST);
    }

    private String readRetainedTail(JobLogContext context) {
        try {
            return document(context).page(null, null).content();
        } catch (IOException e) {
            throw new UncheckedIOException("Read retained job log failed, instanceId=" + context.instanceId(), e);
        }
    }

    private Key key(JobLogContext context) {
        return new Key(context.jobMode(), context.instanceId());
    }

    private LogDocument document(JobLogContext context) throws IOException {
        Key key = key(context);
        long size = logStore.size(key);
        if (size == 0 && importLegacyIfPresent(key, context.logPath())) {
            size = logStore.size(key);
        }
        return new LogDocument(key, size);
    }

    private record LegacyArchive(long size, EngineCursor cursor) {}

    private boolean importLegacyIfPresent(Key key, String storedPath) throws IOException {
        Path path = resolveLogPath(storedPath);
        if (path == null || !Files.isRegularFile(path) || logStore.size(key) > 0) {
            return false;
        }
        LegacyArchive archive = inspectLegacyArchive(path);
        try (InputStream input = Files.newInputStream(path)) {
            if (logStore.importLegacy(key, input, archive.size(), archive.cursor())) {
                log.info("Imported historical job log, instanceId={}, jobMode={}, bytes={}",
                        key.instanceId(), key.mode(), archive.size());
                return true;
            }
        }
        // Another request may have finished importing the same file.
        return logStore.size(key) > 0;
    }

    private final class LogDocument {
        private final Key key;
        private final long size;

        LogDocument(Key key, long size) {
            this.key = key;
            this.size = size;
        }

        long size() {
            return size;
        }

        JobLogFileReader.Page page(Long after, Long before) throws IOException {
            return jobLogFileReader.read(size, (offset, length) -> logStore.readRange(key, offset, length),
                    after, before);
        }

        InputStream open() {
            return logStore.open(key, size);
        }

        BufferedReader reader() {
            return new BufferedReader(new InputStreamReader(open(), StandardCharsets.UTF_8));
        }
    }

    private boolean matches(JobLogEntry entry, String keyword, String level, String source, String category) {
        return (keyword.isEmpty()
                        || StringUtils.defaultString(entry.message()).toLowerCase(Locale.ROOT).contains(keyword)
                        || StringUtils.defaultString(entry.raw()).toLowerCase(Locale.ROOT).contains(keyword))
                && (level.isEmpty() || level.equals(entry.level()))
                && (source.isEmpty() || source.equals(entry.source()))
                && (category.isEmpty() || category.equals(entry.category()));
    }

    private Path resolveLogPath(String storedPath) {
        if (StringUtils.isBlank(storedPath)) {
            return null;
        }
        try {
            return JobLogPathResolver.resolveStoredPath(storedPath);
        } catch (RuntimeException e) {
            log.warn("Resolve historical job log path failed", e);
            return null;
        }
    }

    private void collectEngineLog(JobLogContext context) {
        collectEngineLog(context, false);
    }

    private void collectEngineLog(JobLogContext context, boolean forceTerminal) {
        if (context == null || !context.hasEngineLogReference()) {
            return;
        }
        Key key = key(context);
        Claim claim = null;
        Path staged = null;
        try {
            importLegacyIfPresent(key, context.logPath());
            claim = logStore.claimEngine(key, forceTerminal, context.isTerminal(), ENGINE_LOG_RETRY_INTERVAL_MS);
            if (claim == null) {
                return;
            }
            // No database row lock or connection is held during the remote request.
            staged = stageConfiguredEndpointLog(context.clientId(), context.engineJobId());
            if (staged == null) {
                logStore.finishEngine(key, claim, null, claim.cursor());
                return;
            }
            publishEngineSnapshot(key, claim, staged, context.engineJobId(), context.isTerminal());
            log.debug("Persisted Engine log snapshot, instanceId={}, jobMode={}, bytes={}",
                    context.instanceId(), context.jobMode(), Files.size(staged));
        } catch (Exception e) {
            log.warn("Persist SeaTunnel Engine log failed, instanceId={}, jobMode={}",
                    context.instanceId(), context.jobMode(), e);
            if (claim != null) {
                try {
                    logStore.finishEngine(key, claim, null, claim.cursor());
                } catch (IOException releaseError) {
                    log.warn("Engine log collection claim expires automatically, instanceId={}, jobMode={}",
                            context.instanceId(), context.jobMode(), releaseError);
                }
            }
        } finally {
            deleteStagedLog(staged);
        }
    }

    boolean isEngineLogRefreshPending(Key key) {
        return SCHEDULED_ENGINE_COLLECTIONS.contains(key);
    }

    void scheduleCloudEngineLog(Key key, Long clientId, String engineJobId, boolean terminal) {
        scheduleEngineLogCollection(key, () -> {
            try {
                collectCloudEngineLog(key, clientId, engineJobId, terminal, false);
            } catch (Exception e) {
                log.debug("Cloud Engine log refresh failed, taskId={}", key.instanceId(), e);
            }
        });
    }

    void collectCloudEngineLog(Key key, Long clientId, String engineJobId, boolean terminal,
                               boolean force) throws IOException {
        Claim claim = logStore.claimEngine(key, force, terminal, ENGINE_LOG_RETRY_INTERVAL_MS);
        if (claim == null) return;
        Path staged = null;
        try {
            staged = stageConfiguredEndpointLog(clientId, engineJobId);
            if (staged == null) {
                logStore.finishEngine(key, claim, null, claim.cursor());
            } else {
                publishEngineSnapshot(key, claim, staged, engineJobId, terminal);
            }
        } catch (IOException | RuntimeException e) {
            try {
                logStore.finishEngine(key, claim, null, claim.cursor());
            } catch (IOException releaseError) {
                e.addSuppressed(releaseError);
            }
            throw e;
        } finally {
            deleteStagedLog(staged);
        }
    }

    private void publishEngineSnapshot(Key key, Claim claim, Path staged, String engineJobId, boolean terminal) throws IOException {
        long size = Files.size(staged);
        String hash = sha256(staged);
        EngineCursor previous = claim.cursor();
        boolean same = size == previous.bytes() && hash.equals(previous.hash());
        EngineCursor next = new EngineCursor(size, hash, same && terminal);
        if (same) {
            logStore.finishEngine(key, claim, null, next);
            return;
        }
        long start = previous.bytes() > 0 && previous.bytes() < size
                && sha256Prefix(staged, previous.bytes()).equals(previous.hash()) ? previous.bytes() : 0;
        String header = System.lineSeparator() + ENGINE_SNAPSHOT_MARKER + " sha256=" + hash
                + " node=" + CONFIGURED_ENDPOINT_CURSOR
                + (start > 0 ? " delta=true fromBytes=" + start : "")
                + " engineJobId=" + engineJobId + " ===" + System.lineSeparator();
        String footer = System.lineSeparator() + ENGINE_SNAPSHOT_END_MARKER + System.lineSeparator();
        try (InputStream file = Files.newInputStream(staged)) {
            file.skipNBytes(start);
            try (InputStream frame = new SequenceInputStream(bytes(header), new SequenceInputStream(file, bytes(footer)))) {
                logStore.finishEngine(key, claim, frame, next);
            }
        }
    }

    private ByteArrayInputStream bytes(String text) {
        return new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8));
    }

    private Path stageConfiguredEndpointLog(Long clientId, String engineJobId) throws IOException {
        Path raw = Files.createTempFile("seatunnel-engine-log-", ".raw");
        Path masked = null;
        boolean keepMasked = false;
        try {
            masked = Files.createTempFile("seatunnel-engine-log-", ".masked");
            try (OutputStream output = Files.newOutputStream(
                    raw, StandardOpenOption.TRUNCATE_EXISTING, StandardOpenOption.WRITE)) {
                seaTunnelRestClient.writeMasterJobLogFile(clientId, engineJobId, output);
            }
            if (Files.size(raw) == 0L) {
                return null;
            }
            maskSensitiveFile(raw, masked);
            if (Files.size(masked) == 0L) {
                return null;
            }
            keepMasked = true;
            return masked;
        } finally {
            deleteStagedLog(raw);
            if (!keepMasked) {
                deleteStagedLog(masked);
            }
        }
    }

    /** Masks one bounded line at a time; an oversized line is dropped to avoid leaking a credential. */
    private void maskSensitiveFile(Path source, Path destination) throws IOException {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                        Files.newInputStream(source), StandardCharsets.UTF_8));
             BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(
                        Files.newOutputStream(destination, StandardOpenOption.TRUNCATE_EXISTING, StandardOpenOption.WRITE),
                        StandardCharsets.UTF_8))) {
            StringBuilder line = new StringBuilder(1024);
            boolean oversized = false;
            int current;
            while ((current = reader.read()) != -1) {
                if (current == '\n') {
                    writeMaskedLine(writer, line, oversized);
                    writer.write('\n');
                    line.setLength(0);
                    oversized = false;
                } else if (!oversized) {
                    if (line.length() >= MAX_MASKABLE_LOG_LINE_CHARS) {
                        line.setLength(0);
                        oversized = true;
                    } else {
                        line.append((char) current);
                    }
                }
            }
            if (oversized || line.length() > 0) {
                writeMaskedLine(writer, line, oversized);
            }
        }
    }

    private void writeMaskedLine(BufferedWriter writer, StringBuilder line, boolean oversized) throws IOException {
        if (oversized) {
            writer.write("[omitted oversized Engine log line]");
        } else {
            writer.write(HoconSensitiveMaskUtil.maskSensitiveText(line.toString()));
        }
    }

    /** Recover the last complete legacy frame without modifying the source file. */
    private LegacyArchive inspectLegacyArchive(Path path) throws IOException {
        long openAt = -1L;
        long bodyAt = -1L;
        long deltaFrom = 0L;
        long end = Files.size(path);
        String hash = "";
        EngineCursor cursor = EngineCursor.EMPTY;
        try (InputStream file = new BufferedInputStream(Files.newInputStream(path))) {
            long position = 0L;
            long lineStart = 0L;
            byte[] head = new byte[1024];
            int length = 0;
            int current;
            while (position < end && (current = file.read()) != -1) {
                position++;
                if (current != '\n') {
                    if (length < head.length) {
                        head[length++] = (byte) current;
                    }
                    continue;
                }
                String line = new String(head, 0, length, StandardCharsets.UTF_8).stripTrailing();
                if (line.startsWith(ENGINE_SNAPSHOT_MARKER + " sha256=") && line.endsWith(" ===")) {
                    if (openAt >= 0) {
                        end = openAt;
                        break;
                    }
                    openAt = lineStart;
                    bodyAt = position;
                    hash = StringUtils.substringBetween(line, "sha256=", " ");
                    String from = StringUtils.substringBetween(line, " fromBytes=", " ");
                    deltaFrom = from != null && from.matches("[0-9]{1,18}") ? Long.parseLong(from) : 0;
                } else if (openAt >= 0 && ENGINE_SNAPSHOT_END_MARKER.equals(line)) {
                    // The archive adds one platform newline before END, not part of the Engine payload.
                    long payload = Math.max(0, lineStart - bodyAt - System.lineSeparator().length());
                    if (hash != null && hash.matches("[a-f0-9]{64}")) {
                        cursor = new EngineCursor(deltaFrom + payload, hash, false);
                    }
                    openAt = -1L;
                }
                lineStart = position;
                length = 0;
            }
            if (openAt >= 0) {
                end = openAt;
            }
        }

        Path statePath = path.resolveSibling(path.getFileName() + ".engine-state");
        if (Files.isRegularFile(statePath)) {
            Properties properties = new Properties();
            try (InputStream input = Files.newInputStream(statePath)) {
                properties.load(input);
                // Only reuse terminal state if the sidecar agrees with the last complete frame.
                boolean terminal = Boolean.parseBoolean(properties.getProperty("terminalCollected"));
                if (terminal && cursor.bytes() > 0) {
                    for (String name : properties.stringPropertyNames()) {
                        if (name.startsWith("node.") && name.endsWith(".hash")
                                && cursor.hash().equals(properties.getProperty(name))) {
                            cursor = new EngineCursor(cursor.bytes(), cursor.hash(), true);
                            break;
                        }
                    }
                }
            } catch (IOException | IllegalArgumentException e) {
                log.warn("Cannot read legacy Engine cursor, path={}", statePath, e);
            }
        }
        return new LegacyArchive(end, cursor);
    }

    private String sha256(Path source) throws IOException {
        MessageDigest digest = newSha256();
        try (InputStream input = Files.newInputStream(source)) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
            }
        }
        return HexFormat.of().formatHex(digest.digest());
    }

    private String sha256Prefix(Path source, long byteCount) throws IOException {
        MessageDigest digest = newSha256();
        long remaining = byteCount;
        try (InputStream input = Files.newInputStream(source)) {
            byte[] buffer = new byte[8192];
            while (remaining > 0L) {
                int read = input.read(buffer, 0, (int) Math.min(buffer.length, remaining));
                if (read < 0) {
                    return "";
                }
                digest.update(buffer, 0, read);
                remaining -= read;
            }
        }
        return HexFormat.of().formatHex(digest.digest());
    }

    private MessageDigest newSha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    private void deleteStagedLog(Path path) {
        if (path == null) {
            return;
        }
        try {
            Files.deleteIfExists(path);
        } catch (IOException e) {
            log.warn("Delete temporary Engine log file failed, path={}", path, e);
        }
    }

}
