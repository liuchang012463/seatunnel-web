package org.apache.seatunnel.web.dao.repository.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import jakarta.annotation.Resource;
import lombok.NonNull;
import org.apache.commons.lang3.StringUtils;
import org.apache.seatunnel.web.common.enums.ConnStatus;
import org.apache.seatunnel.web.common.enums.LakeResourceStatus;
import org.apache.seatunnel.web.dao.entity.DataSource;
import org.apache.seatunnel.web.dao.mapper.DataSourceMapper;
import org.apache.seatunnel.web.dao.repository.BaseDao;
import org.apache.seatunnel.web.dao.repository.DataSourceDao;
import org.apache.seatunnel.web.dao.repository.MyBatisColumn;
import org.apache.seatunnel.web.spi.bean.dto.DataSourceDTO;
import org.apache.seatunnel.web.spi.enums.DbType;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;

@Repository
public class DataSourceDaoImpl extends BaseDao<DataSource, DataSourceMapper> implements DataSourceDao {

    @Resource
    private DataSourceMapper dataSourceMapper;

    public DataSourceDaoImpl(@NonNull DataSourceMapper dataSourceMapper) {
        super(dataSourceMapper);
    }

    @Override
    public DataSource queryByIdForUpdate(Long id) {
        return dataSourceMapper.selectOne(new LambdaQueryWrapper<DataSource>()
                .eq(MyBatisColumn.getter(DataSource::getId), id)
                .last("FOR UPDATE"));
    }

    @Override
    public boolean checkName(String name) {
        LambdaQueryWrapper<DataSource> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(MyBatisColumn.getter(DataSource::getName), name.trim());
        return dataSourceMapper.selectCount(wrapper) > 0;
    }

    @Override
    public boolean checkNameExcludeId(String name, Long id) {
        LambdaQueryWrapper<DataSource> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(MyBatisColumn.getter(DataSource::getName), name.trim())
                .ne(id != null, MyBatisColumn.getter(DataSource::getId), id);
        return dataSourceMapper.selectCount(wrapper) > 0;
    }

    @Override
    public IPage<DataSource> queryPage(DataSourceDTO dto) {
        return queryPage(dto, null);
    }

    @Override
    public IPage<DataSource> queryPage(DataSourceDTO dto, Collection<Long> businessSystemIds) {
        LambdaQueryWrapper<DataSource> wrapper = buildQueryWrapper(dto, businessSystemIds);

        IPage<DataSource> page = new Page<>(dto.getPageNo(), dto.getPageSize());
        return dataSourceMapper.selectPage(page, wrapper);
    }

    @Override
    public IPage<DataSource> queryPageByLakeResourceStatus(
            DataSourceDTO dto, LakeResourceStatus resourceStatus) {
        IPage<DataSource> page = new Page<>(dto.getPageNo(), dto.getPageSize());
        List<String> dbTypes = dto.getDbTypes() == null ? List.of() : dto.getDbTypes().stream().map(DbType::getCode).toList();
        return dataSourceMapper.selectPageByLakeResourceStatus(
                page, dto.getName(), resourceStatus == null ? null : resourceStatus.getCode(), dbTypes);
    }

    static LambdaQueryWrapper<DataSource> buildQueryWrapper(DataSourceDTO dto) {
        return buildQueryWrapper(dto, null);
    }

