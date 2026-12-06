package org.apache.seatunnel.web.dao.repository.impl;

import com.baomidou.mybatisplus.annotation.DbType;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import com.baomidou.mybatisplus.extension.plugins.MybatisPlusInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.PaginationInnerInterceptor;
import org.apache.ibatis.datasource.unpooled.UnpooledDataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.apache.seatunnel.web.dao.entity.AlarmRecordEntity;
import org.apache.seatunnel.web.dao.mapper.AlarmRecordMapper;
import org.apache.seatunnel.web.spi.bean.dto.AlarmRecordFilter;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

class AlarmRecordSearchH2Test {
    private static org.apache.ibatis.session.SqlSessionFactory factory;

    @BeforeAll
    static void setup() throws Exception {
        var source = new UnpooledDataSource("org.h2.Driver",
                "jdbc:h2:mem:alarm_search_" + UUID.randomUUID() + ";MODE=MySQL;DATABASE_TO_UPPER=false;DB_CLOSE_DELAY=-1",
                "sa", "");
        Flyway.configure().dataSource(source).locations("classpath:db/migration/h2").load().migrate();
        try (var connection = source.getConnection(); var stmt = connection.createStatement()) {
            stmt.executeUpdate("""
                INSERT INTO t_seatunnel_web_alarm_record(id, rule_id, channel_type, job_instance_id, job_name,
                    new_status, severity, success, content, error_message, sent_time, create_time)
                VALUES
                 (1, 34, 'email', 9007199254740993, 'Orders_2026', 'FAILED', 'WARN', 0, 'network timeout', 'Destination unreachable',
                    '2026-12-06 02:00:00', '2026-12-06 02:01:00'),
                 (2, 34, 'email', 8312, 'Nightly', 'FAILED', 'WARN', 0, 'replayed OrdersX2026', 'Disk space 95%',
                    '2026-12-06 02:30:00', '2026-12-06 02:31:00'),
                 (3, 35, 'webhook', 8313, 'Timeout report', 'RUNNING', 'INFO', 1, 'heartbeat healthy', null,
                    '2026-12-06 02:30:00', '2026-12-06 02:31:00'),
                 (4, 34, 'email', 8314, 'Late report', 'FAILED', 'WARN', 0, 'network timeout 95X', null,
                    '2026-12-06 01:00:00', '2026-12-06 03:00:00')
                """);
        }
        var configuration = new MybatisConfiguration();
        configuration.setEnvironment(new Environment("test", new JdbcTransactionFactory(), source));
        configuration.setMapUnderscoreToCamelCase(true);
        configuration.addMapper(AlarmRecordMapper.class);
        var paging = new MybatisPlusInterceptor();
        paging.addInnerInterceptor(new PaginationInnerInterceptor(DbType.H2));
        configuration.addInterceptor(paging);
        factory = new MybatisSqlSessionFactoryBuilder().build(configuration);
    }

    @Test
    void matchesAllKeywordFieldsAndExact64BitIdWithoutTreatingWildcardsAsPatterns() {
        assertEquals(List.of(1L), search("orders_2026"));
        assertEquals(List.of(2L), search("95%"));
        assertEquals(List.of(1L), search("destination unreachable"));
        assertEquals(List.of(4L, 3L, 1L), search("TIMEOUT"));
        assertEquals(List.of(1L), search("9007199254740993"));
        assertTrue(search("9999999999999999999999999999").isEmpty());
        assertTrue(search("x' OR '1'='1").isEmpty());
    }

    @Test
    void combinesRuleStateChannelSeverityDeliveryAndSentTimeBeforePaging() {
        try (var session = factory.openSession()) {
            var dao = new AlarmRecordDaoImpl(session.getMapper(AlarmRecordMapper.class));
            var filter = new AlarmRecordFilter(null, "email", "WARN", 0, null, 34L, "FAILED",
                    // Interpret the stored fixture times as JVM-local JDBC Date values, just as the driver does.
                    java.sql.Timestamp.valueOf("2026-12-06 02:00:00").toInstant(),
                    java.sql.Timestamp.valueOf("2026-12-06 02:30:00").toInstant());
            var first = dao.page(1, 1, filter);
            var second = dao.page(2, 1, filter);
            assertEquals(2, first.getTotal());
            assertEquals(2L, first.getRecords().getFirst().getId());
            assertEquals(1L, second.getRecords().getFirst().getId());

            var numeric = new AlarmRecordFilter(8312L, "email", "WARN", 0,
                    "9007199254740993", 34L, "FAILED", null, null);
            assertTrue(dao.page(1, 20, numeric).getRecords().isEmpty());
        }
    }

    private List<Long> search(String keyword) {
        try (var session = factory.openSession()) {
            var dao = new AlarmRecordDaoImpl(session.getMapper(AlarmRecordMapper.class));
            return dao.page(1, 20, new AlarmRecordFilter(null, null, null, null, keyword, null, null,
                    null, null)).getRecords().stream().map(AlarmRecordEntity::getId).toList();
        }
    }
}
