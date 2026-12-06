package org.apache.seatunnel.web.dao.mapper;

import com.baomidou.mybatisplus.annotation.DbType;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import com.baomidou.mybatisplus.extension.plugins.MybatisPlusInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.PaginationInnerInterceptor;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import org.apache.ibatis.datasource.unpooled.UnpooledDataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.apache.seatunnel.web.dao.entity.FileUploadRecord;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;

class FileUploadRecordSystemPathH2Test {
    @Test
    void hidesOnlyReservedRootSegmentsBeforeCountingAndPaging() throws Exception {
        var dataSource = new UnpooledDataSource("org.h2.Driver",
                "jdbc:h2:mem:history_" + UUID.randomUUID() + ";MODE=MySQL;DATABASE_TO_UPPER=false;DB_CLOSE_DELAY=-1",
                "sa", "");
        Flyway.configure().dataSource(dataSource).locations("classpath:db/migration/h2").load().migrate();
        try (var connection = dataSource.getConnection(); var statement = connection.createStatement()) {
            statement.executeUpdate("""
                    INSERT INTO t_seatunnel_web_file_upload_record
                         (id, owner_id, provider_type, bucket, target_path, status, create_time)
                    VALUES (9, 7, 'S3_COMPATIBLE', 'test', '/_SYSTEM', 'SUCCESS', '2026-12-06 12:00:00'),
                           (8, 7, 'S3_COMPATIBLE', 'test', '/_system/datapack', 'SUCCESS', '2026-12-06 12:00:00'),
                           (7, 7, 'S3_COMPATIBLE', 'test', '/offline-datapack-1840f7df-f2a7-44c0-a365-1865aae240b5', 'SUCCESS', '2026-12-06 12:00:00'),
                           (6, 7, 'S3_COMPATIBLE', 'test', '/_system ', 'SUCCESS', '2026-12-06 12:00:00'),
                           (5, 7, 'S3_COMPATIBLE', 'test', '/Xsystem/reports', 'SUCCESS', '2026-12-06 12:00:00'),
                           (4, 7, 'S3_COMPATIBLE', 'test', '/offline-datapack-archive', 'SUCCESS', '2026-12-06 12:00:00'),
                           (3, 7, 'S3_COMPATIBLE', 'test', '/team/_system', 'SUCCESS', '2026-12-06 12:00:00'),
                           (2, 8, 'S3_COMPATIBLE', 'test', '/another-user', 'SUCCESS', '2026-12-06 12:00:00')
                    """);
        }
        var configuration = new MybatisConfiguration();
        configuration.setEnvironment(new Environment("test", new JdbcTransactionFactory(), dataSource));
        configuration.setMapUnderscoreToCamelCase(true);
        configuration.addMapper(FileUploadRecordMapper.class);
        var paging = new MybatisPlusInterceptor();
        paging.addInnerInterceptor(new PaginationInnerInterceptor(DbType.H2));
        configuration.addInterceptor(paging);
        var factory = new MybatisSqlSessionFactoryBuilder().build(configuration);
        try (var session = factory.openSession()) {
            var mapper = session.getMapper(FileUploadRecordMapper.class);
            var first = mapper.selectPageByOwnerId(new Page<>(1, 2), 7, "SUCCESS", "/");
            var second = mapper.selectPageByOwnerId(new Page<>(2, 2), 7, "SUCCESS", "/");
            assertEquals(4, first.getTotal());
            assertEquals(4, second.getTotal());
            assertEquals(List.of(6L, 5L), first.getRecords().stream().map(FileUploadRecord::getId).toList());
            assertEquals(List.of(4L, 3L), second.getRecords().stream().map(FileUploadRecord::getId).toList());
        }
    }
}
