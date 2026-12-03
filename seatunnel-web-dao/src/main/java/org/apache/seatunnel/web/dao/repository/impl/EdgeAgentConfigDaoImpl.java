package org.apache.seatunnel.web.dao.repository.impl;
import org.springframework.stereotype.Repository;
import org.apache.seatunnel.web.dao.entity.EdgeAgentConfigEntity;
import org.apache.seatunnel.web.dao.mapper.EdgeAgentConfigMapper;
import org.apache.seatunnel.web.dao.repository.*;
@Repository
public class EdgeAgentConfigDaoImpl extends BaseDao<EdgeAgentConfigEntity, EdgeAgentConfigMapper> implements EdgeAgentConfigDao {
    public EdgeAgentConfigDaoImpl(EdgeAgentConfigMapper mapper) { super(mapper); }
}
