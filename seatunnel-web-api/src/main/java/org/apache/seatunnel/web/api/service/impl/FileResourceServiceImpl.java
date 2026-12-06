package org.apache.seatunnel.web.api.service.impl;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.seatunnel.web.api.fileresource.FileResourceMqNotifier;
import org.apache.seatunnel.web.api.fileresource.FileResourcePathUtils;
import org.apache.seatunnel.web.api.fileresource.FileResourceReferenceChecker;
import org.apache.seatunnel.web.api.fileresource.FileResourceUploadCommitHooks;
import org.apache.seatunnel.web.api.fileresource.FileResourceWordPdfConverter;
import org.apache.seatunnel.web.api.fileresource.duckdb.DuckDbCatalogReader;
import org.apache.seatunnel.web.api.fileresource.duckdb.DuckDbCatalogVO;
import org.apache.seatunnel.web.api.fileresource.duckdb.DuckDbPreviewRequest;
import org.apache.seatunnel.web.api.fileresource.duckdb.DuckDbPreviewVO;
import org.apache.seatunnel.web.api.fileresource.storage.FileResourceStorageProvider;
import org.apache.seatunnel.web.api.fileresource.storage.StorageObjectMetadata;
import org.apache.seatunnel.web.api.fileresource.storage.StorageUploadPart;
import org.apache.seatunnel.web.api.service.FileResourceService;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.core.fileresource.FileResourceReference;
import org.apache.seatunnel.web.core.fileresource.FileResourceResolver;
import org.apache.seatunnel.web.dao.entity.FileResource;
import org.apache.seatunnel.web.dao.entity.FileUploadRecord;
import org.apache.seatunnel.web.dao.mapper.UserMapper;
import org.apache.seatunnel.web.dao.repository.FileResourceDao;
import org.apache.seatunnel.web.dao.repository.FileUploadRecordDao;
import org.apache.seatunnel.web.dao.repository.MyBatisColumn;
import org.apache.seatunnel.web.spi.bean.dto.FileResourceDirectoryDTO;
import org.apache.seatunnel.web.spi.bean.dto.FileResourceMultipartCompleteRequestDTO;
import org.apache.seatunnel.web.spi.bean.dto.FileResourceMultipartPartETagDTO;
import org.apache.seatunnel.web.spi.bean.dto.FileResourceMultipartPartsRequestDTO;
import org.apache.seatunnel.web.spi.bean.dto.FileResourceMultipartUploadRequestDTO;
import org.apache.seatunnel.web.spi.bean.dto.FileResourcePreviewDTO;
import org.apache.seatunnel.web.spi.bean.dto.FileResourceUploadRecordQueryDTO;
import org.apache.seatunnel.web.spi.bean.entity.PaginationResult;
import org.apache.seatunnel.web.spi.bean.vo.FileResourceVO;
import org.apache.seatunnel.web.spi.bean.vo.FileResourceMultipartPartUrlVO;
import org.apache.seatunnel.web.spi.bean.vo.FileResourceMultipartUploadVO;
import org.apache.seatunnel.web.spi.bean.vo.FileUploadRecordVO;
import org.apache.seatunnel.web.spi.enums.Status;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;
import org.apache.seatunnel.web.common.utils.NonNullFunctions;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Default file resource application service.
 *
 * <p>Only object keys are persisted as storage locations.  Multipart files are
 * streamed to the provider and their web-server temporary paths never enter a
 * task or resource record.</p>
 */
@Slf4j
@Service
public class FileResourceServiceImpl implements FileResourceService, FileResourceResolver {

    private static final String FILE = "FILE";
    private static final String DIRECTORY = "DIRECTORY";
    private static final String READY = "READY";
    private static final String DELETED = "DELETED";
    private static final String UPLOADING = "UPLOADING";
    private static final String SUCCESS = "SUCCESS";
    private static final String FAILED = "FAILED";
    private static final String DEFAULT_CONTENT_TYPE = "application/octet-stream";
    private static final int MAX_FILES_PER_REQUEST = 1000;
    private static final int MAX_ERROR_LENGTH = 2000;
    private static final int DEFAULT_PREVIEW_ROWS = 20;
    private static final int MAX_PREVIEW_ROWS = 100;
    private static final int MAX_PREVIEW_COLUMNS = 200;
    private static final int MAX_PREVIEW_BYTES = 8 * 1024 * 1024;
    private static final int MAX_WORD_PREVIEW_BYTES = 20 * 1024 * 1024;
    private static final long DEFAULT_MULTIPART_PART_SIZE = 64L * 1024L * 1024L;
    private static final long MAX_MULTIPART_PARTS = 10_000L;
    private static final long MAX_OBJECT_SIZE = 5L * 1024L * 1024L * 1024L * 1024L;
    private static final int MAX_PRESIGNED_PARTS_PER_REQUEST = 128;
    private static final long PRESIGNED_PART_URL_TTL_MILLIS = 60L * 60L * 1000L;
    /** Stale UPLOADING sessions stop blocking paths after twice the part-URL TTL. */
    private static final long MULTIPART_UPLOAD_SESSION_TTL_MILLIS = 2L * PRESIGNED_PART_URL_TTL_MILLIS;

    @Resource
    private FileResourceDao fileResourceDao;

    @Resource
    private FileUploadRecordDao fileUploadRecordDao;

    @Resource
    private UserMapper userMapper;

    @Resource
    private FileUploadRecordPersistenceService fileUploadRecordPersistenceService;

    @Resource
    private CurrentUserProvider currentUserProvider;

    @Resource
    private FileResourceStorageProvider storageProvider;

    @Resource
    private DuckDbCatalogReader duckDbCatalogReader;

    @Resource
    private FileResourceWordPdfConverter wordPdfConverter;

    @Resource
    private ObjectMapper objectMapper;

    @Resource
    private ObjectProvider<FileResourceReferenceChecker> referenceCheckers;

    @Resource
    private FileResourceMqNotifier fileResourceMqNotifier;

