package org.apache.seatunnel.web.api.lake.file;

import org.apache.seatunnel.plugin.datasource.s3.client.S3ObjectStorageClient;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

@Configuration(proxyBeanMethods = false)
class FileLakeBeans {
    @Bean
    S3ObjectStorageClient fileLakeStorage() {
        return new S3ObjectStorageClient();
    }

    @Bean
    ThreadPoolTaskExecutor fileLakeNotificationExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(2);
        executor.setThreadNamePrefix("file-lake-mq-");
        return executor;
    }
}
