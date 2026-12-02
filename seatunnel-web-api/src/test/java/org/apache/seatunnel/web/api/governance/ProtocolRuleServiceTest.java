package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.ProtocolEntity;
import org.apache.seatunnel.web.dao.entity.ProtocolRuleEntity;
import org.apache.seatunnel.web.dao.entity.ProtocolVersionEntity;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao.ReferenceType;
import org.apache.seatunnel.web.dao.repository.ProtocolRuleDao;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolConvertPreviewDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolFieldMappingDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ProtocolRuleUpsertDTO;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ProtocolRuleServiceTest {

    @Test
    void versionOptionsScopeToSourceProtocolAndVersionAndIncludeMappedDrafts() {
        var mapping = new ProtocolFieldMappingDTO("org_id", "dept_code", "STRING", null, null, true);
        var draft = new ProtocolRuleEntity();
        draft.setId(7L);
        draft.setSourceProtocolId(5L);
        draft.setSourceVersion("v2.0");
        draft.setStatus("DRAFT");
        draft.setFieldMappingsJson(GovernanceJson.writeList(List.of(mapping)));
        var emptyDraft = new ProtocolRuleEntity();
        emptyDraft.setFieldMappingsJson("[]");

        var dao = mock(ProtocolRuleDao.class);
        when(dao.selectList(any())).thenAnswer(call -> {
            QueryWrapper<ProtocolRuleEntity> query = call.getArgument(0);
            assertTrue(query.getSqlSegment().contains("source_protocol_id ="));
            assertTrue(query.getSqlSegment().contains("source_version ="));
            assertEquals(Set.of(5L, "v2.0"), Set.copyOf(query.getParamNameValuePairs().values()));
            return List.of(draft, emptyDraft);
        });
        var service = new ProtocolRuleService(dao, mock(ProtocolService.class), mock(ProtocolVersionService.class),
                mock(GovernanceReferences.class), new ProtocolSampleParser(new ObjectMapper()));

        var options = service.versionOptions(5L, "v2.0");

        assertEquals(1, options.size());
        assertEquals(7L, options.getFirst().id());
        assertEquals("DRAFT", options.getFirst().status());
        assertEquals(List.of(mapping), options.getFirst().fieldMappings());
    }

    @Test
    void persistedRuleKeepsFieldNamesDefaultsAndExpressions() {
        var dao = mock(ProtocolRuleDao.class);
        var protocols = mock(ProtocolService.class);
        var versions = mock(ProtocolVersionService.class);
        var stored = new ProtocolRuleEntity[1];
        when(dao.insert(any(ProtocolRuleEntity.class))).thenAnswer(call -> {
            stored[0] = call.getArgument(0);
            stored[0].setId(7L);
            return 1;
        });
        when(dao.selectList(any())).thenAnswer(call -> List.of(stored[0]));
        var protocol = new ProtocolEntity();
        protocol.setId(5L);
        protocol.setEnabled(true);
        protocol.setSupportSource(true);
        protocol.setSupportSink(true);
        when(protocols.find(5L, false)).thenReturn(protocol);
        var version = new ProtocolVersionEntity();
        version.setStatus("CURRENT");
        when(versions.find(5L, "v1.0")).thenReturn(version);
        var service = new ProtocolRuleService(dao, protocols, versions,
                mock(GovernanceReferences.class), new ProtocolSampleParser(new ObjectMapper()));
        var mapping = new ProtocolFieldMappingDTO("unit_code", "dept_code", "STRING", "unknown",
                "UPPER(unit_code)", true);
        service.create(new ProtocolRuleUpsertDTO("RULE-V1", "单位转换", 5L, "v1.0", 5L, "v1.0",
                "JSON", "ROW", null, List.of(mapping), null), 1);
        service.publish(7L, 1);
        assertEquals(List.of(mapping), service.get(7L).fieldMappings());
        assertEquals("PUBLISHED", service.get(7L).status());
    }

    @Test
    void previewsCompatibleFieldNamesAndNeverDeletesReferencedRule() {
        var rule = new ProtocolRuleEntity();
        rule.setId(5L);
        var dao = mock(ProtocolRuleDao.class);
        when(dao.selectList(any())).thenReturn(List.of(rule));
        var refs = mock(GovernanceReferences.class);
        doThrow(new ServiceException("仍被任务引用")).when(refs).requireUnused(ReferenceType.PROTOCOL_RULE, 5L);
        var service = new ProtocolRuleService(
                dao, mock(ProtocolService.class), mock(ProtocolVersionService.class), refs,
                new ProtocolSampleParser(new ObjectMapper()));
        for (String field : List.of("unit_code", "org_id")) {
            var mapping = new ProtocolFieldMappingDTO(field, "dept_code", "STRING", "unknown",
                    "UPPER(" + field + ")", true);
            var request = new ProtocolConvertPreviewDTO("{\"" + field + "\":\"u-01\"}", "JSON", "ROW", null, List.of(mapping));
            assertEquals(Map.of("dept_code", "U-01"), service.preview(request).target());
            var compiled = ProtocolMappings.executable(ProtocolMappings.validate(List.of(mapping))).getFirst();
            assertTrue(compiled.expression().startsWith("COALESCE(CAST(UPPER("));
        }
        assertThrows(ServiceException.class, () -> service.delete(5L, 1));
        verify(dao, never()).deleteById(5L);
    }
}
