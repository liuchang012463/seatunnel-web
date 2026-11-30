package org.apache.seatunnel.web.api.alarm.webhook;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.seatunnel.web.dao.entity.AlarmChannelEntity;
import org.apache.seatunnel.web.dao.repository.AlarmChannelDao;
import org.junit.jupiter.api.Test;
import org.springframework.boot.web.context.WebServerInitializedEvent;
import org.springframework.boot.web.server.WebServer;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DefaultWebhookAlarmServiceTest {

    @Test
    void recordsAndCapsReceivedWebhookMessagesInReverseChronologicalOrder() {
        DefaultWebhookAlarmService service = new DefaultWebhookAlarmService();
        ReflectionTestUtils.setField(service, "objectMapper", new ObjectMapper());

        DefaultWebhookAlarmService.DefaultWebhookMessageVO first = service.recordReceived(
                "{\"title\":\"任务[job-a]状态变更为 FAILED\",\"severity\":\"CRITICAL\",\"content\":\"连接超时\"}",
                Map.of("content-type", "application/json"));
        DefaultWebhookAlarmService.DefaultWebhookMessageVO second = service.recordReceived(
                "plain-text-alert",
                Map.of());

        assertEquals(1L, first.getId());
        assertEquals("任务[job-a]状态变更为 FAILED", first.getTitle());
        assertEquals("CRITICAL", first.getSeverity());
        assertEquals("连接超时", first.getContent());
        assertEquals(2L, second.getId());
        assertEquals("Webhook 告警通知", second.getTitle());
        assertEquals("plain-text-alert", second.getPayload());

        List<DefaultWebhookAlarmService.DefaultWebhookMessageVO> recent = service.listRecentMessages(10);
        assertEquals(2, recent.size());
        assertEquals(2L, recent.get(0).getId());
        assertEquals(1L, recent.get(1).getId());
    }

    @Test
    void syncsDefaultLoopbackPortWithoutOverridingCustomExternalWebhookUrl() {
        DefaultWebhookAlarmService service = new DefaultWebhookAlarmService();
        AlarmChannelDao dao = mock(AlarmChannelDao.class);
        ReflectionTestUtils.setField(service, "objectMapper", new ObjectMapper());
        ReflectionTestUtils.setField(service, "alarmChannelDao", dao);

        AlarmChannelEntity loopbackChannel = new AlarmChannelEntity();
        loopbackChannel.setId(DefaultWebhookAlarmService.DEFAULT_CHANNEL_ID);
        loopbackChannel.setConfigJson("{\"url\":\"http://127.0.0.1:9527/api/v1/alarm/webhook/default\",\"method\":\"POST\"}");
        when(dao.queryById(DefaultWebhookAlarmService.DEFAULT_CHANNEL_ID)).thenReturn(loopbackChannel);

        WebServer server = mock(WebServer.class);
        when(server.getPort()).thenReturn(19527);
        WebServerInitializedEvent event = mock(WebServerInitializedEvent.class);
        when(event.getWebServer()).thenReturn(server);

        service.syncDefaultWebhookPort(event);
        verify(dao).updateById(argThat(updated ->
                updated != null
                        && DefaultWebhookAlarmService.DEFAULT_CHANNEL_ID.equals(updated.getId())
                        && updated.getConfigJson().contains("http://127.0.0.1:19527/api/v1/alarm/webhook/default")));

        AlarmChannelEntity customChannel = new AlarmChannelEntity();
        customChannel.setId(DefaultWebhookAlarmService.DEFAULT_CHANNEL_ID);
        customChannel.setConfigJson("{\"url\":\"https://hooks.example.com/alarm\",\"method\":\"POST\"}");
        AlarmChannelDao customDao = mock(AlarmChannelDao.class);
        when(customDao.queryById(DefaultWebhookAlarmService.DEFAULT_CHANNEL_ID)).thenReturn(customChannel);
        ReflectionTestUtils.setField(service, "alarmChannelDao", customDao);

        service.syncDefaultWebhookPort(event);
        verify(customDao, never()).updateById(org.mockito.ArgumentMatchers.any());
        assertTrue(service.listRecentMessages(1).isEmpty());
    }
}
