package org.apache.seatunnel.web.api.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.api.offlineimport.DatapackAttachmentService;
import org.apache.seatunnel.web.dao.entity.DatapackAttachment;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import java.nio.charset.StandardCharsets;
import java.util.List;

@RestController
@RequiredArgsConstructor
@Tag(name = "DATAPACK_ATTACHMENT_TAG")
@RequestMapping("/api/v1/datapack-attachments")
public class DatapackAttachmentController {
    private final DatapackAttachmentService attachments;

    @GetMapping
    @Operation(summary = "查询答卷附件")
    public Result<List<DatapackAttachmentService.View>> query(
            @RequestParam(name = "recordUuid", required = false) String recordUuid,
            @RequestParam(name = "formKey", required = false) String formKey,
            @RequestParam(name = "storageKey", required = false) String storageKey) {
        return Result.buildSuc(attachments.query(recordUuid, formKey, storageKey));
    }

    @GetMapping("/{id}/download")
    @Operation(summary = "按 ID 下载答卷附件")
    public ResponseEntity<StreamingResponseBody> downloadById(@PathVariable("id") Long id) {
        return response(attachments.findById(id));
    }

    @GetMapping("/download")
    @Operation(summary = "按附件路径下载答卷附件")
    public ResponseEntity<StreamingResponseBody> downloadByKey(@RequestParam("storageKey") String storageKey) {
        return response(attachments.findForDownload(storageKey));
    }

    private ResponseEntity<StreamingResponseBody> response(DatapackAttachment row) {
        if (row == null) {
            return ResponseEntity.notFound().build();
        }
        HttpHeaders headers = new HttpHeaders();
        headers.setContentDisposition(ContentDisposition.attachment()
                .filename(row.getFileName(), StandardCharsets.UTF_8).build());
        headers.setContentLength(row.getFileSize());
        headers.setContentType(row.getContentType() == null ? MediaType.APPLICATION_OCTET_STREAM
                : MediaType.parseMediaType(row.getContentType()));
        headers.set("X-Content-Type-Options", "nosniff");
        StreamingResponseBody body = output -> attachments.download(row, output);
        return ResponseEntity.ok().headers(headers).body(body);
    }
}
