package org.apache.seatunnel.web.api.log;

import java.util.List;

public record JobLogErrorPage(long total, int page, int pageSize, boolean hasMore, List<Event> events, boolean pending) {
    public JobLogErrorPage(long total, int page, int pageSize, boolean hasMore, List<Event> events) {
        this(total, page, pageSize, hasMore, events, false);
    }

    public record Event(long lineNumber, String summary, List<String> lines) {
    }
}
