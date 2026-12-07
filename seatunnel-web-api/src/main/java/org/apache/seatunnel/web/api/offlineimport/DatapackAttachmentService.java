package org.apache.seatunnel.web.api.offlineimport;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.codec.digest.DigestUtils;
import org.apache.commons.lang3.StringUtils;
import org.apache.seatunnel.web.api.fileresource.storage.FileResourceStorageProvider;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.DatapackAttachment;
import org.apache.seatunnel.web.dao.mapper.DatapackAttachmentMapper;
import org.apache.seatunnel.web.spi.enums.Status;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.OutputStream;
import java.net.URLConnection;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Slf4j
@Service
@RequiredArgsConstructor
public class DatapackAttachmentService {
    public static final String SYSTEM_DIRECTORY = "/_system/datapack-attachments/";
    private static final String DEFAULT_TYPE = "application/octet-stream";

    private final DatapackAttachmentMapper attachments;
    private final FileResourceStorageProvider storage;
    private final CurrentUserProvider currentUser;

    public record View(Long id, String storageKey, String formKey, String recordUuid, String fieldId,
                       String fileName, long fileSize, String contentType, Date createTime) {
    }

    /** Bypass the user upload catalog and audit/MQ paths. Only the attachment index may expose these objects. */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Integer> saveSelected(DatapackPackageInspector.CsvPackage archive,
                                             Set<String> selectedForms, Long packageResourceId) throws IOException {
        var members = archive.attachmentsFor(selectedForms);
        if (members.isEmpty()) {
            return Map.of();
        }
        Integer userId = currentUser.getCurrentUserId();
        storage.ensureBucket();
        String bucket = storage.bucket();
        Map<String, Integer> counts = new HashMap<>();
        for (var member : members) {
            String objectKey = storage.objectKey(SYSTEM_DIRECTORY + member.storageKey());
            String type = StringUtils.defaultIfBlank(URLConnection.guessContentTypeFromName(member.fileName()), DEFAULT_TYPE);
            try (var input = archive.openAttachment(member)) {
                storage.upload(objectKey, input, member.size(), type);
            }

            DatapackAttachment row = new DatapackAttachment();
            row.initInsert();
            row.setStorageKey(member.storageKey());
            row.setStorageKeyHash(DigestUtils.sha256Hex(member.storageKey()));
            row.setFormKey(member.formKey());
            row.setRecordUuid(member.recordUuid());
            row.setFieldId(member.fieldId());
            row.setFileName(member.fileName());
            row.setFileSize(member.size());
            row.setContentType(type);
            row.setBucket(bucket);
            row.setObjectKey(objectKey);
            row.setPackageResourceId(packageResourceId);
            row.setCreateUserId(userId);
            attachments.upsert(row);
            counts.merge(member.formKey(), 1, Integer::sum);
        }
        log.info("Stored {} datapack attachments for {} forms, packageResourceId={}, userId={}",
                members.size(), counts.size(), packageResourceId, userId);
        return counts;
    }

    public List<View> query(String recordUuid, String formKey, String storageKey) {
        currentUser.requireCurrentUser();
        if (StringUtils.isNotBlank(storageKey)) {
            var row = findByStorageKey(storageKey);
            return row == null ? List.of() : List.of(view(row));
        }
        if (StringUtils.isBlank(recordUuid) || recordUuid.length() > 128
                || (formKey != null && formKey.length() > 128)) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "请提供有效的答卷 ID 或附件路径");
        }
        return attachments.selectList(new LambdaQueryWrapper<DatapackAttachment>()
                        .eq(DatapackAttachment::getRecordUuid, recordUuid)
                        .eq(StringUtils.isNotBlank(formKey), DatapackAttachment::getFormKey, formKey)
                        .orderByAsc(DatapackAttachment::getFieldId, DatapackAttachment::getId))
                .stream().map(DatapackAttachmentService::view).toList();
    }

    public DatapackAttachment findById(Long id) {
        currentUser.requireCurrentUser();
        return attachments.selectById(id);
    }

    public DatapackAttachment findForDownload(String storageKey) {
        currentUser.requireCurrentUser();
        return findByStorageKey(storageKey);
    }

    public void download(DatapackAttachment row, OutputStream output) throws IOException {
        // The provider serves only its configured platform bucket.
        if (!storage.bucket().equals(row.getBucket())) {
            throw new IOException("Datapack attachment is not in the configured platform bucket");
        }
        storage.download(row.getObjectKey(), output);
    }

    private DatapackAttachment findByStorageKey(String storageKey) {
        if (StringUtils.isBlank(storageKey) || storageKey.length() > 1024) {
            throw new ServiceException(Status.REQUEST_PARAMS_NOT_VALID_ERROR, "附件路径无效");
        }
        var row = attachments.selectOne(new LambdaQueryWrapper<DatapackAttachment>()
                .eq(DatapackAttachment::getStorageKeyHash, DigestUtils.sha256Hex(storageKey)));
        return row != null && storageKey.equals(row.getStorageKey()) ? row : null;
    }

    private static View view(DatapackAttachment row) {
        return new View(row.getId(), row.getStorageKey(), row.getFormKey(), row.getRecordUuid(), row.getFieldId(),
                row.getFileName(), row.getFileSize(), row.getContentType(), row.getCreateTime());
    }
}
