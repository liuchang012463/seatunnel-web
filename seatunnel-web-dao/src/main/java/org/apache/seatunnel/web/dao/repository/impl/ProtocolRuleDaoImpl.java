package org.apache.seatunnel.web.dao.repository.impl;

import org.apache.seatunnel.web.dao.entity.ProtocolRuleEntity;
import org.apache.seatunnel.web.dao.mapper.ProtocolRuleMapper;
import org.apache.seatunnel.web.dao.repository.BaseDao;
import org.apache.seatunnel.web.dao.repository.ProtocolRuleDao;
import org.springframework.stereotype.Repository;

@Repository
public class ProtocolRuleDaoImpl extends BaseDao<ProtocolRuleEntity, ProtocolRuleMapper>
        implements ProtocolRuleDao {

    public ProtocolRuleDaoImpl(ProtocolRuleMapper mapper) {
        super(mapper);
    }
}
