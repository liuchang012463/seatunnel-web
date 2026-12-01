package org.apache.seatunnel.web.api.log;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.beans.factory.ObjectProvider;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.common.utils.NonNullFunctions;

import java.util.List;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class JobLogFaultDiagnosisServiceTest {

    @Mock
    private JobLogService jobLogService;

    @Mock
    private ObjectProvider<ChatClient> chatClientProvider;

    @Test
    void fallsBackToDataSourceClassificationWhenAiIsUnavailable() {
        Long instanceId = 11L;
        JobMode mode = JobMode.BATCH;
        JobLogContext context = new JobLogContext(
                instanceId,
                21L,
                null,
                null,
                mode,
                "source { plugin = Jdbc password = secret }",
                null,
                "FAILED"
        );
        JobLogEntry error = new JobLogEntry(
                1L,
                2L,
                "2026-08-05 10:00:01",
                "ERROR",
                "WEB",
                JobLogParser.CATEGORY_ERROR,
                "ERROR",
                "connection refused while reading JDBC source",
                "[2026-08-05 10:00:01] [ERROR] connection refused while reading JDBC source",
                1000L
        );
        JobLogAnalysisResult analysis = new JobLogAnalysisResult(
                instanceId,
                mode.name(),
                2,
                1,
                0,
                List.of(),
                List.of(),
                List.of(),
                List.of(error),
                List.of()
        );
        when(jobLogService.resolve(instanceId, mode)).thenReturn(context);
        when(jobLogService.analyze(instanceId, mode)).thenReturn(analysis);
        when(chatClientProvider.getIfAvailable()).thenReturn(null);

        JobLogFaultDiagnosisResult result = new JobLogFaultDiagnosisService(
                jobLogService,
                new ObjectMapper(),
                chatClientProvider
        ).diagnose(instanceId, mode);

        assertFalse(result.aiUsed());
        assertEquals("DATA_SOURCE", result.faultType());
        assertEquals("数据源", result.faultTypeLabel());
        assertEquals("RULE", result.provider());
    }

    @Test
    void rejectsDiagnosisWhenTaskIsNotFailed() {
        Long instanceId = 12L;
        JobMode mode = JobMode.BATCH;
        JobLogContext context = new JobLogContext(
                instanceId,
                21L,
                null,
                null,
                mode,
                "source { plugin = Jdbc }",
                null,
                "FINISHED"
        );
        when(jobLogService.resolve(instanceId, mode)).thenReturn(context);

        JobLogFaultDiagnosisService service = new JobLogFaultDiagnosisService(
                jobLogService,
                new ObjectMapper(),
                chatClientProvider
        );

        assertThrows(ServiceException.class, () -> service.diagnose(instanceId, mode));
    }

    @Test
    void streamsRuleFallbackStatusTextAndFinalResult() {
        Long instanceId = 13L;
        JobMode mode = JobMode.BATCH;
        JobLogContext context = new JobLogContext(
                instanceId,
                21L,
                null,
                null,
                mode,
                "source { plugin = Jdbc }",
                null,
                "FAILED"
        );
        JobLogAnalysisResult analysis = new JobLogAnalysisResult(
                instanceId,
                mode.name(),
                1,
                1,
                0,
                List.of(),
                List.of(),
                List.of(),
                List.of(new JobLogEntry(1L, 1L, null, "ERROR", "WEB", "ERROR", "ERROR", "timeout", "timeout", null)),
                List.of()
        );
        when(jobLogService.resolve(instanceId, mode)).thenReturn(context);
        when(jobLogService.analyze(instanceId, mode)).thenReturn(analysis);
        when(chatClientProvider.getIfAvailable()).thenReturn(null);

        List<JobLogDiagnosisStreamEvent> events = new JobLogFaultDiagnosisService(
                jobLogService,
                new ObjectMapper(),
                chatClientProvider
        ).streamDiagnose(instanceId, mode).collectList().block();

        assertEquals(List.of("status", "status", "delta", "delta", "result", "done"),
                events.stream().map(NonNullFunctions.from(JobLogDiagnosisStreamEvent::type)).toList());
        assertEquals("正在读取失败任务的错误上下文与执行流程...", events.get(0).content());
        assertEquals("模型服务响应超时或不可用，正在使用规则证据完成定位...", events.get(1).content());
        List<String> deltas = events.stream()
                .filter(event -> "delta".equals(event.type()))
                .map(NonNullFunctions.from(JobLogDiagnosisStreamEvent::content))
                .collect(Collectors.toList());
        assertTrue(deltas.size() > 1);
        assertEquals("已完成规则分析，故障归因：传输链路。采集端与引接目标之间的传输链路异常或超时",
                String.join("", deltas));
        assertEquals("TRANSPORT", events.get(events.size() - 2).result().faultType());
    }

    @Test
    void passesExtractedErrorContextWindowsInsteadOfRawNoiseToModel() {
        Long instanceId = 14L;
        JobMode mode = JobMode.BATCH;
        JobLogContext context = new JobLogContext(
                instanceId, 21L, null, null, mode, "source { plugin = Jdbc }", null, "FAILED");
        JobLogAnalysisResult analysis = new JobLogAnalysisResult(
                instanceId, mode.name(), 500, 1, 0,
                List.of(), List.of(), List.of(), List.of(), List.of());
        List<String> extracted = List.of(
                "L18 [ENGINE] preparing jdbc connection",
                "L19 [ENGINE] [ERROR] FATAL: password authentication failed",
                "L20 [ENGINE] Caused by: org.postgresql.util.PSQLException"
        );
        when(jobLogService.resolve(instanceId, mode)).thenReturn(context);
        when(jobLogService.analyze(instanceId, mode)).thenReturn(analysis);
        when(jobLogService.extractErrorContext(instanceId, mode)).thenReturn(extracted);

        ChatClient chatClient = org.mockito.Mockito.mock(ChatClient.class);
        ChatClient.ChatClientRequestSpec requestSpec = org.mockito.Mockito.mock(ChatClient.ChatClientRequestSpec.class);
        ChatClient.CallResponseSpec callSpec = org.mockito.Mockito.mock(ChatClient.CallResponseSpec.class);
        when(chatClientProvider.getIfAvailable()).thenReturn(chatClient);
        when(chatClient.prompt()).thenReturn(requestSpec);
        when(requestSpec.system(org.mockito.ArgumentMatchers.anyString())).thenReturn(requestSpec);
        when(requestSpec.user(org.mockito.ArgumentMatchers.anyString())).thenReturn(requestSpec);
        when(requestSpec.call()).thenReturn(callSpec);
        when(callSpec.content()).thenReturn(
                "{\"faultType\":\"DATA_SOURCE\",\"faultTypeLabel\":\"数据源\",\"confidence\":0.92,"
                        + "\"rootCause\":\"数据库认证失败\",\"affectedStage\":\"数据源连接\","
                        + "\"evidence\":[\"L19 password authentication failed\"],"
                        + "\"recommendedActions\":[\"核对数据库用户名与密码\"],\"uncertainties\":[]}");

        JobLogFaultDiagnosisResult result = new JobLogFaultDiagnosisService(
                jobLogService, new ObjectMapper(), chatClientProvider).diagnose(instanceId, mode);

        assertTrue(result.aiUsed());
        ArgumentCaptor<String> userPromptCaptor = ArgumentCaptor.forClass(String.class);
        org.mockito.Mockito.verify(requestSpec).user(userPromptCaptor.capture());
        String promptJson = userPromptCaptor.getValue();
        assertTrue(promptJson.contains("errorContextLogs"));
        assertTrue(promptJson.contains("L19 [ENGINE] [ERROR] FATAL: password authentication failed"));
    }

    @Test
    void streamsGracefulFallbackWhenLocalLogFileIsMissing() {
        Long instanceId = 15L;
        JobMode mode = JobMode.BATCH;
        JobLogContext context = new JobLogContext(
                instanceId, 21L, null, null, mode, "source { plugin = Jdbc }", null, "FAILED");
        when(jobLogService.resolve(instanceId, mode)).thenReturn(context);
        when(jobLogService.extractErrorContext(instanceId, mode))
                .thenReturn(List.of("L0 [INSTANCE] connection refused to database"));
        when(jobLogService.analyze(instanceId, mode))
                .thenThrow(new ServiceException("batch job instance log not exists"));
        when(chatClientProvider.getIfAvailable()).thenReturn(null);

        List<JobLogDiagnosisStreamEvent> events = new JobLogFaultDiagnosisService(
                jobLogService, new ObjectMapper(), chatClientProvider)
                .streamDiagnose(instanceId, mode).collectList().block();

        assertEquals("done", events.get(events.size() - 1).type());
        JobLogFaultDiagnosisResult result = events.get(events.size() - 2).result();
        assertEquals("DATA_SOURCE", result.faultType());
        assertTrue(result.evidence().get(0).contains("connection refused to database"));
    }
}
