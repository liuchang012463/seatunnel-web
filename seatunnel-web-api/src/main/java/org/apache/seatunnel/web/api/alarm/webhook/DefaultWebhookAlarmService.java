package org.apache.seatunnel.web.api.alarm.webhook;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.Resource;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.dao.entity.AlarmChannelEntity;
import org.apache.seatunnel.web.dao.repository.AlarmChannelDao;
import org.springframework.boot.web.context.WebServerInitializedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Date;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 内置默认 Webhook 接收器与端口同步服务。
 *
 * <p>提供开箱即用的本地 Webhook 接收端点（/api/v1/alarm/webhook/default），
 * 使系统默认告警通道无需外部服务即可完成连通性测试与任务失败告警闭环，
 * 并保留最近收到的回调消息供核对。</p>
 */
@Service
@Slf4j
public class DefaultWebhookAlarmService {

    public static final Long DEFAULT_CHANNEL_ID = 1L;
    public static final String DEFAULT_WEBHOOK_PATH = "/api/v1/alarm/webhook/default";
    private static final int MAX_RECENT_MESSAGES = 100;
    private static final Pattern LOOPBACK_URL_PATTERN = Pattern.compile(
            "^http://127\\.0\\.0\\.1:(\\d+)" + Pattern.quote(DEFAULT_WEBHOOK_PATH) + "$");

    private final AtomicLong sequence = new AtomicLong(0);
    private final Deque<DefaultWebhookMessageVO> recentMessages = new ConcurrentLinkedDeque<>();

    @Resource
    private ObjectMapper objectMapper;

    @Resource
    private AlarmChannelDao alarmChannelDao;

    /**
     * 记录内置 Webhook 端点收到的告警消息。
     */
    public DefaultWebhookMessageVO recordReceived(String rawPayload, Map<String, String> headers) {
        Object parsedPayload = parsePayload(rawPayload);
        String title = extractTextField(parsedPayload, "title");
        String severity = extractTextField(parsedPayload, "severity");
        String content = extractTextField(parsedPayload, "content");

        DefaultWebhookMessageVO entry = DefaultWebhookMessageVO.builder()
                .id(sequence.incrementAndGet())
                .receivedAt(new Date())
                .title(title != null ? title : "Webhook 告警通知")
                .severity(severity)
                .content(content)
                .payload(parsedPayload)
                .build();

        recentMessages.addFirst(entry);
        while (recentMessages.size() > MAX_RECENT_MESSAGES) {
            recentMessages.pollLast();
        }

        log.info("Default webhook receiver accepted alarm message, seq={}, title={}, severity={}, headerCount={}",
                entry.getId(), entry.getTitle(), entry.getSeverity(), headers == null ? 0 : headers.size());
        return entry;
    }

    /**
     * 返回最近接收到的内置 Webhook 消息（按接收时间倒序）。
     */
    public List<DefaultWebhookMessageVO> listRecentMessages(int limit) {
        int capped = Math.max(1, Math.min(limit, MAX_RECENT_MESSAGES));
        List<DefaultWebhookMessageVO> list = new ArrayList<>(capped);
        for (DefaultWebhookMessageVO message : recentMessages) {
            if (list.size() >= capped) {
                break;
            }
            list.add(message);
        }
        return list;
    }

    /**
     * 当后端监听非默认 9527 端口（例如自定义 SERVER_PORT 或随机测试端口）时，
     * 自动同步内置默认 Webhook 通道 URL 中的本地回环端口。
     */
    @EventListener(WebServerInitializedEvent.class)
    public void syncDefaultWebhookPort(WebServerInitializedEvent event) {
        int port = event.getWebServer() == null ? -1 : event.getWebServer().getPort();
        if (port <= 0 || alarmChannelDao == null || objectMapper == null) {
            return;
        }
        try {
            AlarmChannelEntity channel = alarmChannelDao.queryById(DEFAULT_CHANNEL_ID);
            if (channel == null || channel.getConfigJson() == null || channel.getConfigJson().isBlank()) {
                return;
            }
            Map<String, Object> config = objectMapper.readValue(
                    channel.getConfigJson(), new TypeReference<LinkedHashMap<String, Object>>() {
                    });
            Object urlObj = config.get("url");
            if (!(urlObj instanceof String currentUrl)) {
                return;
            }
            Matcher matcher = LOOPBACK_URL_PATTERN.matcher(currentUrl.trim());
            if (!matcher.matches()) {
                // 用户已自定义外部 Webhook URL，尊重用户配置不覆盖
                return;
            }
            int configuredPort = Integer.parseInt(matcher.group(1));
            if (configuredPort == port) {
                return;
            }
            String updatedUrl = "http://127.0.0.1:" + port + DEFAULT_WEBHOOK_PATH;
            config.put("url", updatedUrl);
            AlarmChannelEntity update = new AlarmChannelEntity();
            update.setId(DEFAULT_CHANNEL_ID);
            update.setConfigJson(objectMapper.writeValueAsString(config));
            update.setUpdateTime(new Date());
            alarmChannelDao.updateById(update);
            log.info("Synced default webhook channel port from {} to {}", configuredPort, port);
        } catch (Exception e) {
            log.warn("Skip syncing default webhook channel port on server startup", e);
        }
    }

    private Object parsePayload(String rawPayload) {
        if (rawPayload == null || rawPayload.isBlank()) {
            return Map.of();
        }
        if (objectMapper != null) {
            try {
                return objectMapper.readValue(rawPayload, Object.class);
            } catch (Exception ignored) {
                // Keep raw text when caller sends plain text payload.
            }
        }
        return rawPayload;
    }

    private static String extractTextField(Object payload, String fieldName) {
        if (payload instanceof Map<?, ?> map) {
            Object value = map.get(fieldName);
            return value == null ? null : String.valueOf(value);
        }
        return null;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class DefaultWebhookMessageVO {
        private Long id;
        private Date receivedAt;
        private String title;
        private String severity;
        private String content;
        private Object payload;
    }
}
