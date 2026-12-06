package org.apache.seatunnel.web.dao.repository.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import lombok.NonNull;
import org.apache.seatunnel.web.dao.entity.AlarmRecordEntity;
import org.apache.seatunnel.web.dao.mapper.AlarmRecordMapper;
import org.apache.seatunnel.web.dao.repository.AlarmRecordDao;
import org.apache.seatunnel.web.dao.repository.BaseDao;
import org.apache.seatunnel.web.dao.repository.MyBatisColumn;
import org.apache.seatunnel.web.spi.bean.dto.AlarmRecordFilter;
import org.springframework.stereotype.Repository;

import java.util.Date;
import java.util.Locale;

@Repository
public class AlarmRecordDaoImpl extends BaseDao<AlarmRecordEntity, AlarmRecordMapper>
        implements AlarmRecordDao {

    public AlarmRecordDaoImpl(@NonNull AlarmRecordMapper alarmRecordMapper) {
        super(alarmRecordMapper);
    }

    @Override
    public IPage<AlarmRecordEntity> page(int pageNo, int pageSize, AlarmRecordFilter filter) {
        Page<AlarmRecordEntity> page = new Page<>(pageNo < 1 ? 1 : pageNo, pageSize < 1 ? 10 : pageSize);
        LambdaQueryWrapper<AlarmRecordEntity> wrapper = new LambdaQueryWrapper<>();
        if (filter.jobInstanceId() != null) {
            wrapper.eq(MyBatisColumn.getter(AlarmRecordEntity::getJobInstanceId), filter.jobInstanceId());
        }
        if (filter.channelType() != null && !filter.channelType().isBlank()) {
            wrapper.eq(MyBatisColumn.getter(AlarmRecordEntity::getChannelType), filter.channelType());
        }
        if (filter.severity() != null && !filter.severity().isBlank()) {
            wrapper.eq(MyBatisColumn.getter(AlarmRecordEntity::getSeverity), filter.severity());
        }
        if (filter.success() != null) {
            wrapper.eq(MyBatisColumn.getter(AlarmRecordEntity::getSuccess), filter.success());
        }
        if (filter.ruleId() != null) {
            wrapper.eq(MyBatisColumn.getter(AlarmRecordEntity::getRuleId), filter.ruleId());
        }
        if (filter.newStatus() != null && !filter.newStatus().isBlank()) {
            wrapper.eq(MyBatisColumn.getter(AlarmRecordEntity::getNewStatus), filter.newStatus());
        }
        if (filter.startTime() != null) {
            wrapper.ge(MyBatisColumn.getter(AlarmRecordEntity::getSentTime), Date.from(filter.startTime()));
        }
        if (filter.endTime() != null) {
            wrapper.le(MyBatisColumn.getter(AlarmRecordEntity::getSentTime), Date.from(filter.endTime()));
        }
        if (filter.keyword() != null && !filter.keyword().isBlank()) {
            String keyword = filter.keyword().strip();
            Long numericId = numericId(keyword);
            // Binding remains parameterized. Escape LIKE metacharacters so users search literal text.
            String pattern = "%" + keyword.toLowerCase(Locale.ROOT)
                    .replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
            wrapper.and(group -> {
                group.apply("LOWER(job_name) LIKE {0} ESCAPE '!' OR LOWER(content) LIKE {0} ESCAPE '!' "
                        + "OR LOWER(error_message) LIKE {0} ESCAPE '!'", pattern);
                if (numericId != null) {
                    group.or().eq(MyBatisColumn.getter(AlarmRecordEntity::getJobInstanceId), numericId);
                }
            });
        }
        wrapper.orderByDesc(MyBatisColumn.getter(AlarmRecordEntity::getCreateTime))
                .orderByDesc(MyBatisColumn.getter(AlarmRecordEntity::getId));
        return mybatisMapper.selectPage(page, wrapper);
    }

    private static Long numericId(String keyword) {
        if (keyword.matches("[0-9]{1,19}")) {
            try {
                return Long.valueOf(keyword);
            } catch (NumberFormatException ignored) {
                // A number outside the signed Long range is still searchable as text.
            }
        }
        return null;
    }
}