    @Override
    public List<FileResourceVO> list(String path) {
        Integer ownerId = currentUserId();
        String normalizedPath = FileResourcePathUtils.normalizePath(path);
        if (FileResourcePathUtils.isSystemManagedPath(normalizedPath)) {
            return List.of();
        }
        return fileResourceDao.queryActiveByOwnerId(ownerId).stream()
                .filter(resource -> resource != null
                        && !FileResourcePathUtils.isSystemManagedPath(resource.getLogicalPath())
                        && isDirectChild(resource.getLogicalPath(), normalizedPath))
                .map(this::toVO)
                .filter(resource -> resource != null)
                .sorted(Comparator.nullsLast(Comparator.comparing(
                                (FileResourceVO resource) ->
                                        DIRECTORY.equalsIgnoreCase(resource.getResourceType()) ? 0 : 1)
                        .thenComparing(NonNullFunctions.comparing(
                                FileResourceVO::getName,
                                Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER)))
                        .thenComparing(NonNullFunctions.comparing(FileResourceVO::getId))))
                .toList();
    }

    @Override
    public FileResourceVO get(Long id) {
        return toVO(requireActiveResource(id));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public FileResourceVO createDirectory(FileResourceDirectoryDTO request) {
        if (request == null || StringUtils.isBlank(request.getPath())) {
            throw invalid("path");
        }
        Integer ownerId = currentUserId();
        String path = FileResourcePathUtils.normalizePath(request.getPath());
        requireUserWritablePath(path);
        if ("/".equals(path)) {
            throw invalid("根目录不能重复创建");
        }

        FileResource existing = fileResourceDao.queryByOwnerAndLogicalPath(ownerId, path);
        if (isActive(existing)) {
            if (DIRECTORY.equalsIgnoreCase(existing.getResourceType())) {
                return toVO(existing);
            }
            throw invalid("目录路径已被文件占用");
        }

        storageProvider.ensureBucket();
        ensureParentDirectories(ownerId, path, new ArrayList<>());
        String objectKey = storageProvider.objectKey(path);
        storageProvider.createDirectory(objectKey);
        try {
            return toVO(saveResource(
                    existing,
                    ownerId,
                    path,
                    objectKey,
                    DIRECTORY,
                    0L,
                    "application/x-directory",
                    null));
        } catch (DuplicateKeyException e) {
            throw invalid("目录已存在");
        }
    }

    @Override
    public List<FileResourceVO> upload(
            String path, MultipartFile[] files, String[] relativePaths) {
        Integer ownerId = currentUserId();
        String targetPath = FileResourcePathUtils.normalizePath(path);
        requireUserWritablePath(targetPath);
        List<UploadItem> items = normalizeUploadItems(targetPath, files, relativePaths);
        items.forEach(item -> requireUserWritablePath(item.logicalPath()));
        validateUploadItems(ownerId, items, "/");

        FileUploadRecord record = new FileUploadRecord();
        record.initInsert();
        record.setOwnerId(ownerId);
        record.setProviderType(storageProvider.providerType());
        record.setBucket(storageProvider.bucket());
        record.setTargetPath(targetPath);
        if (items.size() == 1) {
            // Keep the file name available in history for the one-file upload path.
            record.setLogicalPath(items.get(0).logicalPath());
        }
        record.setTotalFiles(items.size());
        record.setTotalSize(totalSize(items));
        record.setStatus(UPLOADING);
        record.setStartedAt(new Date());
        fileUploadRecordPersistenceService.insert(record);
        return persistUploadedResources(ownerId, targetPath, items, record);
    }

    @Override
    public List<FileResourceVO> uploadInternalResources(
            String systemDirectory, MultipartFile[] files, String[] relativePaths) {
        Integer ownerId = currentUserId();
        String targetPath = FileResourcePathUtils.normalizePath(systemDirectory);
        if (!FileResourcePathUtils.isInternalDatapackDirectory(targetPath)) {
            throw invalid("内部解压目录无效");
        }
        List<UploadItem> items = normalizeUploadItems(targetPath, files, relativePaths);
        validateUploadItems(ownerId, items, targetPath);
        return persistUploadedResources(ownerId, targetPath, items, null);
    }

    private List<FileResourceVO> persistUploadedResources(
            Integer ownerId, String targetPath, List<UploadItem> items, FileUploadRecord record) {
        // A null record denotes system materialization, not a user upload.
        List<String> newObjectKeys = new ArrayList<>();
        List<ResourceMutation> mutations = new ArrayList<>();
        try {
            storageProvider.ensureBucket();
            for (UploadItem item : items) {
                // Internal objects are reached by ID. S3 needs no directory markers, and
                // an old user's object named /_system must not block an extracted CSV.
                if (record != null) {
                    ensureParentDirectories(ownerId, item.logicalPath(), mutations);
                }
                String objectKey = storageProvider.objectKey(item.logicalPath());
                FileResource existing = fileResourceDao.queryByOwnerAndLogicalPath(
                        ownerId, item.logicalPath());
                String previousStatus = existing == null ? null : existing.getStatus();
                if (!isActive(existing)) {
                    newObjectKeys.add(objectKey);
                }
                String etag;
                try (var input = item.file().getInputStream()) {
                    etag = storageProvider.upload(
                            objectKey,
                            input,
                            Math.max(item.file().getSize(), 0L),
                            contentType(item.file().getContentType()));
                }
                FileResource resource = saveResource(
                        existing,
                        ownerId,
                        item.logicalPath(),
                        objectKey,
                        FILE,
                        Math.max(item.file().getSize(), 0L),
                        contentType(item.file().getContentType()),
                        etag);
                if (existing == null || DELETED.equalsIgnoreCase(previousStatus)) {
                    mutations.add(new ResourceMutation(resource.getId(),
                            previousStatus));
                }
                if (record != null) {
                    FileResourceUploadCommitHooks.runAfterCommit(
                            () -> fileResourceMqNotifier.notifyUploaded(resource, record.getId()));
                }
            }
            if (record != null) {
                markUploadRecord(record, SUCCESS, null);
            }
            return items.stream()
                    .map(item -> fileResourceDao.queryByOwnerAndLogicalPath(ownerId, item.logicalPath()))
                    .filter(resource -> resource != null && isActive(resource))
                    .map(this::toVO)
                    .toList();
        } catch (Exception e) {
            cleanupFailedUpload(newObjectKeys, mutations);
            String message = StringUtils.defaultIfBlank(e.getMessage(), "对象存储不可用");
            if (record != null) {
                markFailedUploadRecord(record, message);
            }
            if (e instanceof ServiceException serviceException) {
                throw serviceException;
            }
            log.error("Upload file resources failed, recordId={}, targetPath={}",
                    record == null ? null : record.getId(), targetPath, e);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR, "文件上传失败: " + message);
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public FileResourceMultipartUploadVO initiateMultipartUpload(
            FileResourceMultipartUploadRequestDTO request) {
        if (request == null || request.getSize() == null
                || request.getSize() <= 0 || request.getSize() > MAX_OBJECT_SIZE) {
            throw invalid("分片上传文件大小必须在 1 字节到 5 TiB 之间");
        }
        Integer ownerId = currentUserId();
        String targetPath = FileResourcePathUtils.normalizePath(request.getPath());
        requireUserWritablePath(targetPath);
        String relativePath = FileResourcePathUtils.normalizeRelativePath(request.getRelativePath());
        String logicalPath = FileResourcePathUtils.join(targetPath, relativePath);
        requireUserWritablePath(logicalPath);
        lockMultipartUploadOwner(ownerId);
        validateMultipartUploadPath(ownerId, logicalPath, null);

        String objectKey = storageProvider.objectKey(logicalPath);
        String normalizedContentType = contentType(request.getContentType());
        long partSize = multipartPartSize(request.getSize());
        storageProvider.ensureBucket();

        FileUploadRecord record = new FileUploadRecord();
        record.initInsert();
        record.setOwnerId(ownerId);
        record.setProviderType(storageProvider.providerType());
        record.setBucket(storageProvider.bucket());
        record.setTargetPath(targetPath);
        record.setLogicalPath(logicalPath);
        record.setObjectKey(objectKey);
        record.setContentType(normalizedContentType);
        record.setTotalFiles(1);
        record.setTotalSize(request.getSize());
        record.setPartSize(partSize);
        record.setStatus(UPLOADING);
        record.setStartedAt(new Date());
        fileUploadRecordPersistenceService.insert(record);

        String storageUploadId = null;
        try {
            storageUploadId = storageProvider.initiateMultipartUpload(objectKey, normalizedContentType);
            if (StringUtils.isBlank(storageUploadId)) {
                throw new IllegalStateException("MinIO 未返回分片上传会话 ID");
            }
            record.setMultipartUploadId(storageUploadId);
            record.setUpdateTime(new Date());
            if (!fileUploadRecordDao.updateById(record)) {
                throw new IllegalStateException("无法保存分片上传会话");
            }

            FileResourceMultipartUploadVO result = new FileResourceMultipartUploadVO();
            result.setUploadRecordId(record.getId());
            result.setPartSizeBytes(partSize);
            result.setTotalParts(multipartPartCount(request.getSize(), partSize));
            return result;
        } catch (Exception e) {
            if (StringUtils.isNotBlank(storageUploadId)) {
                try {
                    storageProvider.abortMultipartUpload(objectKey, storageUploadId);
                } catch (Exception abortError) {
                    log.warn("Failed to abort multipart upload after initialization error, recordId={}",
                            record.getId(), abortError);
                }
            }
            String error = StringUtils.defaultIfBlank(e.getMessage(), "MinIO 不可用");
            markFailedUploadRecord(record, error);
            if (e instanceof ServiceException serviceException) {
                throw serviceException;
            }
            log.error("Failed to initiate file resource multipart upload, recordId={}", record.getId(), e);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR, "文件上传初始化失败: " + error);
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public List<FileResourceMultipartPartUrlVO> presignMultipartUploadParts(
            Long uploadRecordId, FileResourceMultipartPartsRequestDTO request) {
        FileUploadRecord record = requireOwnedMultipartUpload(uploadRecordId);
        requireUserWritablePath(record.getLogicalPath());
        if (request == null || request.getPartNumbers() == null
                || request.getPartNumbers().isEmpty()
                || request.getPartNumbers().size() > MAX_PRESIGNED_PARTS_PER_REQUEST) {
            throw invalid("每次最多请求 " + MAX_PRESIGNED_PARTS_PER_REQUEST + " 个分片上传地址");
        }
        int totalParts = multipartPartCount(record.getTotalSize(), record.getPartSize());
        Set<Integer> requested = new HashSet<>();
        List<FileResourceMultipartPartUrlVO> urls = new ArrayList<>();
        for (Integer partNumber : request.getPartNumbers()) {
            if (partNumber == null || partNumber < 1 || partNumber > totalParts
                    || !requested.add(partNumber)) {
                throw invalid("分片编号无效或重复");
            }
            urls.add(new FileResourceMultipartPartUrlVO(
                    partNumber,
                    storageProvider.presignMultipartUploadPart(
                            record.getObjectKey(),
                            record.getMultipartUploadId(),
                            partNumber,
                            PRESIGNED_PART_URL_TTL_MILLIS)));
        }
        record.setUpdateTime(new Date());
        if (!fileUploadRecordDao.updateById(record)) {
            throw invalid("分片上传会话已结束或不存在");
        }
        return urls;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public FileResourceVO completeMultipartUpload(
            Long uploadRecordId, FileResourceMultipartCompleteRequestDTO request) {
        lockMultipartUploadOwner(currentUserId());
        FileUploadRecord record = requireOwnedUploadRecordForUpdate(uploadRecordId);
        if (SUCCESS.equalsIgnoreCase(record.getStatus())) {
            FileResource existing = fileResourceDao.queryByOwnerAndLogicalPath(
                    record.getOwnerId(), record.getLogicalPath());
            if (isActive(existing)) {
                return toVO(existing);
            }
            throw invalid("上传记录已完成，但文件资源不存在");
        }
        expireIfStaleMultipartUpload(record);
        if (!UPLOADING.equalsIgnoreCase(record.getStatus())
                || StringUtils.isBlank(record.getMultipartUploadId())) {
            throw invalid("分片上传会话已结束");
        }

        int expectedParts = multipartPartCount(record.getTotalSize(), record.getPartSize());
        if (request == null || request.getParts() == null || request.getParts().size() != expectedParts) {
            throw invalid("上传分片不完整");
        }
        Map<Integer, String> etags = new java.util.TreeMap<>();
        for (FileResourceMultipartPartETagDTO part : request.getParts()) {
            if (part == null || part.getPartNumber() == null
                    || part.getPartNumber() < 1 || part.getPartNumber() > expectedParts
                    || StringUtils.isBlank(part.getEtag())
                    || etags.putIfAbsent(part.getPartNumber(), part.getEtag().trim()) != null) {
                throw invalid("分片 ETag 无效或重复");
            }
        }
        if (etags.size() != expectedParts) {
            throw invalid("上传分片不完整");
        }
        List<StorageUploadPart> parts = new ArrayList<>(expectedParts);
        for (int partNumber = 1; partNumber <= expectedParts; partNumber++) {
            String etag = etags.get(partNumber);
            if (etag == null) {
                throw invalid("上传分片不完整");
            }
            parts.add(new StorageUploadPart(partNumber, etag));
        }

        validateMultipartUploadPath(record.getOwnerId(), record.getLogicalPath(), record.getId());
        List<String> newObjectKeys = new ArrayList<>();
        List<ResourceMutation> mutations = new ArrayList<>();
        FileResource existing = fileResourceDao.queryByOwnerAndLogicalPath(
                record.getOwnerId(), record.getLogicalPath());
        if (!isActive(existing)) {
            newObjectKeys.add(record.getObjectKey());
        }
        boolean storageCompleted = false;
        try {
            String etag = storageProvider.completeMultipartUpload(
                    record.getObjectKey(), record.getMultipartUploadId(), parts);
            storageCompleted = true;

            StorageObjectMetadata metadata = storageProvider.head(record.getObjectKey());
            if (metadata == null || metadata.size() == null) {
                throw invalid("无法读取已上传对象大小");
            }
            if (!metadata.size().equals(record.getTotalSize())) {
                throw invalid("上传对象大小与申报不一致");
            }
            if (metadata.size() > MAX_OBJECT_SIZE) {
                throw invalid("上传对象超过 5 TiB 限制");
            }
            if (StringUtils.isNotBlank(metadata.etag())) {
                etag = metadata.etag();
            }

            ensureParentDirectories(record.getOwnerId(), record.getLogicalPath(), mutations);
            String previousStatus = existing == null ? null : existing.getStatus();
            FileResource resource = saveResource(
                    existing,
                    record.getOwnerId(),
                    record.getLogicalPath(),
                    record.getObjectKey(),
                    FILE,
                    metadata.size(),
                    record.getContentType(),
                    etag);
            if (existing == null || DELETED.equalsIgnoreCase(previousStatus)) {
                mutations.add(new ResourceMutation(resource.getId(), previousStatus));
            }
            markUploadRecord(record, SUCCESS, null);
            FileResourceUploadCommitHooks.runAfterCommit(
                    () -> fileResourceMqNotifier.notifyUploaded(resource, record.getId()));
            return toVO(resource);
        } catch (Exception e) {
            if (!storageCompleted) {
                try {
                    storageProvider.abortMultipartUpload(
                            record.getObjectKey(), record.getMultipartUploadId());
                } catch (Exception abortError) {
                    log.warn("Failed to abort incomplete file resource upload, recordId={}",
                            record.getId(), abortError);
                }
            }
            cleanupFailedUpload(newObjectKeys, mutations);
            String error = StringUtils.defaultIfBlank(e.getMessage(), "MinIO 不可用");
            markFailedUploadRecord(record, error);
            if (e instanceof ServiceException serviceException) {
                throw serviceException;
            }
            log.error("Failed to complete file resource multipart upload, recordId={}", record.getId(), e);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR, "文件上传失败: " + error);
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void abortMultipartUpload(Long uploadRecordId) {
        lockMultipartUploadOwner(currentUserId());
        FileUploadRecord record = requireOwnedUploadRecordForUpdate(uploadRecordId);
        if (!UPLOADING.equalsIgnoreCase(record.getStatus())) {
            return;
        }
        try {
            if (StringUtils.isNotBlank(record.getMultipartUploadId())) {
                storageProvider.abortMultipartUpload(
                        record.getObjectKey(), record.getMultipartUploadId());
            }
        } catch (Exception e) {
            log.warn("Failed to abort file resource multipart upload, recordId={}", record.getId(), e);
        } finally {
            markFailedUploadRecord(record, "用户取消了上传");
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        FileResource resource = requireActiveResource(id);
        requireUserWritablePath(resource.getLogicalPath());
        List<FileResource> targets = fileResourceDao.queryActiveByOwnerId(resource.getOwnerId()).stream()
                .filter(candidate -> DIRECTORY.equalsIgnoreCase(resource.getResourceType())
                        ? FileResourcePathUtils.isSameOrDescendant(
                                candidate.getLogicalPath(), resource.getLogicalPath())
                        : candidate.getId().equals(resource.getId()))
                .toList();
        if (targets.stream().anyMatch(candidate -> isReferenced(candidate.getId()))) {
            throw invalid("文件资源仍被任务引用，不能删除");
        }

        if (DIRECTORY.equalsIgnoreCase(resource.getResourceType())) {
            storageProvider.deletePrefix(resource.getObjectKey());
        } else {
            storageProvider.delete(resource.getObjectKey());
        }
        Date now = new Date();
        for (FileResource target : targets) {
            target.setStatus(DELETED);
            target.setUpdateTime(now);
            fileResourceDao.updateById(target);
        }
    }

    @Override
    public void download(Long id, OutputStream output) throws IOException {
        if (output == null) {
            throw invalid("output");
        }
        FileResource resource = requireActiveResource(id);
        if (!FILE.equalsIgnoreCase(resource.getResourceType())) {
            throw invalid("只能下载文件资源");
        }
        try {
            storageProvider.download(resource.getObjectKey(), output);
        } catch (ServiceException e) {
            throw e;
        } catch (IOException e) {
            log.error("Download file resource failed, resourceId={}", id, e);
            throw e;
        } catch (Exception e) {
            log.error("Download file resource failed, resourceId={}", id, e);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR, "文件下载失败: " + e.getMessage());
        }
    }

    @Override
    public void previewAsPdf(Long id, OutputStream output) throws IOException {
        if (output == null) {
            throw invalid("output");
        }
        FileResource resource = requireActiveResource(id);
        if (!FILE.equalsIgnoreCase(resource.getResourceType())) {
            throw invalid("只能预览文件资源");
        }
        if (!wordPdfConverter.supports(resource.getName())) {
            throw invalid("仅支持将 doc/docx 转换为 PDF 预览");
        }
        try {
            StorageObjectMetadata metadata = storageProvider.head(resource.getObjectKey());
            if (metadata == null || metadata.size() == null) {
                throw new IllegalStateException("无法读取文件大小");
            }
            if (metadata.size() > MAX_WORD_PREVIEW_BYTES) {
                throw invalid("Word 预览文件不能超过 " + (MAX_WORD_PREVIEW_BYTES / 1024 / 1024) + " MB");
            }
            ByteArrayOutputStream source = new ByteArrayOutputStream(
                    Math.max(0, Math.min(metadata.size().intValue(), MAX_WORD_PREVIEW_BYTES)));
            storageProvider.download(resource.getObjectKey(), source);
            wordPdfConverter.convert(resource.getName(), source.toByteArray(), output);
        } catch (ServiceException e) {
            throw e;
        } catch (IllegalArgumentException e) {
            throw invalid(StringUtils.defaultIfBlank(e.getMessage(), "Word 预览失败"));
        } catch (IOException e) {
            log.error("Preview word resource as PDF failed, resourceId={}", id, e);
            throw e;
        } catch (Exception e) {
            log.error("Preview word resource as PDF failed, resourceId={}", id, e);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR,
                    "Word 转 PDF 预览失败: " + StringUtils.defaultIfBlank(e.getMessage(), "文件格式不正确"));
        }
    }

    @Override
    public Map<String, Object> preview(Long id, FileResourcePreviewDTO request) {
        FileResource resource = requireActiveResource(id);
        if (!FILE.equalsIgnoreCase(resource.getResourceType())) {
            throw invalid("只能预览文件资源");
        }

        FileResourcePreviewDTO options = request == null
                ? new FileResourcePreviewDTO() : request;
        String format = resolvePreviewFormat(resource, options.getFileFormatType());
        int limit = options.getLimit() == null
                ? DEFAULT_PREVIEW_ROWS
                : Math.min(Math.max(options.getLimit(), 1), MAX_PREVIEW_ROWS);
        StorageObjectMetadata metadata;
        try {
            metadata = storageProvider.head(resource.getObjectKey());
            if (metadata == null || metadata.size() == null) {
                throw new IllegalStateException("无法读取文件大小");
            }
            if (metadata.size() > MAX_PREVIEW_BYTES) {
                throw invalid("预览文件不能超过 " + (MAX_PREVIEW_BYTES / 1024 / 1024) + " MB");
            }

            ByteArrayOutputStream output = new ByteArrayOutputStream(
                    Math.max(0, Math.min(metadata.size().intValue(), MAX_PREVIEW_BYTES)));
            storageProvider.download(resource.getObjectKey(), output);
            byte[] bytes = output.toByteArray();
            PreviewData data = switch (format) {
                case "csv" -> previewDelimited(
                        new String(bytes, resolveCharset(options.getEncoding())),
                        decodeDelimiter(options.getFieldDelimiter(), ','), limit);
                case "text" -> previewText(
                        new String(bytes, resolveCharset(options.getEncoding())), limit);
                case "json" -> previewJson(bytes, resolveCharset(options.getEncoding()), limit);
                case "excel" -> previewExcel(bytes, options.getSheetName(), limit);
                default -> throw invalid("不支持的预览格式: " + format);
            };

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("format", format);
            result.put("columns", data.columns());
            result.put("rows", data.rows());
            result.put("truncated", data.truncated());
            return result;
        } catch (ServiceException e) {
            throw e;
        } catch (IOException e) {
            log.error("Preview file resource failed, resourceId={}", id, e);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR, "文件预览失败: " + e.getMessage());
        } catch (Exception e) {
            log.error("Preview file resource failed, resourceId={}", id, e);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR,
                    "文件预览失败: " + StringUtils.defaultIfBlank(e.getMessage(), "文件格式不正确"));
        }
    }

    @Override
    public DuckDbCatalogVO inspectDuckDb(Long id) {
        FileResource resource = requireDuckDbFile(id);
        try {
            return duckDbCatalogReader.inspect(resource);
        } catch (Exception error) {
            log.warn("Read DuckDB catalog failed, resourceId={}", id, error);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR,
                    "无法读取 DuckDB 数据库，请确认文件完整且格式有效");
        }
    }

    @Override
    public DuckDbPreviewVO previewDuckDb(Long id, DuckDbPreviewRequest request) {
        FileResource resource = requireDuckDbFile(id);
        try {
            return duckDbCatalogReader.preview(resource, request);
        } catch (IllegalArgumentException error) {
            throw invalid(error.getMessage());
        } catch (Exception error) {
            log.warn("Preview DuckDB file resource failed, resourceId={}", id, error);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR,
                    "DuckDB 查询失败: " + StringUtils.defaultIfBlank(
                            DuckDbCatalogReader.scrubTemporaryPath(error.getMessage()), "请检查读取配置"));
        }
    }

    @Override
    public DuckDbCatalogVO inspectSqlite(Long id) {
        FileResource resource = requireSqliteFile(id);
        try {
            DuckDbCatalogVO catalog = duckDbCatalogReader.inspectSqlite(resource);
            log.debug("Read SQLite catalog, resourceId={}", id);
            return catalog;
        } catch (Exception error) {
            log.warn("Read SQLite catalog failed, resourceId={}", id, error);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR,
                    "无法读取 SQLite 数据库，请确认文件格式有效且 Web API 可加载 sqlite_scanner 扩展");
        }
    }

    @Override
    public DuckDbPreviewVO previewSqlite(Long id, DuckDbPreviewRequest request) {
        FileResource resource = requireSqliteFile(id);
        try {
            DuckDbPreviewVO preview = duckDbCatalogReader.previewSqlite(resource, request);
            log.debug("Preview SQLite file resource, resourceId={}", id);
            return preview;
        } catch (IllegalArgumentException error) {
            throw invalid(error.getMessage());
        } catch (Exception error) {
            log.warn("Preview SQLite file resource failed, resourceId={}", id, error);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR,
                    "SQLite 查询失败: " + StringUtils.defaultIfBlank(
                            DuckDbCatalogReader.scrubTemporaryPath(error.getMessage()), "请检查读取配置"));
        }
    }

    private FileResource requireDuckDbFile(Long id) {
        FileResource resource = requireActiveResource(id);
        if (!FILE.equalsIgnoreCase(resource.getResourceType())) {
            throw invalid("只能读取 DuckDB 文件资源");
        }
        String name = StringUtils.defaultString(resource.getName()).toLowerCase(Locale.ROOT);
        if (!name.endsWith(".db") && !name.endsWith(".duckdb")) {
            throw invalid("DuckDB 元数据读取只支持 .db 和 .duckdb 文件");
        }
        return resource;
    }

    private FileResource requireSqliteFile(Long id) {
        FileResource resource = requireActiveResource(id);
        if (!FILE.equalsIgnoreCase(resource.getResourceType())) {
            throw invalid("只能读取 SQLite 文件资源");
        }
        String name = StringUtils.defaultString(resource.getName()).toLowerCase(Locale.ROOT);
        if (!name.endsWith(".db") && !name.endsWith(".sqlite") && !name.endsWith(".sqlite3")) {
            throw invalid("SQLite 元数据读取只支持 .db、.sqlite 和 .sqlite3 文件");
        }
        return resource;
    }

    @Override
    public PaginationResult<FileUploadRecordVO> pageUploadRecords(
            FileResourceUploadRecordQueryDTO query) {
        FileResourceUploadRecordQueryDTO normalized = query == null
                ? new FileResourceUploadRecordQueryDTO() : query;
        IPage<FileUploadRecord> page = fileUploadRecordDao.queryPage(currentUserId(), normalized);
        return PaginationResult.buildSuc(
                page.getRecords().stream().map(this::toVO).toList(), page);
    }

    /**
     * Resolves only active files visible to the authenticated owner.  The
     * storage HEAD check catches metadata rows whose backing object disappeared.
     */
    @Override
    public FileResourceReference resolve(Long resourceId) {
        FileResource resource = requireActiveResource(resourceId);
        if (!FILE.equalsIgnoreCase(resource.getResourceType())) {
            throw invalid("资源不是文件");
        }
        try {
            StorageObjectMetadata metadata = storageProvider.head(resource.getObjectKey());
            if (metadata == null) {
                throw new IllegalStateException("对象不存在");
            }
            return storageProvider.executionReference(resource.getObjectKey());
        } catch (ServiceException e) {
            throw e;
        } catch (Exception e) {
            log.error("Resolve file resource failed, resourceId={}", resourceId, e);
            throw new ServiceException(Status.DATASOURCE_METADATA_ERROR,
                    "文件资源对象不存在或不可访问: " + StringUtils.defaultIfBlank(e.getMessage(), "unknown"));
        }
    }

    private List<UploadItem> normalizeUploadItems(
            String targetPath, MultipartFile[] files, String[] relativePaths) {
        if (files == null || files.length == 0) {
            throw invalid("files");
        }
        if (files.length > MAX_FILES_PER_REQUEST) {
            throw invalid("单次上传文件数量不能超过 " + MAX_FILES_PER_REQUEST);
        }
        List<UploadItem> items = new ArrayList<>();
        Set<String> paths = new HashSet<>();
        for (int index = 0; index < files.length; index++) {
            MultipartFile file = files[index];
            if (file == null) {
                continue;
            }
            String requestedPath = relativePaths != null && index < relativePaths.length
                    ? relativePaths[index] : file.getOriginalFilename();
            String relativePath = FileResourcePathUtils.normalizeRelativePath(requestedPath);
            String logicalPath = FileResourcePathUtils.join(targetPath, relativePath);
            if (!paths.add(logicalPath)) {
                throw invalid("上传文件路径重复: " + logicalPath);
            }
            items.add(new UploadItem(file, logicalPath));
        }
        if (items.isEmpty()) {
            throw invalid("至少选择一个文件");
        }
        return items;
    }

    private FileUploadRecord requireOwnedMultipartUpload(Long uploadRecordId) {
        FileUploadRecord record = requireOwnedUploadRecordForUpdate(uploadRecordId);
        expireIfStaleMultipartUpload(record);
        if (!UPLOADING.equalsIgnoreCase(record.getStatus())
                || StringUtils.isBlank(record.getMultipartUploadId())
                || StringUtils.isBlank(record.getObjectKey())
                || StringUtils.isBlank(record.getLogicalPath())
                || record.getTotalSize() == null
                || record.getPartSize() == null) {
            throw invalid("分片上传会话已结束或不存在");
        }
        return record;
    }

    private FileUploadRecord requireOwnedUploadRecord(Long uploadRecordId) {
        if (uploadRecordId == null || uploadRecordId <= 0) {
            throw invalid("上传会话不存在");
        }
        Integer ownerId = currentUserId();
        FileUploadRecord record = fileUploadRecordDao.queryById(uploadRecordId);
        if (record == null || ownerId == null || !ownerId.equals(record.getOwnerId())) {
            throw invalid("上传会话不存在");
        }
        return record;
    }

    private FileUploadRecord requireOwnedUploadRecordForUpdate(Long uploadRecordId) {
        if (uploadRecordId == null || uploadRecordId <= 0) {
            throw invalid("上传会话不存在");
        }
        Integer ownerId = currentUserId();
        FileUploadRecord record = fileUploadRecordDao.queryByIdForUpdate(uploadRecordId);
        if (record == null || ownerId == null || !ownerId.equals(record.getOwnerId())) {
            throw invalid("上传会话不存在");
        }
        return record;
    }

    private void lockMultipartUploadOwner(Integer ownerId) {
        if (ownerId == null || userMapper.selectIdForUpdate(ownerId) == null) {
            throw invalid("当前用户不存在");
        }
    }

    private void validateMultipartUploadPath(
            Integer ownerId, String logicalPath, Long currentUploadRecordId) {
        requireUserWritablePath(logicalPath);
        FileResource existing = fileResourceDao.queryByOwnerAndLogicalPath(ownerId, logicalPath);
        if (isActive(existing)) {
            throw invalid("文件资源已存在: " + logicalPath);
        }
        if (hasConflictingActiveDescendant(ownerId, logicalPath)) {
            throw invalid("路径下已有文件资源: " + logicalPath);
        }
        if (hasInProgressMultipartUpload(ownerId, logicalPath, currentUploadRecordId)) {
            throw invalid("该路径或其上下级路径有文件正在上传: " + logicalPath);
        }

        String parent = FileResourcePathUtils.parent(logicalPath);
        while (!"/".equals(parent)) {
            FileResource parentResource = fileResourceDao.queryByOwnerAndLogicalPath(ownerId, parent);
            if (isActive(parentResource) && FILE.equalsIgnoreCase(parentResource.getResourceType())) {
                throw invalid("文件路径与已有文件冲突: " + parent);
            }
            parent = FileResourcePathUtils.parent(parent);
        }
    }

    private boolean hasConflictingActiveDescendant(Integer ownerId, String logicalPath) {
        return fileResourceDao.queryActiveByOwnerId(ownerId).stream()
                .anyMatch(candidate -> candidate.getLogicalPath() != null
                        && !logicalPath.equals(candidate.getLogicalPath())
                        && FileResourcePathUtils.isSameOrDescendant(
                                candidate.getLogicalPath(), logicalPath));
    }

    private boolean hasInProgressMultipartUpload(
            Integer ownerId, String logicalPath, Long currentUploadRecordId) {
        LambdaQueryWrapper<FileUploadRecord> query = new LambdaQueryWrapper<FileUploadRecord>()
                .eq(MyBatisColumn.getter(FileUploadRecord::getOwnerId), ownerId)
                .eq(MyBatisColumn.getter(FileUploadRecord::getStatus), UPLOADING)
                .isNotNull(MyBatisColumn.getter(FileUploadRecord::getLogicalPath));
        if (currentUploadRecordId != null) {
            query.ne(MyBatisColumn.getter(FileUploadRecord::getId), currentUploadRecordId);
        }
        for (FileUploadRecord candidate : fileUploadRecordDao.selectList(query)) {
            if (!UPLOADING.equalsIgnoreCase(candidate.getStatus())) {
                continue;
            }
            if (isMultipartSessionExpired(candidate)) {
                candidate = fileUploadRecordDao.queryByIdForUpdate(candidate.getId());
                if (candidate == null || !UPLOADING.equalsIgnoreCase(candidate.getStatus())) {
                    continue;
                }
            }
            if (expireIfStaleMultipartUpload(candidate)) {
                continue;
            }
            String candidatePath = candidate.getLogicalPath();
            if (StringUtils.isBlank(candidatePath)) {
                continue;
            }
            if (FileResourcePathUtils.isSameOrDescendant(candidatePath, logicalPath)
                    || FileResourcePathUtils.isSameOrDescendant(logicalPath, candidatePath)) {
                return true;
            }
        }
        return false;
    }

    private boolean isMultipartSessionExpired(FileUploadRecord record) {
        if (record == null || !UPLOADING.equalsIgnoreCase(record.getStatus())) {
            return false;
        }
        Date basis = record.getUpdateTime() != null ? record.getUpdateTime() : record.getCreateTime();
        if (basis == null) {
            return false;
        }
        return System.currentTimeMillis() - basis.getTime() > MULTIPART_UPLOAD_SESSION_TTL_MILLIS;
    }

    /**
     * Lazily fails expired UPLOADING sessions so they stop blocking paths.
     *
     * @return true when the record was expired and marked failed
     */
    private boolean expireIfStaleMultipartUpload(FileUploadRecord record) {
        if (!isMultipartSessionExpired(record)) {
            return false;
        }
        try {
            if (StringUtils.isNotBlank(record.getMultipartUploadId())
                    && StringUtils.isNotBlank(record.getObjectKey())) {
                storageProvider.abortMultipartUpload(
                        record.getObjectKey(), record.getMultipartUploadId());
            }
        } catch (Exception e) {
            log.warn("Failed to abort expired multipart upload, recordId={}", record.getId(), e);
        }
        markFailedUploadRecord(record, "上传会话已过期");
        record.setStatus(FAILED);
        return true;
    }

    private long multipartPartSize(long size) {
        long sizeForMaxPartCount = (size - 1) / MAX_MULTIPART_PARTS + 1;
        return Math.max(DEFAULT_MULTIPART_PART_SIZE, sizeForMaxPartCount);
    }

    private int multipartPartCount(Long size, Long partSize) {
        if (size == null || size <= 0 || partSize == null || partSize <= 0) {
            throw invalid("分片上传参数无效");
        }
        return Math.toIntExact((size - 1) / partSize + 1);
    }

    private void validateUploadItems(Integer ownerId, List<UploadItem> items, String ancestorBoundary) {
        Set<String> filePaths = new HashSet<>();
        for (UploadItem item : items) {
            if (item == null || item.file() == null || item.logicalPath() == null) {
                throw invalid("上传文件条目无效");
            }
            filePaths.add(item.logicalPath());
        }
        for (UploadItem item : items) {
            FileResource existing = fileResourceDao.queryByOwnerAndLogicalPath(ownerId, item.logicalPath());
            if (isActive(existing)) {
                throw invalid("文件资源已存在: " + item.logicalPath());
            }
            String parent = FileResourcePathUtils.parent(item.logicalPath());
            while (!"/".equals(parent)) {
                if (filePaths.contains(parent)) {
                    throw invalid("文件路径与目录冲突: " + parent);
                }
                FileResource parentResource = fileResourceDao.queryByOwnerAndLogicalPath(ownerId, parent);
                if (isActive(parentResource) && FILE.equalsIgnoreCase(parentResource.getResourceType())) {
                    throw invalid("文件路径与已有文件冲突: " + parent);
                }
                if (parent.equals(ancestorBoundary)) {
                    break;
                }
                parent = FileResourcePathUtils.parent(parent);
            }
        }
    }

    private long totalSize(List<UploadItem> items) {
        long total = 0L;
        try {
            for (UploadItem item : items) {
                total = Math.addExact(total, Math.max(item.file().getSize(), 0L));
            }
            return total;
        } catch (ArithmeticException e) {
            throw invalid("上传文件总大小过大");
        }
    }

    private void ensureParentDirectories(
            Integer ownerId, String path, List<ResourceMutation> mutations) {
        String parent = FileResourcePathUtils.parent(path);
        List<String> parents = new ArrayList<>();
        while (!"/".equals(parent)) {
            parents.add(parent);
            parent = FileResourcePathUtils.parent(parent);
        }
        java.util.Collections.reverse(parents);
        for (String directory : parents) {
            FileResource existing = fileResourceDao.queryByOwnerAndLogicalPath(ownerId, directory);
            if (isActive(existing)) {
                if (FILE.equalsIgnoreCase(existing.getResourceType())) {
                    throw invalid("目录路径已被文件占用: " + directory);
                }
                continue;
            }
            String previousStatus = existing == null ? null : existing.getStatus();
            String objectKey = storageProvider.objectKey(directory);
            try {
                storageProvider.createDirectory(objectKey);
                FileResource saved = saveResource(
                        existing,
                        ownerId,
                        directory,
                        objectKey,
                        DIRECTORY,
                        0L,
                        "application/x-directory",
                        null);
                mutations.add(new ResourceMutation(saved.getId(),
                        previousStatus));
            } catch (DuplicateKeyException duplicate) {
                // Directory uploads can issue one request per file.  Another
                // request may have created this shared parent after our
                // initial lookup; treat that committed directory as success.
                FileResource concurrent = fileResourceDao.queryByOwnerAndLogicalPath(
                        ownerId, directory);
                if (!isActive(concurrent)
                        || !DIRECTORY.equalsIgnoreCase(concurrent.getResourceType())) {
                    throw duplicate;
                }
            }
        }
    }

    private FileResource saveResource(
            FileResource existing,
            Integer ownerId,
            String logicalPath,
            String objectKey,
            String resourceType,
            Long size,
            String contentType,
            String etag) {
        FileResource resource = existing == null ? new FileResource() : existing;
        if (existing == null) {
            resource.initInsert();
            resource.setOwnerId(ownerId);
        }
        resource.setProviderType(storageProvider.providerType());
        resource.setBucket(storageProvider.bucket());
        resource.setObjectKey(objectKey);
        resource.setLogicalPath(logicalPath);
        resource.setLogicalPathHash(hash(logicalPath));
        resource.setName(FileResourcePathUtils.name(logicalPath));
        resource.setResourceType(resourceType);
        resource.setSize(size == null ? 0L : size);
        resource.setContentType(contentType);
        resource.setEtag(etag);
        resource.setStatus(READY);
        resource.setUpdateTime(new Date());
        if (existing == null) {
            fileResourceDao.insert(resource);
        } else {
            fileResourceDao.updateById(resource);
        }
        return resource;
    }

    private FileResource requireActiveResource(Long id) {
        if (id == null || id <= 0) {
            throw invalid("id");
        }
        FileResource resource = fileResourceDao.queryById(id);
        if (resource == null || !currentUserId().equals(resource.getOwnerId())
                || !READY.equalsIgnoreCase(resource.getStatus())) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "文件资源不存在");
        }
        return resource;
    }

    private boolean isActive(FileResource resource) {
        return resource != null && READY.equalsIgnoreCase(resource.getStatus());
    }

    private boolean isReferenced(Long resourceId) {
        return referenceCheckers != null
                && referenceCheckers.orderedStream().anyMatch(checker -> checker.isReferenced(resourceId));
    }

    private boolean isDirectChild(String logicalPath, String parentPath) {
        if (logicalPath == null || parentPath == null) {
            return false;
        }
        String normalized = FileResourcePathUtils.normalizePath(logicalPath);
        if (normalized.equals(parentPath)) {
            return false;
        }
        String remainder = "/".equals(parentPath)
                ? normalized.substring(1)
                : normalized.startsWith(parentPath + "/")
                ? normalized.substring(parentPath.length() + 1) : "";
        return !remainder.isBlank() && !remainder.contains("/");
    }

    private void cleanupFailedUpload(
            List<String> newObjectKeys, List<ResourceMutation> mutations) {
        for (String objectKey : newObjectKeys) {
            try {
                storageProvider.delete(objectKey);
            } catch (Exception cleanupError) {
                log.warn("Failed to clean up file resource object, objectKey={}", objectKey, cleanupError);
            }
        }
        for (int index = mutations.size() - 1; index >= 0; index--) {
            ResourceMutation mutation = mutations.get(index);
            FileResource resource = fileResourceDao.queryById(mutation.resourceId());
            if (resource == null) {
                continue;
            }
            resource.setStatus(StringUtils.defaultIfBlank(mutation.previousStatus(), DELETED));
            resource.setUpdateTime(new Date());
            try {
                fileResourceDao.updateById(resource);
            } catch (Exception cleanupError) {
                log.warn("Failed to roll back file resource metadata, resourceId={}",
                        mutation.resourceId(), cleanupError);
            }
        }
    }

    private void markUploadRecord(FileUploadRecord record, String status, String errorMessage) {
        record.setStatus(status);
        record.setErrorMessage(truncate(errorMessage));
        Date finishedAt = new Date();
        applyUploadTiming(record, finishedAt);
        try {
            if (fileUploadRecordDao.updateById(record)) {
                log.info("Completed file resource upload, recordId={}, fileCount={}, sizeBytes={}, durationMs={}",
                        record.getId(), record.getTotalFiles(), record.getTotalSize(), record.getDurationMs());
            } else {
                log.warn("File resource upload record was not updated, recordId={}", record.getId());
            }
        } catch (Exception e) {
            log.warn("Failed to update file resource upload record, recordId={}", record.getId(), e);
        }
    }

    private void markFailedUploadRecord(FileUploadRecord record, String errorMessage) {
        if (record == null || record.getId() == null) {
            return;
        }
        String truncatedError = truncate(errorMessage);
        Date finishedAt = new Date();
        Date startedAt = resolveUploadStartedAt(record);
        Long durationMs = elapsedUploadMillis(startedAt, finishedAt);
        Runnable persist = () -> persistFailedUploadRecord(
                record.getId(), truncatedError, startedAt, finishedAt, durationMs);
        if (TransactionSynchronizationManager.isActualTransactionActive()
                && TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    persist.run();
                }
            });
            return;
        }
        persist.run();
    }

    private void persistFailedUploadRecord(
            Long uploadRecordId,
            String errorMessage,
            Date startedAt,
            Date finishedAt,
            Long durationMs) {
        try {
            fileUploadRecordPersistenceService.markFailed(
                    uploadRecordId, errorMessage, startedAt, finishedAt, durationMs);
        } catch (Exception e) {
            log.warn("Failed to persist failed file resource upload record, recordId={}",
                    uploadRecordId, e);
        }
    }

    private void applyUploadTiming(FileUploadRecord record, Date finishedAt) {
        Date startedAt = resolveUploadStartedAt(record);
        record.setStartedAt(startedAt);
        record.setFinishedAt(finishedAt);
        record.setDurationMs(elapsedUploadMillis(startedAt, finishedAt));
        record.setFinishTime(finishedAt);
        record.setUpdateTime(finishedAt);
    }

    private Date resolveUploadStartedAt(FileUploadRecord record) {
        return record.getStartedAt() == null ? record.getCreateTime() : record.getStartedAt();
    }

    private Long elapsedUploadMillis(Date startedAt, Date finishedAt) {
        return startedAt == null || finishedAt == null
                ? null : Math.max(0L, finishedAt.getTime() - startedAt.getTime());
    }

    private String contentType(String contentType) {
        return StringUtils.defaultIfBlank(contentType, DEFAULT_CONTENT_TYPE);
    }

    private String resolvePreviewFormat(FileResource resource, String requestedFormat) {
        String value = StringUtils.trimToEmpty(requestedFormat).toLowerCase(Locale.ROOT);
        if (value.isBlank()) {
            String name = StringUtils.defaultString(resource.getName()).toLowerCase(Locale.ROOT);
            if (name.endsWith(".csv")) {
                value = "csv";
            } else if (name.endsWith(".xls") || name.endsWith(".xlsx")) {
                value = "excel";
            } else if (name.endsWith(".json")) {
                value = "json";
            } else if (name.endsWith(".txt") || name.endsWith(".text")) {
                value = "text";
            }
        }
        if (!Set.of("csv", "excel", "json", "text").contains(value)) {
            throw invalid("预览格式必须是 csv、excel、json 或 text");
        }
        return value;
    }

    private Charset resolveCharset(String encoding) {
        String value = StringUtils.defaultIfBlank(encoding, StandardCharsets.UTF_8.name());
        try {
            return Charset.forName(value.trim());
        } catch (Exception e) {
            throw invalid("文件编码不支持: " + value);
        }
    }

    private char decodeDelimiter(String delimiter, char fallback) {
        String value = StringUtils.defaultIfBlank(delimiter, String.valueOf(fallback));
        if ("\\t".equals(value)) {
            return '\t';
        }
        if ("\\001".equals(value)) {
            return 1;
        }
        return value.charAt(0);
    }

    private PreviewData previewDelimited(String content, char delimiter, int limit) {
        List<List<String>> records = parseDelimitedRecords(content, delimiter, limit + 2);
        if (records.isEmpty()) {
            return new PreviewData(List.of(), List.of(), false);
        }

        List<String> columns = uniqueColumns(records.get(0));
        List<List<String>> rows = records.subList(1, records.size());
        boolean truncated = rows.size() > limit;
        if (truncated) {
            rows = rows.subList(0, limit);
        }
        return new PreviewData(columns, mapRows(columns, rows), truncated);
    }

    private PreviewData previewText(String content, int limit) {
        String normalized = content.startsWith("\uFEFF") ? content.substring(1) : content;
        String[] rawLines = normalized.split("\\R", -1);
        List<String> lines = new ArrayList<>();
        for (String line : rawLines) {
            if (!line.isEmpty() || lines.size() < rawLines.length - 1) {
                lines.add(line);
            }
        }
        boolean truncated = lines.size() > limit;
        if (truncated) {
            lines = new ArrayList<>(lines.subList(0, limit));
        }
        List<Map<String, Object>> rows = lines.stream()
                .map(line -> Map.<String, Object>of("value", line))
                .toList();
        return new PreviewData(List.of("value"), rows, truncated);
    }

    private PreviewData previewJson(byte[] bytes, Charset charset, int limit) throws IOException {
        String content = new String(bytes, charset).trim();
        if (content.startsWith("\uFEFF")) {
            content = content.substring(1).trim();
        }
        ObjectMapper mapper = objectMapper == null ? new ObjectMapper() : objectMapper;
        List<JsonNode> values = new ArrayList<>();
        try {
            JsonNode root = mapper.readTree(content);
            if (root != null && root.isArray()) {
                root.elements().forEachRemaining(values::add);
            } else if (root != null) {
                values.add(root);
            }
        } catch (JsonProcessingException e) {
            // JSON files used for ingestion are commonly newline-delimited.
            // Fall back to one JSON value per non-empty line without accepting
            // arbitrary executable or object-storage-side transformations.
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                    new ByteArrayInputStream(bytes), charset))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    if (!line.isBlank()) {
                        values.add(mapper.readTree(line));
                    }
                }
            } catch (JsonProcessingException ndjsonError) {
                throw new IllegalArgumentException("JSON 文件格式不正确", ndjsonError);
            }
        }

        boolean truncated = values.size() > limit;
        List<JsonNode> selected = truncated ? values.subList(0, limit) : values;
        LinkedHashMap<String, String> columnTypes = new LinkedHashMap<>();
        for (JsonNode value : selected) {
            if (value != null && value.isObject()) {
                value.fieldNames().forEachRemaining(name -> {
                    if (columnTypes.size() < MAX_PREVIEW_COLUMNS) {
                        columnTypes.putIfAbsent(name, name);
                    }
                });
            } else if (columnTypes.isEmpty()) {
                columnTypes.put("value", "value");
            }
        }
        List<String> columns = new ArrayList<>(columnTypes.keySet());
        List<Map<String, Object>> rows = new ArrayList<>();
        for (JsonNode value : selected) {
            LinkedHashMap<String, Object> row = new LinkedHashMap<>();
            if (value != null && value.isObject()) {
                for (String column : columns) {
                    JsonNode item = value.get(column);
                    row.put(column, jsonValue(item));
                }
            } else {
                row.put("value", jsonValue(value));
            }
            rows.add(row);
        }
        return new PreviewData(columns, rows, truncated);
    }

    private PreviewData previewExcel(byte[] bytes, String sheetName, int limit) throws IOException {
        try (Workbook workbook = WorkbookFactory.create(new ByteArrayInputStream(bytes))) {
            Sheet sheet = StringUtils.isBlank(sheetName)
                    ? workbook.getSheetAt(0) : workbook.getSheet(sheetName.trim());
            if (sheet == null) {
                throw new IllegalArgumentException("Excel 工作表不存在: " + sheetName);
            }
            DataFormatter formatter = new DataFormatter();
            List<List<String>> records = new ArrayList<>();
            int rowLimit = limit + 2;
            for (Row row : sheet) {
                if (records.size() >= rowLimit) {
                    break;
                }
                int lastCell = Math.min(Math.max(row.getLastCellNum(), 0), MAX_PREVIEW_COLUMNS);
                List<String> values = new ArrayList<>();
                boolean nonBlank = false;
                for (int index = 0; index < lastCell; index++) {
                    Cell cell = row.getCell(index, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
                    String value = cell == null ? "" : formatter.formatCellValue(cell);
                    nonBlank |= !value.isBlank();
                    values.add(value);
                }
                if (nonBlank) {
                    records.add(values);
                }
            }
            if (records.isEmpty()) {
                return new PreviewData(List.of(), List.of(), false);
            }
            List<String> columns = uniqueColumns(records.get(0));
            List<List<String>> rows = records.subList(1, records.size());
            boolean truncated = rows.size() > limit;
            if (truncated) {
                rows = rows.subList(0, limit);
            }
            return new PreviewData(columns, mapRows(columns, rows), truncated);
        }
    }

    private List<List<String>> parseDelimitedRecords(String content, char delimiter, int maxRecords) {
        String normalized = content.startsWith("\uFEFF") ? content.substring(1) : content;
        List<List<String>> records = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder cell = new StringBuilder();
        boolean quoted = false;
        boolean hasValue = false;
        for (int index = 0; index < normalized.length(); index++) {
            char current = normalized.charAt(index);
            if (quoted) {
                if (current == '"') {
                    if (index + 1 < normalized.length() && normalized.charAt(index + 1) == '"') {
                        cell.append('"');
                        index++;
                    } else {
                        quoted = false;
                    }
                } else {
                    cell.append(current);
                }
                hasValue = true;
            } else if (current == '"' && cell.isEmpty()) {
                quoted = true;
                hasValue = true;
            } else if (current == delimiter) {
                row.add(cell.toString());
                cell.setLength(0);
                hasValue = true;
            } else if (current == '\n') {
                row.add(cell.toString());
                cell.setLength(0);
                if (hasValue || row.size() > 1) {
                    records.add(row);
                    if (records.size() >= maxRecords) {
                        return records;
                    }
                }
                row = new ArrayList<>();
                hasValue = false;
            } else if (current != '\r') {
                cell.append(current);
                hasValue = true;
            }
        }
        if (hasValue || !row.isEmpty() || !cell.isEmpty()) {
            row.add(cell.toString());
            records.add(row);
        }
        return records;
    }

    private List<String> uniqueColumns(List<String> rawColumns) {
        LinkedHashMap<String, Integer> seen = new LinkedHashMap<>();
        List<String> columns = new ArrayList<>();
        int count = Math.min(rawColumns.size(), MAX_PREVIEW_COLUMNS);
        for (int index = 0; index < count; index++) {
            String base = StringUtils.defaultIfBlank(rawColumns.get(index), "field_" + (index + 1));
            int occurrence = seen.merge(base, 1, (left, right) ->
                    (left == null ? 0 : left) + (right == null ? 0 : right));
            columns.add(occurrence == 1 ? base : base + "_" + occurrence);
        }
        return columns;
    }

    private List<Map<String, Object>> mapRows(List<String> columns, List<List<String>> rawRows) {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (List<String> rawRow : rawRows) {
            LinkedHashMap<String, Object> row = new LinkedHashMap<>();
            for (int index = 0; index < columns.size(); index++) {
                row.put(columns.get(index), index < rawRow.size() ? rawRow.get(index) : "");
            }
            rows.add(row);
        }
        return rows;
    }

    private Object jsonValue(JsonNode value) {
        if (value == null || value.isNull()) {
            return null;
        }
        return value.isValueNode() ? value.asText() : value.toString();
    }

    private String truncate(String message) {
        if (message == null || message.length() <= MAX_ERROR_LENGTH) {
            return message;
        }
        return message.substring(0, MAX_ERROR_LENGTH);
    }

    private String hash(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            return java.util.HexFormat.of().formatHex(digest).toLowerCase(Locale.ROOT);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    private FileResourceVO toVO(FileResource resource) {
        FileResourceVO vo = new FileResourceVO();
        vo.setId(resource.getId());
        vo.setOwnerId(resource.getOwnerId());
        vo.setProviderType(resource.getProviderType());
        vo.setBucket(resource.getBucket());
        vo.setObjectKey(resource.getObjectKey());
        vo.setLogicalPath(resource.getLogicalPath());
        vo.setName(resource.getName());
        vo.setResourceType(resource.getResourceType());
        vo.setSize(resource.getSize());
        vo.setContentType(resource.getContentType());
        vo.setEtag(resource.getEtag());
        vo.setStatus(resource.getStatus());
        vo.setCreateTime(resource.getCreateTime());
        vo.setUpdateTime(resource.getUpdateTime());
        return vo;
    }

    private FileUploadRecordVO toVO(FileUploadRecord record) {
        FileUploadRecordVO vo = new FileUploadRecordVO();
        vo.setId(record.getId());
        vo.setOwnerId(record.getOwnerId());
        vo.setProviderType(record.getProviderType());
        vo.setBucket(record.getBucket());
        vo.setTargetPath(record.getTargetPath());
        String logicalPath = record.getLogicalPath();
        vo.setFileName(StringUtils.isBlank(logicalPath)
                ? null : logicalPath.substring(logicalPath.lastIndexOf('/') + 1));
        vo.setTotalFiles(record.getTotalFiles());
        vo.setTotalSize(record.getTotalSize());
        vo.setStatus(record.getStatus());
        vo.setErrorMessage(record.getErrorMessage());
        vo.setCreateTime(record.getCreateTime());
        vo.setUpdateTime(record.getUpdateTime());
        Date startedAt = record.getStartedAt() == null ? record.getCreateTime() : record.getStartedAt();
        Date finishedAt = record.getFinishedAt() == null ? record.getFinishTime() : record.getFinishedAt();
        vo.setStartedAt(startedAt);
        vo.setFinishedAt(finishedAt);
        vo.setDurationMs(record.getDurationMs() == null
                ? elapsedUploadMillis(startedAt, finishedAt)
                : record.getDurationMs());
        vo.setFinishTime(record.getFinishTime());
        return vo;
    }

    private Integer currentUserId() {
        return currentUserProvider.getCurrentUserId();
    }

    private ServiceException invalid(String field) {
        return new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, field);
    }

    private void requireUserWritablePath(String path) {
        if (FileResourcePathUtils.isSystemManagedPath(path)) {
            throw invalid("不能修改系统管理的文件目录");
        }
    }

    private record UploadItem(MultipartFile file, String logicalPath) {
    }

    private record ResourceMutation(Long resourceId, String previousStatus) {
    }

    private record PreviewData(
            List<String> columns, List<Map<String, Object>> rows, boolean truncated) {
    }
}
