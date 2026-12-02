package org.apache.seatunnel.web.api.governance;

import org.apache.seatunnel.web.spi.bean.dto.governance.SecurityKeyTestDTO;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class GmCryptoServiceTest {

    private final GmCryptoService crypto = new GmCryptoService();

    @Test
    void performsRealSelfChecksAndPublishedSm3Vector() {
        assertEquals("READY", crypto.selfCheck());
        var digest = crypto.test("SM3", null, null, null, request("DIGEST", "abc"));
        assertEquals("66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0", digest.output());
        assertTrue(digest.passed());
    }

    @Test
    void roundTripsAllDeclaredBlockModesAndRejectsWrongSignature() {
        for (String mode : List.of("GCM", "CBC", "ECB", "CTR")) {
            var key = crypto.material("SM4", "AUTO_GENERATE", null, null);
            var encrypted = crypto.test("SM4", mode, key.secret(), null, request("ENCRYPT", "sample"));
            assertNotEquals("sample", encrypted.output());
            var decrypt = request("DECRYPT", encrypted.output());
            decrypt.setIv(encrypted.iv());
            assertEquals("sample", crypto.test("SM4", mode, key.secret(), null, decrypt).output());
        }
        var pair = crypto.material("SM2", "AUTO_GENERATE", null, null);
        var signed = crypto.test("SM2", null, pair.secret(), pair.publicKey(), request("SIGN", "record-v1"));
        var valid = request("VERIFY", "record-v1");
        valid.setSignature(signed.output());
        assertTrue(crypto.test("SM2", null, null, pair.publicKey(), valid).passed());
        valid.setInput("record-v2");
        assertFalse(crypto.test("SM2", null, null, pair.publicKey(), valid).passed());
    }

    private static SecurityKeyTestDTO request(String operation, String input) {
        var request = new SecurityKeyTestDTO();
        request.setOperation(operation);
        request.setInput(input);
        return request;
    }
}
