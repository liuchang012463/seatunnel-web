package org.apache.seatunnel.web.dao.repository.impl;

import org.apache.seatunnel.web.dao.entity.ProtocolEntity;
import org.apache.seatunnel.web.dao.mapper.ProtocolMapper;
import org.apache.seatunnel.web.dao.repository.BaseDao;
import org.apache.seatunnel.web.dao.repository.ProtocolDao;
import org.springframework.stereotype.Repository;

@Repository
public class ProtocolDaoImpl extends BaseDao<ProtocolEntity, ProtocolMapper>
        implements ProtocolDao {

    public ProtocolDaoImpl(ProtocolMapper mapper) {
        super(mapper);
    }
}
