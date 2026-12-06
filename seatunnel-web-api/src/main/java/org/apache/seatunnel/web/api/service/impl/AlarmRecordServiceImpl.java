package org.apache.seatunnel.web.api.service.impl;

import com.baomidou.mybatisplus.core.metadata.IPage;
import jakarta.annotation.Resource;
import org.apache.seatunnel.web.api.service.AlarmRecordService;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.AlarmRecordEntity;
import org.apache.seatunnel.web.dao.repository.AlarmRecordDao;
import org.apache.seatunnel.web.spi.bean.dto.AlarmRecordFilter;
import org.apache.seatunnel.web.spi.enums.Status;
import org.springframework.stereotype.Service;

@Service
public class AlarmRecordServiceImpl implements AlarmRecordService {

    @Resource
    private AlarmRecordDao alarmRecordDao;

    @Override
    public IPage<AlarmRecordEntity> page(int pageNo, int pageSize, AlarmRecordFilter filter) {
        if (filter.startTime() != null && filter.endTime() != null && filter.startTime().isAfter(filter.endTime())) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "发送时间起点不能晚于终点");
        }
        return alarmRecordDao.page(pageNo, pageSize, filter);
    }

    @Override
    public void save(AlarmRecordEntity entity) {
        if (entity.getSentTime() == null) {
            entity.setSentTime(new java.util.Date());
        }
        entity.initInsert();
        alarmRecordDao.insert(entity);
    }
}
