package org.apache.seatunnel.web.api.governance;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.seatunnel.web.dao.entity.ProtocolEntity;
import org.apache.seatunnel.web.dao.entity.ProtocolVersionEntity;
import org.apache.seatunnel.web.dao.repository.ProtocolVersionDao;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolVersionUpsertDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolVersionVerifyDTO;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ProtocolVersionServiceTest {

    @Test
    void storesDerivedSchemaAndChecksNewSamplesAgainstIt() {
        var protocol = new ProtocolEntity();
        protocol.setDefaultVersion("v1.0");
        var protocols = mock(ProtocolService.class);
        when(protocols.find(5L, true)).thenReturn(protocol);
        var dao = mock(ProtocolVersionDao.class);
        var stored = new ProtocolVersionEntity[1];
        when(dao.insert(any(ProtocolVersionEntity.class))).thenAnswer(call -> {
            stored[0] = call.getArgument(0);
            stored[0].setId(12L);
            return 1;
        });
        when(dao.selectList(any())).thenAnswer(call -> List.of(stored[0]));
        var service = new ProtocolVersionService(protocols, dao,
                new ProtocolSampleParser(new ObjectMapper()), mock(JdbcTemplate.class));
        var created = service.create(5L,
                new ProtocolVersionUpsertDTO("v2.0", "STRICT", null, "{\"org_id\":\"U-02\"}", null), 1);
        assertEquals("org_id", created.fields().getFirst().fieldName());
        assertEquals("STRING", created.fields().getFirst().dataType());
        assertNull(created.fields().getFirst().sampleValue());
        assertTrue(service.verify(5L, new ProtocolVersionVerifyDTO("v2.0", "{\"org_id\":\"U-03\"}")).compatible());
        var mismatch = service.verify(5L, new ProtocolVersionVerifyDTO("v2.0", "{\"unit_code\":\"U-01\"}"));
        assertFalse(mismatch.compatible());
        assertTrue(mismatch.errors().contains("缺少字段：org_id"));
    }
}
