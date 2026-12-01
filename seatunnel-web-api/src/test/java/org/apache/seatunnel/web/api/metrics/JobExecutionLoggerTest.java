package org.apache.seatunnel.web.api.metrics;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JobExecutionLoggerTest {

    @Test
    void writesEveryMessageWhenLogVolumeExceedsTheFormerQueueCapacity() {
        StringBuilder archive = new StringBuilder();
        JobExecutionLogger logger = new JobExecutionLogger("BATCH:1", entry -> archive.append(entry).append('\n'));

        for (int index = 0; index < 12_000; index++) {
            logger.info("message-" + index);
        }
        logger.error("failure", new IllegalStateException("boom"));

        String content = archive.toString();
        assertTrue(content.contains("message-0"));
        assertTrue(content.contains("message-11999"));
        assertTrue(content.contains("failure"));
        assertTrue(content.contains("IllegalStateException: boom"));
    }

    /**
     * Credentials must be masked before an entry is sent to the shared archive.
     */
    @Test
    void masksTheCredentialsOfTheEngineText() {
        StringBuilder archive = new StringBuilder();
        JobExecutionLogger logger = new JobExecutionLogger("BATCH:1", entry -> archive.append(entry).append('\n'));

        logger.error("submit failed: password=engine-password");
        logger.error("submit failed", new IllegalStateException("password=cause-password"));

        String content = archive.toString();
        assertTrue(content.contains("submit failed"));
        assertFalse(content.contains("engine-password"));
        assertFalse(content.contains("cause-password"));
        assertTrue(content.contains("******"));
    }
}
