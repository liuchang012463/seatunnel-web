package org.apache.seatunnel.web.dao.repository.impl;

import org.apache.seatunnel.web.dao.entity.ProtocolVersionEntity;
import org.apache.seatunnel.web.dao.mapper.ProtocolVersionMapper;
import org.apache.seatunnel.web.dao.repository.BaseDao;
import org.apache.seatunnel.web.dao.repository.ProtocolVersionDao;
import org.springframework.stereotype.Repository;

@Repository
public class ProtocolVersionDaoImpl extends BaseDao<ProtocolVersionEntity, ProtocolVersionMapper>
        implements ProtocolVersionDao {

    public ProtocolVersionDaoImpl(ProtocolVersionMapper mapper) {
        super(mapper);
    }
}
