package org.apache.seatunnel.web.engine.client;

import org.apache.seatunnel.web.engine.client.rest.SeaTunnelClientResolver;
import org.apache.seatunnel.web.engine.client.rest.SeaTunnelRestClient;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import static org.hamcrest.Matchers.containsString;

class SeaTunnelRestClientUploadTest {

    @Test
    void encodesJobNamesExactlyOnceAcrossSubmitMethods() {
        RestTemplate restTemplate = new RestTemplate();
        MockRestServiceServer server = MockRestServiceServer.createServer(restTemplate);
        SeaTunnelClientResolver resolver = mock(SeaTunnelClientResolver.class);
        when(resolver.resolveBaseApiUrl(7L)).thenReturn("http://engine.test");
        SeaTunnelRestClient client = new SeaTunnelRestClient(restTemplate, resolver);
        String name = "云边 #79 & +";
        String encoded = "%E4%BA%91%E8%BE%B9%20%2379%20%26%20%2B";
        for (String path : new String[]{"/submit-job?format=hocon&", "/submit-job?format=json&", "/submit-job/upload?"}) {
            server.expect(requestTo("http://engine.test" + path + "jobId=601&jobName=" + encoded))
                    .andExpect(method(HttpMethod.POST)).andRespond(withSuccess("{\"jobId\":\"601\"}", MediaType.APPLICATION_JSON));
        }
        client.submitJobText(7L, "env {}", "hocon", "601", name, null);
        client.submitJobJson(7L, Map.of(), "601", name, null);
        client.submitJobUpload(7L, new byte[0], "job.conf", "601", name, null);
        server.verify();
    }

    @Test
    void uploadsCompleteUtf8ConfigWith450TablesAndEngineThreeSavepointId() {
        RestTemplate restTemplate = new RestTemplate();
        MockRestServiceServer server = MockRestServiceServer.createServer(restTemplate);
        SeaTunnelClientResolver resolver = mock(SeaTunnelClientResolver.class);
        when(resolver.resolveBaseApiUrl(7L)).thenReturn("http://engine.test");
        when(resolver.resolveAuth(anyLong())).thenReturn(null);
        SeaTunnelRestClient client = new SeaTunnelRestClient(restTemplate, resolver);

        StringBuilder config = new StringBuilder("source {\n  table_path = [\n");
        for (int i = 1; i <= 450; i++) {
            config.append("    \"业务库.订单表_").append(i).append("\",\n");
        }
        config.append("  ]\n}\n");
        server.expect(requestTo("http://engine.test/submit-job/upload?jobId=601"
                        + "&isStartWithSavePoint=true&restoreMode=SAVEPOINT&restoreSourceJobId=601"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(content().contentTypeCompatibleWith(MediaType.MULTIPART_FORM_DATA))
                .andExpect(content().string(containsString(config.toString())))
                .andRespond(withSuccess("{\"jobId\":\"601\"}", MediaType.APPLICATION_JSON));

        Map<?, ?> response = client.submitJobUpload(
                7L,
                config.toString().getBytes(StandardCharsets.UTF_8),
                "streaming-job-601.conf",
                "601",
                null,
                true,
                "601");

        assertEquals("601", response.get("jobId"));
        server.verify();
    }
}
