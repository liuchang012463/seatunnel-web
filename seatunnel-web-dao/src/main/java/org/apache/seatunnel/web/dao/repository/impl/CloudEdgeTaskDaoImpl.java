package org.apache.seatunnel.web.dao.repository.impl;
import org.springframework.stereotype.Repository;
import org.apache.seatunnel.web.dao.entity.CloudEdgeTaskEntity;
import org.apache.seatunnel.web.dao.mapper.CloudEdgeTaskMapper;
import org.apache.seatunnel.web.dao.repository.*;
@Repository
public class CloudEdgeTaskDaoImpl extends BaseDao<CloudEdgeTaskEntity, CloudEdgeTaskMapper> implements CloudEdgeTaskDao {
    public CloudEdgeTaskDaoImpl(CloudEdgeTaskMapper mapper) { super(mapper); }
}