    static LambdaQueryWrapper<DataSource> buildQueryWrapper(
            DataSourceDTO dto, Collection<Long> businessSystemIds) {
        LambdaQueryWrapper<DataSource> wrapper = new LambdaQueryWrapper<DataSource>()
                .like(StringUtils.isNotBlank(dto.getName()), MyBatisColumn.getter(DataSource::getName),
                        StringUtils.trimToEmpty(dto.getName()))
                .in(dto.getDbTypes() != null && !dto.getDbTypes().isEmpty(),
                        MyBatisColumn.getter(DataSource::getDbType), dto.getDbTypes())
                .eq((dto.getDbTypes() == null || dto.getDbTypes().isEmpty())
                                && dto.getDbType() != null,
                        MyBatisColumn.getter(DataSource::getDbType), dto.getDbType())
                .eq(StringUtils.isNotBlank(dto.getDataSourceUnit()),
                        MyBatisColumn.getter(DataSource::getDataSourceUnit), StringUtils.trimToEmpty(dto.getDataSourceUnit()))
                .eq(dto.getBusinessSystemId() != null,
                        MyBatisColumn.getter(DataSource::getBusinessSystemId), dto.getBusinessSystemId())
                .in(businessSystemIds != null && !businessSystemIds.isEmpty(),
                        MyBatisColumn.getter(DataSource::getBusinessSystemId), businessSystemIds)
                .eq(businessSystemIds != null && businessSystemIds.isEmpty(), MyBatisColumn.getter(DataSource::getId), -1L)
                .eq(dto.getStatus() != null, MyBatisColumn.getter(DataSource::getStatus), dto.getStatus())
                .eq(dto.getEnvironment() != null, MyBatisColumn.getter(DataSource::getEnvironment), dto.getEnvironment())
                .orderByDesc(MyBatisColumn.getter(DataSource::getCreateTime))
                .orderByDesc(MyBatisColumn.getter(DataSource::getId));
        if (Boolean.TRUE.equals(dto.getSourceEnabled())) {
            wrapper.and(query -> query.eq(MyBatisColumn.getter(DataSource::getSourceEnabled), true)
                    .or().isNull(MyBatisColumn.getter(DataSource::getSourceEnabled)));
        } else if (Boolean.FALSE.equals(dto.getSourceEnabled())) {
            wrapper.eq(MyBatisColumn.getter(DataSource::getSourceEnabled), false);
        }
        if (Boolean.TRUE.equals(dto.getSinkEnabled())) {
            wrapper.and(query -> query.eq(MyBatisColumn.getter(DataSource::getSinkEnabled), true)
                    .or().isNull(MyBatisColumn.getter(DataSource::getSinkEnabled)));
        } else if (Boolean.FALSE.equals(dto.getSinkEnabled())) {
            wrapper.eq(MyBatisColumn.getter(DataSource::getSinkEnabled), false);
        }
        if (Boolean.TRUE.equals(dto.getExcludeSystemManaged())) {
            wrapper.and(query -> query.eq(MyBatisColumn.getter(DataSource::getSystemManaged), false)
                    .or().isNull(MyBatisColumn.getter(DataSource::getSystemManaged)));
        }
        return wrapper;
    }

    @Override
    public List<DataSource> queryByDbType(String dbType) {
        LambdaQueryWrapper<DataSource> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(StringUtils.isNotBlank(dbType), MyBatisColumn.getter(DataSource::getDbType), dbType);
        return dataSourceMapper.selectList(wrapper);
    }

    @Override
    public DataSource queryBySystemKey(String systemKey) {
        return systemKey == null ? null : dataSourceMapper.selectOne(
                new LambdaQueryWrapper<DataSource>()
                        .eq(MyBatisColumn.getter(DataSource::getSystemKey), systemKey));
    }

    @Override
    public List<String> queryDataSourceUnits() {
        return dataSourceMapper.selectDataSourceUnits();
    }

    @Override
    public int updateConnStatus(Long id, ConnStatus status) {
        DataSource entity = new DataSource();
        entity.setId(id);
        entity.setConnStatus(status);
        return dataSourceMapper.updateById(entity);
    }

    @Override
    public boolean existsByBusinessSystemId(Long businessSystemId) {
        return dataSourceMapper.selectCount(new LambdaQueryWrapper<DataSource>()
                .eq(MyBatisColumn.getter(DataSource::getBusinessSystemId), businessSystemId)) > 0;
    }
}
