package org.apache.seatunnel.web.api.governance;

import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.dao.entity.CloudEdgeTaskEntity;
import org.apache.seatunnel.web.dao.entity.EdgeAgentConfigEntity;
import org.apache.seatunnel.web.dao.repository.CloudEdgeTaskDao;
import org.apache.seatunnel.web.dao.repository.EdgeAgentConfigDao;
import org.apache.seatunnel.web.engine.client.rest.SeaTunnelRestClient;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

class CloudEdgeTaskServiceTest {
    @Test
    void offlinePreflightValidatesCredentialAndEngineWithoutSubmittingBusinessFrames() {
        var dao = mock(CloudEdgeTaskDao.class);
        var credentials = mock(ClientAuthService.class);
        var engine = mock(SeaTunnelRestClient.class);
        var service = new CloudEdgeTaskService(dao, mock(EdgeAgentConfigDao.class), null, null, null,
                credentials, mock(CurrentUserProvider.class), null, null, engine, null, null, null);
        var agent = new EdgeAgentConfigEntity();
        agent.setId(9L);
        agent.setClientId(4L);
        agent.setClientAuthId(12L);
        agent.setEncryptionKeyId(13L);
        agent.setEndpoint("worker:9999");
        var task = new CloudEdgeTaskEntity();
        task.setStatus("CREATED");
        when(dao.selectList(any())).thenReturn(List.of(task));
        when(engine.overview(4L, Map.of())).thenReturn(Map.of("alive", true));

        var result = service.observeConnection(agent);

        assertEquals("NO_RUNNING_TASK", result.state());
        assertEquals("worker:9999", result.endpoint());
        assertNull(result.receivedRows());
        verify(credentials).transportToken(12L);
        verify(credentials).requireTransportKey(13L);
        verify(engine).overview(4L, Map.of());
        verifyNoMoreInteractions(engine);
    }
}
