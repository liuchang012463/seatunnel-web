package org.apache.seatunnel.web.api.governance;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.common.enums.TaskType;
import org.apache.seatunnel.web.core.job.handler.script.ScriptJobDefinitionParser;
import org.apache.seatunnel.web.dao.entity.ProtocolEntity;
import org.apache.seatunnel.web.dao.entity.ProtocolRuleEntity;
import org.apache.seatunnel.web.dao.repository.ClientAuthDao;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao;
import org.apache.seatunnel.web.dao.repository.SecurityKeyDao;
import org.apache.seatunnel.web.spi.bean.dto.config.StreamingJobEnvConfig;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class JobGovernanceServiceTest {

    @Test
    void savesRuleSnapshotAndKeepsAppliedStatusAndReferencesConsistent() throws Exception {
        var references = mock(JobGovernanceRefDao.class);
        var rules = mock(ProtocolRuleService.class);
        var protocols = mock(ProtocolService.class);
        var mapper = new ObjectMapper();
        var service = new JobGovernanceService(references, rules, protocols, mock(SecurityKeyDao.class),
                mock(ClientAuthDao.class), new TaskProtocols(mapper, new ScriptJobDefinitionParser()),
                new GmCryptoService(), mapper);
        var rule = new ProtocolRuleEntity();
        rule.setId(9L);
        rule.setName("下属单位映射");
        rule.setSourceVersion("v1.0");
        rule.setSourceProtocolId(1L);
        rule.setTargetProtocolId(2L);
        rule.setStatus("PUBLISHED");
        rule.setFieldMappingsJson("[{\"sourceField\":\"unit_code\",\"targetField\":\"dept_code\",\"enabled\":true}]");
        when(rules.find(9L, true)).thenReturn(rule);
        when(rules.activeVersions(rule)).thenReturn(true);
        when(protocols.find(1L, false)).thenReturn(protocol("KAFKA"));
        when(protocols.find(2L, false)).thenReturn(protocol("ZEONEDB"));
        var env = new StreamingJobEnvConfig();
        env.setCheckpointInterval(30000);
        env.setProtocolRuleId(9L);
        String graph = """
                {"nodes":[
                  {"id":"source","data":{"nodeType":"source","dbType":"KAFKA"}},
                  {"id":"mapping","data":{"nodeType":"transform","componentType":"FIELDMAPPER",
                    "config":{"mappings":[{"sourceField":"unit_code","targetField":"dept_code","targetType":null,
                      "expression":null,"enabled":true}]}}},
                  {"id":"sink","data":{"nodeType":"sink","dbType":"ZEONEDB"}}
                ],"edges":[{"source":"source","target":"mapping"},{"source":"mapping","target":"sink"}]}
                """;
        service.save(JobMode.STREAMING, TaskType.STREAM, 42L, "GUIDE_SINGLE", graph, null, null, env);
        var reference = ArgumentCaptor.forClass(org.apache.seatunnel.web.dao.entity.JobGovernanceRefEntity.class);
        verify(references).upsertRef(reference.capture());
        assertEquals(42L, reference.getValue().getJobId());
        assertEquals("v1.0", reference.getValue().getProtocolVersion());
        assertTrue(service.summary(mapper.writeValueAsString(env)).protocolRuleApplied());
        env.setProtocolRuleId(null);
        service.save(JobMode.STREAMING, TaskType.STREAM, 42L, "GUIDE_SINGLE", graph, null, null, env);
        verify(references).deleteByJob(JobMode.STREAMING, 42L);
        assertNull(service.summary(mapper.writeValueAsString(env)));
    }

    private static ProtocolEntity protocol(String code) {
        var protocol = new ProtocolEntity();
        protocol.setCode(code);
        protocol.setEnabled(true);
        return protocol;
    }
}
