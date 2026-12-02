package org.apache.seatunnel.web.dao.repository.impl;

import org.apache.seatunnel.web.dao.entity.SecurityKeyEntity;
import org.apache.seatunnel.web.dao.mapper.SecurityKeyMapper;
import org.apache.seatunnel.web.dao.repository.BaseDao;
import org.apache.seatunnel.web.dao.repository.SecurityKeyDao;
import org.springframework.stereotype.Repository;

@Repository
public class SecurityKeyDaoImpl extends BaseDao<SecurityKeyEntity, SecurityKeyMapper>
        implements SecurityKeyDao {

    public SecurityKeyDaoImpl(SecurityKeyMapper mapper) {
        super(mapper);
    }
}
