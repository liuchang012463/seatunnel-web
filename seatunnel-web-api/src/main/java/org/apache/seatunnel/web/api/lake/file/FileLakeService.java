package org.apache.seatunnel.web.api.lake.file;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.seatunnel.plugin.datasource.api.utils.PasswordUtils;
import org.apache.seatunnel.plugin.datasource.s3.client.ObjectStoragePathUtils;
import org.apache.seatunnel.plugin.datasource.s3.client.S3ObjectStorageClient;
import org.apache.seatunnel.plugin.datasource.s3.param.S3ConnectionParam;
import org.apache.seatunnel.plugin.datasource.s3.param.S3ConnectionParamConverter;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.common.enums.ConnStatus;
import org.apache.seatunnel.web.common.enums.DataSourceLifecycleStatus;
import org.apache.seatunnel.web.common.utils.JSONUtils;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.DataSource;
import org.apache.seatunnel.web.dao.entity.FileLakeConfig;
import org.apache.seatunnel.web.dao.mapper.FileLakeConfigMapper;
import org.apache.seatunnel.web.dao.repository.DataSourceDao;
import org.apache.seatunnel.web.spi.enums.DbType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Slf4j
@Service
@RequiredArgsConstructor
public class FileLakeService {
    public static final String SYSTEM_KEY = "LAKE_FILE_S3";
    private static final String DEFAULT_NAME = "文件数据湖";
    private static final String CONNECTION_ERROR = "无法连接文件数据湖，请检查对象存储地址、Bucket 和凭证";

    private final FileLakeConfigMapper configs;
    private final DataSourceDao dataSources;
    private final CurrentUserProvider currentUser;
    private final S3ObjectStorageClient storage;

    public record Request(String name, String endpoint, String runtimeEndpoint, String bucket,
                          String basePath, String region, Boolean pathStyleAccess, String accessKey,
                          String secretKey, Boolean mqNotifyEnabled) {
    }

    public record View(boolean configured, String name, String endpoint, String runtimeEndpoint,
                       String bucket, String basePath, String region, boolean pathStyleAccess,
                       String accessKey, boolean hasSecretKey, boolean mqNotifyEnabled,
                       String systemDataSourceId, String connStatus, String lastError) {
    }

    public View get() {
        FileLakeConfig config = configs.querySingleton();
        return config == null
                ? new View(false, DEFAULT_NAME, null, null, null, "/", "us-east-1", true, null,
                        false, true, null, ConnStatus.CONNECTED_NONE.name(), null)
                : view(config, true, StringUtils.isNotBlank(config.getSecretKey()));
    }

    public View test(Request request) {
        FileLakeConfig current = configs.querySingleton();
        FileLakeConfig candidate = validate(request, current);
        if (current != null) {
            candidate.setSystemDataSourceId(current.getSystemDataSourceId());
        }
        checkConnection(candidate);
        return view(candidate, current != null, current != null && StringUtils.isNotBlank(current.getSecretKey()));
    }

    @Transactional(rollbackFor = Exception.class)
    public View save(Request request) {
        FileLakeConfig current = configs.querySingleton();
        FileLakeConfig candidate = validate(request, current);
        if (!checkConnection(candidate)) {
            throw new ServiceException(CONNECTION_ERROR);
        }

        Integer userId = currentUser.getCurrentUserId();
        DataSource projection = dataSources.queryBySystemKey(SYSTEM_KEY);
        boolean createProjection = projection == null;
        if (createProjection) {
            projection = new DataSource();
            projection.initInsert();
            projection.setCreateUserId(userId);
        }
        projection.setName(candidate.getName());
        projection.setDbType(DbType.S3);
        projection.setSystemManaged(true);
        projection.setSystemKey(SYSTEM_KEY);
        projection.setSourceEnabled(false);
        projection.setSinkEnabled(true);
        projection.setConnStatus(ConnStatus.CONNECTED_SUCCESS);
        projection.setStatus(DataSourceLifecycleStatus.ENABLED);
        var connectionConfig = JSONUtils.createObjectNode();
        connectionConfig.put("endpoint", candidate.getEndpoint());
        connectionConfig.put("runtimeEndpoint", candidate.getRuntimeEndpoint());
        connectionConfig.put("bucket", candidate.getBucket());
        connectionConfig.put("basePath", candidate.getBasePath());
        connectionConfig.put("region", candidate.getRegion());
        connectionConfig.put("accessKey", candidate.getAccessKey());
        connectionConfig.put("secretKey", candidate.getSecretKey());
        connectionConfig.put("credentialMode", "STATIC");
        connectionConfig.put("pathStyleAccess", candidate.getPathStyleAccess());
        String connection = connectionConfig.toString();
        projection.setConnectionParams(connection);
        projection.setOriginalJson(connection);
        projection.setUpdateUserId(userId);
        projection.initUpdate();
        if (createProjection) {
            dataSources.insert(projection);
        } else {
            dataSources.updateById(projection);
        }

        candidate.setSystemDataSourceId(projection.getId());
        candidate.setUpdateUserId(userId);
        if (current == null) {
            candidate.initInsert();
            candidate.setCreateUserId(userId);
            configs.insert(candidate);
        } else {
            candidate.setId(current.getId());
            candidate.initUpdate();
            configs.updateById(candidate);
        }
        log.info("Saved file lake configuration configId={} dataSourceId={} mqEnabled={}",
                candidate.getId(), projection.getId(), candidate.getMqNotifyEnabled());
        return view(candidate, true, true);
    }

