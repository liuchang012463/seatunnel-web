package org.apache.seatunnel.web.dao.repository;

import com.baomidou.mybatisplus.core.metadata.IPage;
import org.apache.seatunnel.web.common.enums.ConnStatus;
import org.apache.seatunnel.web.common.enums.LakeResourceStatus;
import org.apache.seatunnel.web.dao.entity.DataSource;
import org.apache.seatunnel.web.spi.bean.dto.DataSourceDTO;

import java.util.Collection;
import java.util.List;

public interface DataSourceDao extends IDao<DataSource> {

    DataSource queryByIdForUpdate(Long id);

    boolean checkName(String name);

    boolean checkNameExcludeId(String name, Long id);

    IPage<DataSource> queryPage(DataSourceDTO dto);

    /**
     * Queries data sources while constraining their business systems. A unit
     * filter is resolved to system IDs by the API service before calling this
     * method, keeping the data-source table free of a redundant unit_id column.
     */
    IPage<DataSource> queryPage(DataSourceDTO dto, Collection<Long> businessSystemIds);

    /**
     * Queries a physical source page and applies the ODS resource status in
     * the same SQL statement used for pagination and count.
     */
    IPage<DataSource> queryPageByLakeResourceStatus(DataSourceDTO dto, LakeResourceStatus resourceStatus);

    List<DataSource> queryByDbType(String dbType);

    DataSource queryBySystemKey(String systemKey);

    List<String> queryDataSourceUnits();

    int updateConnStatus(Long id, ConnStatus status);

    boolean existsByBusinessSystemId(Long businessSystemId);
}
