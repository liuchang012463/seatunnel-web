package org.apache.seatunnel.web.dao.mapper;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.seatunnel.web.dao.entity.FileLakeConfig;

@Mapper
public interface FileLakeConfigMapper extends BaseMapper<FileLakeConfig> {

    default FileLakeConfig querySingleton() {
        return selectOne(new LambdaQueryWrapper<FileLakeConfig>()
                .eq(FileLakeConfig::getConfigKey, FileLakeConfig.CONFIG_KEY));
    }
}
