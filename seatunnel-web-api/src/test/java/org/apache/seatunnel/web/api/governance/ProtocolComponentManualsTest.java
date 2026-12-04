package org.apache.seatunnel.web.api.governance;

import com.typesafe.config.ConfigFactory;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.spi.bean.vo.ConnectorParamMetaVO;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ProtocolComponentManualsTest {
    @Test
    void documentsOnlySupportedComponentsWithValidHocon() {
        assertEquals(List.of("FIELDMAPPER", "SQL", "ENV"), ProtocolComponentManuals.components().stream()
                .map(ProtocolComponentManuals.Component::code).toList());
        var env = ProtocolComponentManuals.params("env");
        assertEquals("ENV", env.direction());
        assertTrue(env.parameters().stream().map(ConnectorParamMetaVO::getParamName).toList()
                .containsAll(List.of("job.mode", "job.name", "parallelism", "checkpoint.interval")));
        assertEquals(30000, ConfigFactory.parseString(env.hoconExample()).getLong("env.checkpoint.interval"));
        var mapper = ProtocolComponentManuals.params("FieldMapper");
        assertEquals("TRANSFORM", mapper.direction());
        assertEquals("new_name", ConfigFactory.parseString(mapper.hoconExample())
                .getString("transform.FieldMapper.field_mapper.old_name"));
        var sql = ProtocolComponentManuals.params("Sql");
        assertTrue(ConfigFactory.parseString(sql.hoconExample()).getString("transform.Sql.query").contains("FROM source_rows"));
        assertThrows(ServiceException.class, () -> ProtocolComponentManuals.params("unsupported"));
    }
}
