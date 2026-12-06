package org.apache.seatunnel.web.spi.bean.dto;

import java.time.Instant;

/** Optional filters applied to persisted alarm deliveries before pagination. */
public record AlarmRecordFilter(
        Long jobInstanceId, String channelType, String severity, Integer success,
        String keyword, Long ruleId, String newStatus, Instant startTime, Instant endTime) {}