    /** The SDK gets the Web endpoint. Only engine HOCON generation uses the runtime endpoint. */
    static S3ConnectionParam connectionParam(FileLakeConfig config) {
        S3ConnectionParam param = new S3ConnectionParam();
        param.setEndpoint(config.getEndpoint());
        param.setRuntimeEndpoint(config.getRuntimeEndpoint());
        param.setBucket(config.getBucket());
        param.setBasePath(config.getBasePath());
        param.setRegion(config.getRegion());
        param.setPathStyleAccess(config.getPathStyleAccess());
        param.setAccessKey(config.getAccessKey());
        param.setSecretKey(config.getSecretKey());
        return param;
    }

    private static FileLakeConfig validate(Request request, FileLakeConfig current) {
        if (request == null) {
            throw new ServiceException("请填写文件数据湖连接参数");
        }
        FileLakeConfig result = new FileLakeConfig();
        result.setConfigKey(FileLakeConfig.CONFIG_KEY);
        result.setName(field(StringUtils.defaultIfBlank(request.name(), DEFAULT_NAME), "显示名称", 128));
        result.setEndpoint(field(request.endpoint(), "对象存储地址", 512).replaceAll("/+$", ""));
        result.setRuntimeEndpoint(StringUtils.isBlank(request.runtimeEndpoint()) ? null
                : field(request.runtimeEndpoint(), "引擎访问地址", 512).replaceAll("/+$", ""));
        result.setBucket(field(request.bucket(), "Bucket", 255));
        result.setRegion(field(StringUtils.defaultIfBlank(request.region(), "us-east-1"), "Region", 64));
        result.setAccessKey(field(request.accessKey(), "Access Key", 255));
        result.setPathStyleAccess(!Boolean.FALSE.equals(request.pathStyleAccess()));
        result.setMqNotifyEnabled(!Boolean.FALSE.equals(request.mqNotifyEnabled()));
        String secret = StringUtils.isBlank(request.secretKey()) && current != null
                ? current.getSecretKey()
                : PasswordUtils.encodePassword(field(request.secretKey(), "Secret Key", 255));
        if (StringUtils.isBlank(secret) || secret.length() > 512) {
            throw new ServiceException("Secret Key 不能为空或超过存储上限");
        }
        result.setSecretKey(secret);
        try {
            result.setBasePath(ObjectStoragePathUtils.normalizeAbsolute(field(
                    StringUtils.defaultIfBlank(request.basePath(), "/"), "基准目录", 512)));
            S3ConnectionParamConverter validator = new S3ConnectionParamConverter();
            S3ConnectionParam param = connectionParam(result);
            validator.checkDatasourceParam(param);
            if (result.getRuntimeEndpoint() != null) {
                param.setEndpoint(result.getRuntimeEndpoint());
                validator.checkDatasourceParam(param);
            }
        } catch (IllegalArgumentException e) {
            throw new ServiceException("文件数据湖连接参数无效，请检查地址、Bucket 和基准目录");
        }
        return result;
    }

    private boolean checkConnection(FileLakeConfig config) {
        boolean connected = false;
        try {
            connected = storage.checkDataSourceConnectivity(connectionParam(config));
        } catch (RuntimeException e) {
            // SDK exceptions can contain signed request details. Keep credentials out of logs and responses.
            log.warn("File lake connectivity test failed, errorType={}", e.getClass().getSimpleName());
        }
        config.setConnStatus(connected ? ConnStatus.CONNECTED_SUCCESS.name() : ConnStatus.CONNECTED_FAILED.name());
        config.setLastError(connected ? null : CONNECTION_ERROR);
        return connected;
    }

    private static String field(String value, String label, int maxLength) {
        String trimmed = StringUtils.trimToNull(value);
        if (trimmed == null || trimmed.length() > maxLength || trimmed.chars().anyMatch(Character::isISOControl)) {
            throw new ServiceException(label + " 不能为空、含控制字符或超过 " + maxLength + " 字符");
        }
        return trimmed;
    }

    private static View view(FileLakeConfig config, boolean configured, boolean hasSecretKey) {
        return new View(configured, config.getName(), config.getEndpoint(), config.getRuntimeEndpoint(),
                config.getBucket(), config.getBasePath(), config.getRegion(),
                Boolean.TRUE.equals(config.getPathStyleAccess()), config.getAccessKey(), hasSecretKey,
                Boolean.TRUE.equals(config.getMqNotifyEnabled()),
                config.getSystemDataSourceId() == null ? null : config.getSystemDataSourceId().toString(),
                config.getConnStatus(), config.getLastError());
    }
}
