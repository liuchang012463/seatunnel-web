package org.apache.seatunnel.web.api.alarm.repository;

import org.apache.seatunnel.web.api.alarm.event.JobStatusChangedEvent;

/**
 * Read-side lookup of basic job instance info, used to enrich alarm messages
 * when the status-change event does not carry the full context.
 *
 * <p>
 * Kept as a narrow interface so the alarm engine can be unit-tested with an
 * in-memory implementation.
 * </p>
 */
public interface JobInstanceLookup {

    JobInstanceBasic lookup(Long jobInstanceId);

    /**
     * Resolve instance context using both instanceId and optional event hints
     * (such as jobModeHint/jobDefinitionId for offline import tasks).
     */
    default JobInstanceBasic lookup(JobStatusChangedEvent event) {
        return event == null ? null : lookup(event.getJobInstanceId());
    }
}
