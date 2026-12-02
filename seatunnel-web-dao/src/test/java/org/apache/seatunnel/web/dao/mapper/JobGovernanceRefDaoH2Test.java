package org.apache.seatunnel.web.dao.mapper;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import org.apache.ibatis.datasource.unpooled.UnpooledDataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.apache.seatunnel.web.common.enums.JobMode;
import org.apache.seatunnel.web.dao.entity.JobGovernanceRefEntity;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao.ReferenceType;
import org.apache.seatunnel.web.dao.repository.impl.JobGovernanceRefDaoImpl;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JobGovernanceRefDaoH2Test {

    @Test
    void upsertAndUnbindKeepCurrentReferencesAndCountsConsistent() throws Exception {
        var dataSource = new UnpooledDataSource(
                "org.h2.Driver",
                "jdbc:h2:mem:job_governance_ref;MODE=MySQL;DATABASE_TO_UPPER=false",
                "sa",
                "");
        try (var connection = dataSource.getConnection(); var statement = connection.createStatement()) {
            statement.execute("""
                    CREATE TABLE t_seatunnel_web_job_governance_ref (
                        id BIGINT AUTO_INCREMENT PRIMARY KEY,
                        job_type VARCHAR(16) NOT NULL,
                        job_id BIGINT NOT NULL,
                        protocol_rule_id BIGINT,
                        protocol_version VARCHAR(32),
                        security_key_id BIGINT,
                        client_auth_id BIGINT,
                        update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        UNIQUE (job_type, job_id)
                    )
                    """);

            var configuration = new MybatisConfiguration();
            configuration.setEnvironment(new Environment("test", new JdbcTransactionFactory(), dataSource));
            configuration.setMapUnderscoreToCamelCase(true);
            configuration.addMapper(JobGovernanceRefMapper.class);
            var factory = new MybatisSqlSessionFactoryBuilder().build(configuration);

            try (var session = factory.openSession(true)) {
                var dao = new JobGovernanceRefDaoImpl(session.getMapper(JobGovernanceRefMapper.class));
                var batch = reference(JobMode.BATCH);
                dao.upsertRef(batch);
                dao.upsertRef(batch);
                dao.upsertRef(reference(JobMode.STREAMING));

                assertEquals(2, dao.countByProtocolRuleId(11L));
                assertEquals(2, dao.countBySecurityKeyId(22L));
                assertEquals(2, dao.countByClientAuthId(33L));
                assertEquals(2, dao.countDistinctEncryptedJobs());
                var keyReferences = dao.listByRef(ReferenceType.SECURITY_KEY, 22L);
                assertEquals(List.of(JobMode.BATCH, JobMode.STREAMING),
                        keyReferences.stream().map(JobGovernanceRefEntity::getJobType).toList());

                batch.setProtocolRuleId(null);
                batch.setProtocolVersion(null);
                batch.setSecurityKeyId(null);
                dao.upsertRef(batch);

                assertEquals(1, dao.countByProtocolRuleId(11L));
                assertEquals(1, dao.countBySecurityKeyId(22L));
                assertEquals(1, dao.countDistinctEncryptedJobs());
                var authReferences = dao.listByRef(ReferenceType.CLIENT_AUTH, 33L);
                assertEquals(2, authReferences.size());
                assertNull(authReferences.getFirst().getProtocolVersion());

                batch.setClientAuthId(null);
                dao.upsertRef(batch);
                assertEquals(1, dao.countByClientAuthId(33L));
                assertEquals(JobMode.STREAMING, dao.queryAll().getFirst().getJobType());

                dao.deleteByJob(JobMode.STREAMING, 52L);
                assertTrue(dao.queryAll().isEmpty());
                assertEquals(0, dao.countDistinctEncryptedJobs());
            }
        }
    }

    private JobGovernanceRefEntity reference(JobMode jobType) {
        var reference = new JobGovernanceRefEntity();
        reference.setJobType(jobType);
        reference.setJobId(52L);
        reference.setProtocolRuleId(11L);
        reference.setProtocolVersion("v1.0");
        reference.setSecurityKeyId(22L);
        reference.setClientAuthId(33L);
        return reference;
    }
}
