package org.apache.seatunnel.web.dao.repository.impl;

import org.apache.seatunnel.web.dao.entity.ClientAuthEntity;
import org.apache.seatunnel.web.dao.mapper.ClientAuthMapper;
import org.apache.seatunnel.web.dao.repository.BaseDao;
import org.apache.seatunnel.web.dao.repository.ClientAuthDao;
import org.springframework.stereotype.Repository;

@Repository
public class ClientAuthDaoImpl extends BaseDao<ClientAuthEntity, ClientAuthMapper>
        implements ClientAuthDao {

    public ClientAuthDaoImpl(ClientAuthMapper mapper) {
        super(mapper);
    }
}
