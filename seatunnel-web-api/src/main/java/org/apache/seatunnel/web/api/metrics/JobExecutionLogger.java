package org.apache.seatunnel.web.api.metrics;

import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.api.utils.RedactedErrors;

import java.io.IOException;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/** Formats and masks execution events before sending them to the shared archive. */
@Slf4j
public class JobExecutionLogger {

    private static final DateTimeFormatter FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private final String instanceKey;
    private final LogSink sink;

    @FunctionalInterface
    public interface LogSink {
        void append(String entry) throws IOException;
    }

    public JobExecutionLogger(String instanceKey, LogSink sink) {
        this.instanceKey = instanceKey;
        this.sink = sink;
    }

    public void info(String message) {
        offer("INFO", message);
    }

    public void warn(String message) {
        offer("WARN", message);
    }

    public void error(String message) {
        offer("ERROR", message);
    }

    public void error(String message, Throwable cause) {
        offer("ERROR", message);
        if (cause != null) {
            StringWriter stack = new StringWriter();
            cause.printStackTrace(new PrintWriter(stack));
            offer("ERROR", stack.toString());
        }
    }

    private void offer(String level, String message) {
        String time = FORMATTER.format(LocalDateTime.now());
        String entry = "[" + time + "] [" + level + "] " + RedactedErrors.mask(message);
        try {
            sink.append(entry);
        } catch (IOException e) {
            log.error("Failed to archive execution log, instance={}", instanceKey, e);
        }
    }
}
