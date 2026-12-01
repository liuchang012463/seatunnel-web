package org.apache.seatunnel.web.api.controller;

import io.swagger.v3.oas.annotations.Operation;
import org.apache.seatunnel.web.api.metadata.MetadataMarkdownExportService;
import org.apache.seatunnel.web.api.metadata.MetadataMarkdownExportService.Snapshot;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/data-exploration/markdown-exports")
public class MetadataMarkdownExportController {

    private final MetadataMarkdownExportService exports;
    private final CurrentUserProvider currentUser;

    public MetadataMarkdownExportController(MetadataMarkdownExportService exports, CurrentUserProvider currentUser) {
        this.exports = exports;
        this.currentUser = currentUser;
    }

    @PostMapping("/sources/{dataSourceId}")
    @ResponseStatus(HttpStatus.ACCEPTED)
    @Operation(summary = "Submit a service-level Markdown export")
    public Result<Snapshot> start(@PathVariable("dataSourceId") long dataSourceId) {
        if (dataSourceId <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "无效的数据源 ID。");
        }
        return Result.buildSuc(exports.start(currentUser.requireCurrentUser().getId(), dataSourceId));
    }

    @GetMapping("/{jobId}")
    @Operation(summary = "Read Markdown export progress")
    public Result<Snapshot> status(@PathVariable("jobId") UUID jobId) {
        return Result.buildSuc(exports.status(currentUser.requireCurrentUser().getId(), jobId));
    }

    @GetMapping("/{jobId}/download")
    @Operation(summary = "Download the generated Markdown ZIP")
    public ResponseEntity<InputStreamResource> download(@PathVariable("jobId") UUID jobId) throws IOException {
        var download = exports.download(currentUser.requireCurrentUser().getId(), jobId);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                        .filename(download.filename(), StandardCharsets.UTF_8).build().toString())
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .contentType(MediaType.parseMediaType("application/zip"))
                .contentLength(download.size())
                .body(download.body());
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Result<Void>> handleStatus(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(Result.buildFailure(error.getReason()));
    }
}
