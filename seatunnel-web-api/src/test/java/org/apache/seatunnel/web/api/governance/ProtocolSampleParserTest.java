package org.apache.seatunnel.web.api.governance;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.spi.bean.dto.governance.SmartProtocolParseDTO;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ProtocolSampleParserTest {

    private final ProtocolSampleParser parser = new ProtocolSampleParser(new ObjectMapper());

    @Test
    void parsesSupportedSamplesLocallyAndOffersMatchedFields() {
        assertEquals("U-01", parser.parse("{\"unit_code\":\"U-01\"}", null).fields().get("unit_code"));
        assertEquals("U-01", parser.parse("<record><unit_code>U-01</unit_code></record>", null).fields().get("unit_code"));
        assertEquals("U,01", parser.parse("unit_code,state\n\"U,01\",ready", null).fields().get("unit_code"));
        assertEquals("U-01", parser.parse("unit_code=U-01;ready=true", null).fields().get("unit_code"));
        var result = parser.describe(new SmartProtocolParseDTO(null, "unit_code=U-01;ready=true", List.of("unit_code")));
        assertEquals("LOCAL_RULE", result.parseEngine());
        assertEquals("unit_code", result.suggestedMappings().getFirst().targetField());
        assertThrows(ServiceException.class, () -> parser.parse("<!DOCTYPE item><item>x</item>", null));
        assertThrows(ServiceException.class, () -> parser.parse("{\"unit_code\":1,\"unit_code\":2}", null));
    }
}
