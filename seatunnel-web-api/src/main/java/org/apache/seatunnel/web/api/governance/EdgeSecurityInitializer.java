package org.apache.seatunnel.web.api.governance;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.jdbc.core.JdbcTemplate;
import org.apache.seatunnel.web.spi.bean.dto.governance.*;

@Component
@Profile("mysql")
@RequiredArgsConstructor
@Slf4j
public class EdgeSecurityInitializer implements ApplicationRunner {
    private final JdbcTemplate jdbc;
    private final SecurityKeyService keys;
    private final ClientAuthService clients;
    @Override public void run(ApplicationArguments args) {
        if (!GovernanceSecrets.ready()) { log.warn("默认安全凭据未初始化：请配置数据源主密钥"); return; }
        clients.upgradeLegacyTokens();
        String[][] defaults = {{"SM4","默认对称加密密钥（SM4）","KEY-DEFAULT-SM4"},
                {"SM2","默认签名密钥对（SM2）","KEY-DEFAULT-SM2"},
                {"SM3","默认完整性摘要（SM3）","KEY-DEFAULT-SM3"},
                {"AES-256-GCM","EdgeSocket 传输加密密钥（AES-256-GCM）","KEY-DEFAULT-AES-EDGE"}};
        for (var item : defaults) {
            if (jdbc.queryForObject("SELECT COUNT(*) FROM t_seatunnel_web_security_key WHERE key_code=?", Long.class, item[2]) == 0) {
                var dto = new SecurityKeyUpsertDTO(); dto.setAlgorithm(item[0]); dto.setName(item[1]); dto.setKeyCode(item[2]);
                keys.create(dto, 1);
            }
        }
        var ids = jdbc.queryForList("SELECT id FROM t_seatunnel_web_security_key WHERE key_code='KEY-DEFAULT-AES-EDGE' AND deleted=0 AND status='ENABLED'", Long.class);
        for (int i=1;i<=2;i++) {
            String code = "APP-DEFAULT-EDGE-0" + i;
            if (jdbc.queryForObject("SELECT COUNT(*) FROM t_seatunnel_web_client_auth WHERE app_id=?", Long.class, code) == 0) {
                var dto = new ClientAuthUpsertDTO(i==1 ? "边缘采集节点-01" : "备用边缘终端-02", "EDGE",
                        "192.168.100.0/24,127.0.0.1", null, null, i==1 && !ids.isEmpty() ? ids.getFirst() : null, 9999);
                var issued = clients.create(dto, 1);
                jdbc.update("UPDATE t_seatunnel_web_client_auth SET app_id=?, status=? WHERE id=?", code,
                        i==1 ? "AUTHORIZED" : "REVOKED", issued.id());
            }
        }
        log.info("EdgeSocket 默认安全配置初始化完成");
    }
}
