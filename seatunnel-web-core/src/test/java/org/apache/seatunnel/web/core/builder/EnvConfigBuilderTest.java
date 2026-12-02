package org.apache.seatunnel.web.core.builder;

import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.common.utils.JSONUtils;
import org.apache.seatunnel.web.core.builder.env.StreamingEnvConfigExtender;
import org.apache.seatunnel.web.spi.bean.dto.config.BatchJobEnvConfig;
import org.apache.seatunnel.web.spi.bean.dto.config.JobEnvConfig;
import org.apache.seatunnel.web.spi.bean.dto.config.StreamingJobEnvConfig;
import org.junit.jupiter.api.Test;

import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class EnvConfigBuilderTest {

    @Test
    void shouldRenderReadLimitIntoEnvHocon() {
        EnvConfigBuilder builder = new EnvConfigBuilder(Collections.emptyList());
        BatchJobEnvConfig env = new BatchJobEnvConfig();
        env.setJobMode(JobMode.BATCH);
        env.setParallelism(2);
        env.setReadLimitBytesPerSecond(1048576L);
        env.setReadLimitRowsPerSecond(1000L);
        env.setPriority("MEDIUM");

        String hocon = builder.build(env);

        assertTrue(
                hocon.contains("read_limit"),
                "Expected read_limit section in env HOCON, got: " + hocon);
        assertTrue(
                hocon.contains("bytes_per_second"),
                "Expected bytes_per_second in env HOCON, got: " + hocon);
        assertTrue(hocon.contains("1048576"), "Expected 1048576 in env HOCON");
        assertTrue(
                hocon.contains("rows_per_second"),
                "Expected rows_per_second in env HOCON, got: " + hocon);
        assertTrue(hocon.contains("1000"), "Expected 1000 in env HOCON");
        assertFalse(
                hocon.contains("priority"),
                "priority must NOT be rendered into engine env HOCON, got: " + hocon);
    }

    @Test
    void shouldOmitReadLimitWhenNull() {
        EnvConfigBuilder builder = new EnvConfigBuilder(Collections.emptyList());
        BatchJobEnvConfig env = new BatchJobEnvConfig();
        env.setJobMode(JobMode.BATCH);
        env.setParallelism(1);

        String hocon = builder.build(env);
        assertFalse(
                hocon.contains("read_limit"),
                "Expected no read_limit key when fields are null, got: " + hocon);
    }

    @Test
    void shouldStoreBatchGovernanceFieldsInJsonWithoutChangingEngineHocon() {
        BatchJobEnvConfig env = new BatchJobEnvConfig();
        env.setJobMode(JobMode.BATCH);
        env.setParallelism(2);
        assertGovernanceFieldsAreWebOnly(env);
    }

    @Test
    void shouldStoreStreamingGovernanceFieldsInJsonWithoutChangingEngineHocon() {
        StreamingJobEnvConfig env = new StreamingJobEnvConfig();
        env.setJobMode(JobMode.STREAMING);
        env.setCheckpointInterval(45000);
        assertGovernanceFieldsAreWebOnly(env);
    }

    private void assertGovernanceFieldsAreWebOnly(JobEnvConfig env) {
        EnvConfigBuilder builder = new EnvConfigBuilder(List.of(new StreamingEnvConfigExtender()));
        String baseline = builder.build(env);

        env.setProtocolRuleId(1L);
        env.setProtocolRuleName("设备读数入库");
        env.setProtocolVersion("v1.0");
        env.setProtocolRuleApplied(true);
        env.setEncryptionKeyId(2L);
        env.setEncryptionKeyName("测试密钥");
        env.setEncryptionKeyVersion(2);
        env.setEncryptionAlgorithm("SM4");
        env.setEncryptionScope("BOTH");
        env.setEncryptedFields(List.of("unit_code", "report_time"));
        env.setClientAuthId(3L);
        env.setClientAuthName("测试采集端");

        JobEnvConfig reloaded = JSONUtils.parseObject(JSONUtils.toJsonString(env), env.getClass());
        assertEquals(env, reloaded, "All Web-only fields must survive a job env JSON round trip");
        assertEquals(baseline, builder.build(reloaded), "Web-only fields must not change engine HOCON");
    }
}
