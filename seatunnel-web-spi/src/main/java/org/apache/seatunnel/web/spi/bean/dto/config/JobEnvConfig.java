package org.apache.seatunnel.web.spi.bean.dto.config;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.apache.seatunnel.web.common.enums.JobMode;

import java.util.List;

@Data
@AllArgsConstructor
@NoArgsConstructor
public class JobEnvConfig {

    /**
     * SeaTunnel env.job.mode
     * BATCH / STREAMING
     */
    private JobMode jobMode;

    private Integer parallelism;

    /** SeaTunnel env: read_limit.bytes_per_second */
    private Long readLimitBytesPerSecond;

    /** SeaTunnel env: read_limit.rows_per_second */
    private Long readLimitRowsPerSecond;

    /**
     * HIGH / MEDIUM / LOW — stored on job env JSON only; not applied by engine.
     */
    private String priority;

    /** 协议规则和安全配置仅持久化到任务 env JSON，不直接下发引擎。 */
    private Long protocolRuleId;
    private String protocolRuleName;
    private String protocolVersion;
    private Boolean protocolRuleApplied;

    private Long encryptionKeyId;
    private String encryptionKeyName;
    private Integer encryptionKeyVersion;
    private String encryptionAlgorithm;

    /** TRANSPORT / FIELD / BOTH，仅表示任务登记的加密范围。 */
    private String encryptionScope;
    private List<String> encryptedFields;

    private Long clientAuthId;
    private String clientAuthName;
}
