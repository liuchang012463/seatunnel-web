package org.apache.seatunnel.web.api.governance;

import org.apache.seatunnel.web.dao.entity.*;
import org.junit.jupiter.api.Test;
import org.yaml.snakeyaml.Yaml;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class EdgeAgentConfigServiceTest {
    @Test void followsTaskActualKeyRatherThanCredentialsDefaultAndRendersEscapedYaml() {
        var tasks=mock(CloudEdgeTaskService.class); var task=new CloudEdgeTaskEntity();
        task.setEndpoint("worker:10000"); task.setClientAuthId(7L); task.setEncryptionKeyId(99L); task.setPacketMode("PACKET");
        when(tasks.get(1L)).thenReturn(task);
        var service=new EdgeAgentConfigService(null,null,tasks,null,null,null,null);
        var config=new EdgeAgentConfigEntity(); config.setCloudEdgeTaskId(1L); config.setEncryptionKeyId(4L); config.setManualConnection(false);
        service.inherit(config); assertEquals(99L,config.getEncryptionKeyId()); assertEquals("worker:10000",config.getEndpoint());
        config.setAgentId("test"); config.setInputId("input"); config.setDeliveryGuarantee("BEST_EFFORT"); config.setWalSqlitePath("data/wal.db");
        String token="token: #quoted\nnext";
        String text=new EdgeAgentYamlRenderer().render(config,token,"aes-key",List.of("/data/a: #*.log"));
        Map<String,Object> yaml=new Yaml().load(text);
        assertEquals(token,((Map<?,?>)yaml.get("output")).get("token"));
        assertEquals("aes_gcm",((Map<?,?>)yaml.get("output")).get("encryption"));
        config.setDeliveryGuarantee("NON");
        assertFalse(new EdgeAgentYamlRenderer().render(config,"******",null,List.of("/a")).contains("sqlite-path"));
    }
}
