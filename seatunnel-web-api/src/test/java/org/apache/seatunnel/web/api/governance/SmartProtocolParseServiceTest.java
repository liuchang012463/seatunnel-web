package org.apache.seatunnel.web.api.governance;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.spi.bean.dto.governance.SmartProtocolParseDTO;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import reactor.core.publisher.Flux;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class SmartProtocolParseServiceTest {

    private static final SmartProtocolParseDTO LOCAL_SAMPLE =
            new SmartProtocolParseDTO(null, "unit_code: U-01\nequip_state: ready", List.of("unit_code"));
    private static final String MODEL_RESULT = """
            {"format":"TEXT","fields":[
               {"fieldName":"unit_code","jsonPath":"$.unit_code","dataType":"STRING","sampleValue":"U-01","comment":"单位编码"}
             ],"suggestedMappings":[
               {"sourceField":"imagined","targetField":"dept_code"},
               {"sourceField":"unit_code","targetField":"unknown"},
               {"sourceField":"unit_code","targetField":"dept_code"}
             ]}
            """;

    private final ObjectMapper mapper = new ObjectMapper();
    private final DefaultListableBeanFactory beans = new DefaultListableBeanFactory();
    private final SmartProtocolParseService service = new SmartProtocolParseService(
            beans.getBeanProvider(ChatClient.class), new ProtocolSampleParser(mapper), mapper, Duration.ofMillis(150));

    @Test
    void usesConfiguredModelForUnfamiliarSamplesAndSuggestsDifferentFieldNames() throws Exception {
        var prompt = stubModel(Flux.just("```json\n", MODEL_RESULT, "```"));
        String sample = "UNIT[U-01] STATE[ready]";
        var result = service.describe(new SmartProtocolParseDTO(null, sample, List.of("dept_code")));

        assertEquals("LLM", result.parseEngine());
        assertEquals("TEXT", result.format());
        var field = result.fields().getFirst();
        assertEquals("$.unit_code", field.jsonPath());
        assertEquals("STRING", field.dataType());
        assertEquals("U-01", field.sampleValue());
        assertEquals("单位编码", field.comment());
        assertEquals(1, result.suggestedMappings().size());
        assertEquals("unit_code", result.suggestedMappings().getFirst().sourceField());
        assertEquals("dept_code", result.suggestedMappings().getFirst().targetField());
        var input = ArgumentCaptor.forClass(String.class);
        verify(prompt).user(input.capture());
        var payload = mapper.readTree(input.getValue());
        assertEquals(sample, payload.path("samplePayload").asText());
        assertEquals("dept_code", payload.path("targetFields").path(0).asText());
    }

    @Test
    void fallsBackToLocalRulesWhenModelIsUnconfigured() {
        var result = service.describe(LOCAL_SAMPLE);
        assertEquals("LOCAL_RULE", result.parseEngine());
        assertEquals("KV", result.format());
        assertEquals("U-01", result.fields().getFirst().sampleValue());
        assertEquals("unit_code", result.suggestedMappings().getFirst().targetField());
    }

    @Test
    void fallsBackWhenModelCannotBeReached() {
        stubModel(Flux.error(new IllegalStateException("模拟调用失败")));
        assertEquals("LOCAL_RULE", service.describe(LOCAL_SAMPLE).parseEngine());
    }

    @Test
    void cancelsStalledModelEvenAfterReceivingPartOfTheResponse() {
        var cancelled = new AtomicBoolean();
        var stalled = Flux.<String>never().doOnCancel(() -> cancelled.set(true));
        stubModel(Flux.just("{").concatWith(stalled));
        assertEquals("LOCAL_RULE", service.describe(LOCAL_SAMPLE).parseEngine());
        assertTrue(cancelled.get());
    }

    @Test
    void fallsBackWhenResponseHasNoUsableFieldDescriptions() {
        stubModel(Flux.just("{\"format\":\"JSON\",\"fields\":[]}"));
        assertEquals("LOCAL_RULE", service.describe(LOCAL_SAMPLE).parseEngine());
    }

    @Test
    void rejectsAnOversizedSampleBeforeCallingModel() {
        var client = mock(ChatClient.class);
        beans.registerSingleton("jobLogChatClient", client);
        var request = new SmartProtocolParseDTO(null, "x".repeat(32769), null);
        assertThrows(ServiceException.class, () -> service.describe(request));
        verifyNoInteractions(client);
    }

    private ChatClient.ChatClientRequestSpec stubModel(Flux<String> chunks) {
        var client = mock(ChatClient.class);
        var request = mock(ChatClient.ChatClientRequestSpec.class);
        var response = mock(ChatClient.StreamResponseSpec.class);
        beans.registerSingleton("jobLogChatClient", client);
        when(client.prompt()).thenReturn(request);
        when(request.system(anyString())).thenReturn(request);
        when(request.user(anyString())).thenReturn(request);
        when(request.stream()).thenReturn(response);
        when(response.content()).thenReturn(chunks);
        return request;
    }
}
