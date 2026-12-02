package org.apache.seatunnel.web.api.governance;

import org.apache.seatunnel.web.dao.entity.ClientAuthEntity;
import org.apache.seatunnel.web.dao.repository.ClientAuthDao;
import org.apache.seatunnel.web.spi.bean.dto.governance.ClientAuthVerifyDTO;
import org.junit.jupiter.api.Test;

import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ClientAuthServiceTest {

    @Test
    void checksStatusExpiryIpAndSignatureInOrder() {
        String property = "seatunnel.web.datasource.master-key";
        String prior = System.getProperty(property);
        System.setProperty(property, "governance-unit-test-only");
        try {
            var row = new ClientAuthEntity();
            row.setId(1L);
            row.setAppId("fixture-device");
            row.setStatus("AUTHORIZED");
            row.setIpWhitelist("192.0.2.0/24");
            row.setEncryptedSecret(GovernanceSecrets.protect("00112233445566778899aabbccddeeff"));
            var clients = mock(ClientAuthDao.class);
            when(clients.selectList(any())).thenReturn(List.of(row));
            var service = new ClientAuthService(clients, mock(GovernanceReferences.class), new GmCryptoService());
            var request = new ClientAuthVerifyDTO();
            request.setSourceIp("192.0.2.10");
            request.setPayload("{\"measurement\":2}");
            var signed = service.signTest(1L, request);
            request.setTimestamp(signed.timestamp());
            request.setSignature(signed.signature());
            assertTrue(service.verifyTest(1L, request, 1).passed());

            request.setSourceIp("198.51.100.1");
            assertEquals("IP 不在白名单内", service.verifyTest(1L, request, 1).checks().get(2).message());
            request.setSourceIp("192.0.2.10");
            request.setPayload("{\"measurement\":3}");
            assertEquals("HMAC-SM3 签名不一致", service.verifyTest(1L, request, 1).checks().get(3).message());
            row.setExpireTime(new Date(0));
            assertEquals("凭证已过期", service.verifyTest(1L, request, 1).checks().get(1).message());
            row.setStatus("REVOKED");
            assertEquals("凭证已吊销", service.verifyTest(1L, request, 1).checks().getFirst().message());
        } finally {
            if (prior == null) {
                System.clearProperty(property);
            } else {
                System.setProperty(property, prior);
            }
        }
    }
}
