package org.apache.seatunnel.web.dao.repository.impl;
import org.springframework.stereotype.Repository;
import org.apache.seatunnel.web.dao.entity.EdgeAgentPackageEntity;
import org.apache.seatunnel.web.dao.mapper.EdgeAgentPackageMapper;
import org.apache.seatunnel.web.dao.repository.*;
@Repository
public class EdgeAgentPackageDaoImpl extends BaseDao<EdgeAgentPackageEntity, EdgeAgentPackageMapper> implements EdgeAgentPackageDao {
    public EdgeAgentPackageDaoImpl(EdgeAgentPackageMapper mapper) { super(mapper); }
}
