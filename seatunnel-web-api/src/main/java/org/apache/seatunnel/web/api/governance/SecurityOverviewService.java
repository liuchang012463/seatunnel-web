package org.apache.seatunnel.web.api.governance;

import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao;
import org.apache.seatunnel.web.spi.bean.vo.governance.SecurityOverviewVO;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;

@Service
@RequiredArgsConstructor
class SecurityOverviewService {

    private final JdbcTemplate jdbc;
    private final GovernanceInventory inventory;
    private final JobGovernanceRefDao references;
    private final GmCryptoService crypto;

    SecurityOverviewVO overview() {
        long activeKeys = count("""
                SELECT COUNT(*) FROM t_seatunnel_web_security_key
                WHERE deleted = 0 AND status = 'ENABLED' AND algorithm IN ('SM2','SM3','SM4','HMAC-SM3','AES-256-GCM')
                  AND (expire_time IS NULL OR expire_time > CURRENT_TIMESTAMP)
                """);
        long expiring = count("""
                SELECT COUNT(*) FROM t_seatunnel_web_security_key
                WHERE deleted = 0 AND status = 'ENABLED' AND algorithm IN ('SM2','SM3','SM4','HMAC-SM3','AES-256-GCM')
                  AND expire_time > CURRENT_TIMESTAMP AND expire_time <= DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 30 DAY)
                """);
        long authorized = count("""
                SELECT COUNT(*) FROM t_seatunnel_web_client_auth WHERE deleted = 0 AND status = 'AUTHORIZED'
                  AND (expire_time IS NULL OR expire_time > CURRENT_TIMESTAMP)
                """);
        long revoked = count("SELECT COUNT(*) FROM t_seatunnel_web_client_auth WHERE deleted = 0 AND status = 'REVOKED'");
        long configured = references.countDistinctEncryptedJobs();
        long total = inventory.taskTotal();
        BigDecimal percentage = total == 0 ? BigDecimal.ZERO : BigDecimal.valueOf(configured)
                .multiply(BigDecimal.valueOf(100)).divide(BigDecimal.valueOf(total), 2, RoundingMode.HALF_UP);
        return new SecurityOverviewVO(crypto.selfCheck(), GovernanceSecrets.ready(), activeKeys, expiring,
                authorized, revoked, configured, total, percentage);
    }

    private long count(String sql) {
        Long count = jdbc.queryForObject(sql, Long.class);
        return count == null ? 0 : count;
    }
}
