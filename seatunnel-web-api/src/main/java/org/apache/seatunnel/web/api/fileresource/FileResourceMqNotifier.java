package org.apache.seatunnel.web.api.fileresource;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.seatunnel.plugin.messaging.api.MessageClient;
import org.apache.seatunnel.plugin.messaging.api.MessagePushCommand;
import org.apache.seatunnel.plugin.messaging.api.MessagePushResult;
import org.apache.seatunnel.web.api.message.MessageProperties;
import org.apache.seatunnel.web.api.message.plugin.MessagePluginManager;
import org.springframework.stereotype.Component;

import java.net.URLConnection;
import java.time.Instant;
import java.util.UUID;

/** Publishes the existing file metadata contract for completed file-lake job instances. */
@Slf4j
@Component
@RequiredArgsConstructor
public class FileResourceMqNotifier {
    private final FileMqProperties fileMqProperties;
    private final MessageProperties messageProperties;
    private final MessagePluginManager messagePluginManager;
    private final ObjectMapper objectMapper;

    public ObjectNode fileSyncPayload(String bucket, String objectKey, long size, String etag,
                                      Instant lastModified, Integer ownerId, Long definitionId, Long instanceId) {
        String name = objectKey.substring(objectKey.lastIndexOf('/') + 1);
        ObjectNode node = objectMapper.createObjectNode();
        node.put("eventType", "FILE_UPLOADED");
        node.put("source", "FILE_SYNC");
        node.put("eventId", UUID.randomUUID().toString());
        node.put("bucket", bucket);
        node.put("objectKey", objectKey);
        node.put("logicalPath", "/" + objectKey.replaceFirst("^/+", ""));
        node.put("name", name);
        node.put("size", size);
        node.put("uploadedAt", lastModified.toString());
        node.put("contentType", StringUtils.defaultIfBlank(
                URLConnection.guessContentTypeFromName(name), "application/octet-stream"));
        node.put("etag", etag == null ? null : etag.replaceAll("^\"|\"$", ""));
        node.put("ownerId", ownerId);
        node.putNull("resourceId");
        node.put("providerType", "S3_COMPATIBLE");
        node.putNull("uploadRecordId");
        node.put("jobDefinitionId", definitionId);
        node.put("jobInstanceId", instanceId);
        return node;
    }

    /** One attempt. The caller owns retries and must reuse the same payload (including eventId). */
    public boolean publish(ObjectNode payload) {
        try {
            if (!fileMqProperties.isEnabled() || StringUtils.isBlank(fileMqProperties.getRoutingKey())
                    || !messageProperties.isBrokerConfigured()) {
                log.warn("File lake MQ is unavailable, instanceId={}", payload.path("jobInstanceId").asText());
                return false;
            }
            MessageClient client = messagePluginManager.getClient("RABBITMQ");
            if (client == null) {
                return false;
            }
            String exchange = StringUtils.trimToEmpty(fileMqProperties.getExchange());
            String routingKey = fileMqProperties.getRoutingKey().trim();
            var command = MessagePushCommand.builder()
                    .exchange(exchange)
                    .routingKey(routingKey)
                    .payload(payload)
                    .persistent(true);
            if (exchange.isEmpty()) {
                command.queue(routingKey);
            }
            MessagePushResult result = client.push(messageProperties.toConnectionParam(), command.build());
            return result != null && result.isSuccess();
        } catch (RuntimeException e) {
            log.warn("File lake MQ publish failed, instanceId={}, errorType={}",
                    payload.path("jobInstanceId").asText(), e.getClass().getSimpleName());
            return false;
        }
    }
}
