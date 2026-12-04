package org.apache.seatunnel.web.api.governance;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.plugin.datasource.s3.client.S3ObjectStorageClient;
import org.apache.seatunnel.web.api.fileresource.storage.S3CompatibleFileResourceStorageProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/** Only the validated standard distribution can enter this bucket. */
@Component
@Profile("mysql")
@RequiredArgsConstructor
@Slf4j
class EdgeAgentReleaseStorage {
    private static final String PREFIX = "s3://";
    private final S3CompatibleFileResourceStorageProvider provider;
    private final S3ObjectStorageClient client = new S3ObjectStorageClient();

    @Value("${edge-agent.release-bucket:seatunnel-edge-agent-releases}")
    private String bucket;

    String upload(String key, Path source) throws IOException {
        if (bucket.equals(provider.bucket())) {
            throw GovernanceSupport.invalid("Edge Agent 发行包需要独立存储桶");
        }
        var connection = provider.backendConnectionForBucket(bucket);
        try (var input = Files.newInputStream(source)) {
            client.ensureBucket(connection);
            client.putObject(connection, key, input, Files.size(source), "application/octet-stream");
        } catch (RuntimeException error) {
            log.warn("Edge Agent 标准发行包上传失败: bucket={}, type={}", bucket, error.getClass().getSimpleName());
            throw GovernanceSupport.invalid("无法上传发行包，请检查对象存储连接及桶权限。原发行包未变更");
        }
        return PREFIX + bucket + "/" + key;
    }

    static boolean handles(String location) {
        return location.startsWith(PREFIX);
    }

    void requireReadable(String location, Long size) {
        var object = parse(location);
        try {
            long actual = client.headObject(provider.backendConnectionForBucket(object.bucket()), object.key()).getContentLength();
            if (size != null && size != actual) throw new IllegalStateException("Release size changed");
        } catch (RuntimeException error) {
            log.warn("Edge Agent 发行包不可读: location={}, type={}", location, error.getClass().getSimpleName());
            throw GovernanceSupport.invalid("无法读取托管发行包，请重试或联系管理员重新上传");
        }
    }

    void download(String location, OutputStream output) throws IOException {
        var object = parse(location);
        client.downloadObject(provider.backendConnectionForBucket(object.bucket()), object.key(), output);
    }

    void delete(String location) {
        var object = parse(location);
        client.deleteObjects(provider.backendConnectionForBucket(object.bucket()), List.of(object.key()));
    }

    private static ReleaseObject parse(String location) {
        int slash = location.indexOf('/', PREFIX.length());
        return new ReleaseObject(location.substring(PREFIX.length(), slash), location.substring(slash + 1));
    }

    private record ReleaseObject(String bucket, String key) {}
}
