package org.apache.seatunnel.web.api.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.api.lake.file.FileLakeService;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "FILE_LAKE_TAG")
@RequestMapping("/api/v1/lake/file-storage")
@RequiredArgsConstructor
public class FileLakeController {
    private final FileLakeService service;

    @GetMapping
    @Operation(summary = "读取文件数据湖配置")
    public Result<FileLakeService.View> get() {
        return Result.buildSuc(service.get());
    }

    @PostMapping("/connect-test")
    @Operation(summary = "测试文件数据湖连接")
    public Result<FileLakeService.View> test(@RequestBody FileLakeService.Request request) {
        return Result.buildSuc(service.test(request));
    }

    @PutMapping
    @Operation(summary = "保存文件数据湖配置和托管数据源")
    public Result<FileLakeService.View> save(@RequestBody FileLakeService.Request request) {
        return Result.buildSuc(service.save(request));
    }
}
