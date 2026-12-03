package org.apache.seatunnel.web.api.governance;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.seatunnel.web.common.enums.*;
import org.apache.seatunnel.web.dao.repository.*;
import org.apache.seatunnel.web.dao.entity.*;
import org.apache.seatunnel.web.spi.bean.dto.config.JobEnvConfig;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.any;
import java.util.List;
class JobGovernanceServiceTest {
    @Test void ordinaryJobsClearHistoricalProtocolAndClientReferencesAndRetainKey() {
        var refs=mock(JobGovernanceRefDao.class); var keys=mock(SecurityKeyDao.class);
        when(refs.selectList(any())).thenReturn(List.of());
        var key=new SecurityKeyEntity(); key.setId(3L); key.setName("测试密钥"); key.setAlgorithm("SM3"); key.setVersion(1); key.setStatus("ENABLED");
        when(keys.selectList(any())).thenReturn(List.of(key));
        var service=new JobGovernanceService(refs,keys,new ObjectMapper());
        var env=new JobEnvConfig(); env.setProtocolRuleId(9L); env.setClientAuthId(7L); env.setEncryptionKeyId(3L); env.setEncryptionScope("TRANSPORT");
        service.save(JobMode.BATCH,TaskType.BATCH,1L,"SCRIPT","{}","MYSQL","JDBC",env);
        assertNull(env.getProtocolRuleId()); assertNull(env.getClientAuthId()); assertEquals("SM3",env.getEncryptionAlgorithm());
        var captor=org.mockito.ArgumentCaptor.forClass(JobGovernanceRefEntity.class); verify(refs).upsertRef(captor.capture());
        assertEquals("BATCH",captor.getValue().getJobType()); assertEquals(3L,captor.getValue().getSecurityKeyId());
        assertNull(captor.getValue().getClientAuthId()); assertNull(captor.getValue().getProtocolRuleId());
    }
}
