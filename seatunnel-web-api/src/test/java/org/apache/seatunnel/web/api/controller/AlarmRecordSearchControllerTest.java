package org.apache.seatunnel.web.api.controller;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import org.apache.seatunnel.web.api.service.AlarmRecordService;
import org.apache.seatunnel.web.spi.bean.dto.AlarmRecordFilter;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AlarmRecordSearchControllerTest {
    @Test
    void keepsLegacyRequestParametersAndParsesBeijingOffsetAsAnInstant() throws Exception {
        var controller = new AlarmController();
        var service = mock(AlarmRecordService.class);
        when(service.page(anyInt(), anyInt(), any(AlarmRecordFilter.class))).thenReturn(new Page<>());
        ReflectionTestUtils.setField(controller, "alarmRecordService", service);
        var mvc = MockMvcBuilders.standaloneSetup(controller).build();
        mvc.perform(get("/api/v1/alarm/records")
                        .param("jobInstanceId", "9007199254740993")
                        .param("channelType", "email")
                        .param("success", "0")
                        .param("keyword", "orders_%")
                        .param("ruleId", "34")
                        .param("newStatus", "FAILED")
                        .param("startTime", "2026-12-06T10:00:00+08:00")
                        .param("endTime", "2026-12-06T10:30:00+08:00"))
                .andExpect(status().isOk());
        var captured = ArgumentCaptor.forClass(AlarmRecordFilter.class);
        verify(service).page(eq(1), eq(10), captured.capture());
        assertEquals(new AlarmRecordFilter(9007199254740993L, "email", null, 0, "orders_%", 34L,
                "FAILED", Instant.parse("2026-12-06T02:00:00Z"), Instant.parse("2026-12-06T02:30:00Z")),
                captured.getValue());
        mvc.perform(get("/api/v1/alarm/records").param("startTime", "not-a-date"))
                .andExpect(status().isBadRequest());
    }
}
