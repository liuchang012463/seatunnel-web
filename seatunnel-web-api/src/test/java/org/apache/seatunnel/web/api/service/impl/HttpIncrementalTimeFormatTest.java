package org.apache.seatunnel.web.api.service.impl;

import com.sun.net.httpserver.HttpServer;
import com.typesafe.config.ConfigFactory;
import org.apache.seatunnel.web.api.service.DataSourceService;
import org.apache.seatunnel.web.common.enums.JobDefinitionMode;
import org.apache.seatunnel.web.common.enums.TaskExecutionMode;
import org.apache.seatunnel.web.common.utils.JSONUtils;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.core.time.IncrementalConfigResolver;
import org.apache.seatunnel.web.core.time.IncrementalSqlRenderer;
import org.apache.seatunnel.web.dao.entity.DataSource;
import org.apache.seatunnel.web.dao.entity.JobDefinitionContentEntity;
import org.apache.seatunnel.web.dao.entity.JobDefinitionEntity;
import org.apache.seatunnel.web.dao.entity.JobSchedule;
import org.apache.seatunnel.web.dao.repository.DataSourceDao;
import org.apache.seatunnel.web.dao.repository.IncrementalBatchControlDao;
import org.apache.seatunnel.web.dao.repository.IncrementalBatchRecordDao;
import org.apache.seatunnel.web.dao.repository.JobDefinitionContentDao;
import org.apache.seatunnel.web.dao.repository.JobDefinitionDao;
import org.apache.seatunnel.web.dao.repository.JobInstanceDao;
import org.apache.seatunnel.web.dao.repository.JobScheduleDao;
import org.apache.seatunnel.web.spi.bean.dto.config.JobScheduleConfig;
import org.apache.seatunnel.web.spi.enums.DbType;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class HttpIncrementalTimeFormatTest {
    private static final String FORMAT = "yyMMddHHmmss";
    private static final String CRON = "0 0/5 * * * ?";
    private static final String BODY = "{\"start\":${window_start},\"end\":${window_end},\"query\":${query_start}}";

    @Mock private DataSourceService dataSourceService;
    @Mock private DataSourceDao dataSourceDao;
    @Mock private JobDefinitionDao jobDefinitionDao;
    @Mock private JobDefinitionContentDao jobDefinitionContentDao;
    @Mock private JobInstanceDao jobInstanceDao;
    @Mock private JobScheduleDao jobScheduleDao;
    @Mock private IncrementalBatchControlDao controlDao;
    @Mock private IncrementalBatchRecordDao recordDao;

    @InjectMocks private DataSourceCatalogServiceImpl catalog;
    @InjectMocks private IncrementalBatchServiceImpl batch;

    @Test
    void parsesWithTheConfiguredFormatInThePathQueryHeadersAndBody() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var requestUri = new AtomicReference<String>();
        var header = new AtomicReference<String>();
        var body = new AtomicReference<String>();
        var calls = new AtomicInteger();
        server.createContext("/events", exchange -> {
            calls.incrementAndGet();
            requestUri.set(exchange.getRequestURI().toString());
            header.set(exchange.getRequestHeaders().getFirst("X-Window-End"));
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            var response = "{}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, response.length);
            try (var output = exchange.getResponseBody()) {
                output.write(response);
            }
        });
        server.start();
        try {
            when(dataSourceService.selectById(1L)).thenReturn(httpSource(server.getAddress().getPort()));
            var result = catalog.parseHttpResponse(1L, request(FORMAT));
            assertEquals(200, result.get("status"));
            assertTrue(requestUri.get().matches("/events/\\d{12}\\?from=\\d{12}"));
            assertTrue(header.get().matches("\\d{12}"));
            var json = JSONUtils.parseObject(body.get(), com.fasterxml.jackson.databind.JsonNode.class);
            assertTrue(json.path("start").asText().matches("\\d{12}"));
            assertEquals(header.get(), json.path("end").asText());
            assertEquals(json.path("start").asText(), json.path("query").asText());
            var invalid = assertThrows(ServiceException.class, () -> catalog.parseHttpResponse(1L, request("yyyyMMddXXX")));
            assertTrue(invalid.getMessage().contains("HTTP 增量时间格式不合法"));
            assertEquals(1, calls.get());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void hoconPreviewAndPreparedRuntimeWindowShareTheConfiguredFormat() {
        var source = httpSource(1);
        when(dataSourceDao.queryById(1L)).thenReturn(source);
        var definition = new JobDefinitionEntity();
        definition.setMode(JobDefinitionMode.GUIDE_SINGLE_INCREMENTAL);
        definition.setSourceDatasourceId(1L);
        when(jobDefinitionDao.queryById(4L)).thenReturn(definition);

        var workflow = Map.<String, Object>of("source", Map.of("dbType", "HTTP", "incrementalConfig",
                Map.of("enabled", true, "fieldName", "event_time", "startValue", "2026-11-27 10:31:46",
                        "timeFormat", FORMAT)));
        var config = schedule();
        var persisted = new JobSchedule();
        persisted.setCronExpression(CRON);
        persisted.setScheduleConfig(JSONUtils.toJsonString(config));
        when(jobScheduleDao.queryByJobDefinitionId(4L)).thenReturn(persisted);
        var content = new JobDefinitionContentEntity();
        content.setDefinitionContent(JSONUtils.toJsonString(workflow));
        when(jobDefinitionContentDao.queryLatestByJobDefinitionId(4L)).thenReturn(content);

        var sourceConfig = ConfigFactory.parseMap(Map.of("dbType", "HTTP", "method", "POST", "body", BODY));
        IncrementalConfigResolver.resolve(workflow, config);
        var preview = IncrementalSqlRenderer.render(sourceConfig, config);
        assertTrue(preview.getString("body").contains("261127103146"));

        var runtime = batch.prepare(4L);
        assertFalse(runtime.isSkipped());
        var values = runtime.getRuntimeParams();
        assertEquals("261127103146", values.get("window_start"));
        assertTrue(values.get("window_end").matches("\\d{12}"));
        assertEquals("261127103146", values.get("query_start"));
        config.setRuntimeParams(values);
        var rendered = IncrementalSqlRenderer.render(sourceConfig, config);
        assertTrue(rendered.getString("body").contains(values.get("window_end")));
    }

    private static Map<String, Object> request(String format) {
        return Map.of("path", "/events/${query_start}", "method", "POST", "timeFormat", format,
                "params", Map.of("from", "${window_start}"), "headers", Map.of("X-Window-End", "${window_end}"),
                "body", BODY);
    }

    private static JobScheduleConfig schedule() {
        var schedule = new JobScheduleConfig();
        schedule.setExecutionMode(TaskExecutionMode.AUTO);
        schedule.setScheduleType("minute");
        schedule.setCronExpression(CRON);
        schedule.setMinuteValue(Map.of("intervalMinute", 5));
        return schedule;
    }

    private static DataSource httpSource(int port) {
        var source = new DataSource();
        source.setId(1L);
        source.setDbType(DbType.HTTP);
        source.setConnectionParams("{\"baseUrl\":\"http://127.0.0.1:" + port + "\"}");
        return source;
    }
}
