package org.apache.seatunnel.web.dao.repository;

import com.baomidou.mybatisplus.core.metadata.IPage;
import org.apache.seatunnel.web.dao.entity.AlarmRecordEntity;
import org.apache.seatunnel.web.spi.bean.dto.AlarmRecordFilter;

public interface AlarmRecordDao extends IDao<AlarmRecordEntity> {

    IPage<AlarmRecordEntity> page(int pageNo, int pageSize, AlarmRecordFilter filter);
}
