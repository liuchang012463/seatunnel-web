package org.apache.seatunnel.web.api.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import org.apache.seatunnel.web.api.log.JobLogErrorPage;
import org.apache.seatunnel.web.api.log.JobLogService;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.StringReader;
import jakarta.validation.Valid;
import org.apache.seatunnel.web.api.service.OfflineImportTaskService;
import org.apache.seatunnel.web.spi.bean.dto.OfflineImportTaskCreateDTO;
import org.apache.seatunnel.web.spi.bean.dto.OfflineImportTaskQueryDTO;
import org.apache.seatunnel.web.spi.bean.dto.OfflineDatapackInspectDTO;
import org.apache.seatunnel.web.spi.bean.dto.OfflineDatapackCsvInspectDTO;
import org.apache.seatunnel.web.spi.bean.dto.OfflineDatapackCsvBatchSelectDTO;
import org.apache.seatunnel.web.spi.bean.dto.OfflineDatapackCsvSelectDTO;
import org.apache.seatunnel.web.spi.bean.dto.OfflineImportExecuteDTO;
import org.apache.seatunnel.web.spi.bean.entity.PaginationResult;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.apache.seatunnel.web.spi.bean.vo.OfflineImportTaskVO;
import org.apache.seatunnel.web.spi.bean.vo.OfflineImportTaskRunVO;
import org.apache.seatunnel.web.spi.bean.vo.OfflineDatapackInspectVO;
import org.apache.seatunnel.web.spi.bean.vo.OfflineDatapackCsvInspectVO;
import org.apache.seatunnel.web.spi.bean.vo.OfflineDatapackCsvSelectVO;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** HTTP API for DMP/SQL offline import tasks. */
@RestController
@RequestMapping("/api/v1/offline-import-tasks")
@Tag(name = "OFFLINE_IMPORT_TASK_TAG")
public class OfflineImportTaskController {

    @Resource
    private OfflineImportTaskService offlineImportTaskService;

    @GetMapping("/page")
    @Operation(summary = "pageOfflineImportTasks", description = "分页查询 DMP/SQL 离线导入任务")
    public PaginationResult<OfflineImportTaskVO> page(@ModelAttribute OfflineImportTaskQueryDTO query) {
        return offlineImportTaskService.page(query);
    }

    @PostMapping
    @Operation(summary = "createOfflineImportTask", description = "创建 DMP/SQL 离线导入任务")
    public Result<OfflineImportTaskVO> create(@Valid @RequestBody OfflineImportTaskCreateDTO dto) {
        return Result.buildSuc(offlineImportTaskService.create(dto));
    }

    @GetMapping("/{id}")
    @Operation(summary = "getOfflineImportTask", description = "获取 DMP/SQL 离线导入任务详情")
    public Result<OfflineImportTaskVO> get(@PathVariable("id") Long id) {
        return Result.buildSuc(offlineImportTaskService.get(id));
    }

    @PutMapping("/{id}")
    @Operation(summary = "updateOfflineImportTask", description = "更新已下线 DMP/SQL 导入任务配置")
    public Result<OfflineImportTaskVO> update(
            @PathVariable("id") Long id, @Valid @RequestBody OfflineImportTaskCreateDTO dto) {
        return Result.buildSuc(offlineImportTaskService.update(id, dto));
    }

    @PutMapping("/{id}/online")
    @Operation(summary = "onlineOfflineImportTask", description = "上线 DMP/SQL 导入任务")
    public Result<Boolean> online(@PathVariable("id") Long id) {
        offlineImportTaskService.updateReleaseState(id, "ONLINE");
        return Result.buildSuc(true);
    }

    @PutMapping("/{id}/offline")
    @Operation(summary = "offlineOfflineImportTask", description = "下线 DMP/SQL 导入任务")
    public Result<Boolean> offline(@PathVariable("id") Long id) {
        offlineImportTaskService.updateReleaseState(id, "OFFLINE");
        return Result.buildSuc(true);
    }

    @Resource
    private JobLogService jobLogService;

    @GetMapping("/{id}/history/{runId}/log")
    @Operation(summary = "offlineImportTaskRunLog", description = "按需查询一次导入运行的留存日志")
    public Result<String> runLog(@PathVariable("id") Long id, @PathVariable("runId") Long runId) {
        return Result.buildSuc(offlineImportTaskService.runLog(id, runId));
    }

    @GetMapping("/{id}/history/{runId}/errors")
    @Operation(summary = "offlineImportTaskRunErrors", description = "按页查看导入报错日志")
    public Result<JobLogErrorPage> runErrors(@PathVariable("id") Long id, @PathVariable("runId") Long runId,
                                            @RequestParam(value = "page", required = false) Integer page) throws IOException {
        try (var reader = new BufferedReader(new StringReader(offlineImportTaskService.runLog(id, runId)))) {
            return Result.buildSuc(jobLogService.scanErrorPage(reader, page, null));
        }
    }

    @GetMapping("/{id}/history")
    @Operation(summary = "offlineImportTaskHistory", description = "查询 DMP/SQL 导入任务运行历史")
    public Result<List<OfflineImportTaskRunVO>> history(@PathVariable("id") Long id) {
        return Result.buildSuc(offlineImportTaskService.history(id));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "deleteOfflineImportTask", description = "删除 DMP/SQL 离线导入任务")
    public Result<Boolean> delete(@PathVariable("id") Long id) {
        offlineImportTaskService.delete(id);
        return Result.buildSuc(true);
    }

    @PostMapping("/datapack/inspect")
    @Operation(summary = "inspectOfflineDatapack", description = "验证加密离线数据包并读取表单字段清单")
    public Result<OfflineDatapackInspectVO> inspectDatapack(@Valid @RequestBody OfflineDatapackInspectDTO dto) {
        return Result.buildSuc(offlineImportTaskService.inspectDatapack(dto.getFileResourceId(), dto.getPassword()));
    }

    @PostMapping("/datapack/csv/inspect")
    @Operation(summary = "inspectOfflineDatapackCsv", description = "验证加密数据包并列出清单中的 CSV 文件名")
    public Result<OfflineDatapackCsvInspectVO> inspectDatapackCsv(
            @Valid @RequestBody OfflineDatapackCsvInspectDTO dto) {
        return Result.buildSuc(offlineImportTaskService.inspectDatapackCsv(
                dto.getFileResourceId(), dto.getPassword()));
    }

    @PostMapping("/datapack/csv/select")
    @Operation(summary = "selectOfflineDatapackCsv", description = "重新验证数据包并提取所选 CSV 到平台文件库")
    public Result<OfflineDatapackCsvSelectVO> selectDatapackCsv(
            @Valid @RequestBody OfflineDatapackCsvSelectDTO dto) {
        return Result.buildSuc(offlineImportTaskService.selectDatapackCsv(dto));
    }

    @PostMapping("/datapack/csv/select-batch")
    @Operation(summary = "selectOfflineDatapackCsvBatch", description = "校验同一个数据包并批量提取所选 CSV")
    public Result<List<OfflineDatapackCsvSelectVO>> selectDatapackCsvBatch(
            @Valid @RequestBody OfflineDatapackCsvBatchSelectDTO dto) {
        return Result.buildSuc(offlineImportTaskService.selectDatapackCsvBatch(dto));
    }

    @PostMapping("/{id}/execute")
    @Operation(summary = "executeOfflineImportTask", description = "执行 DMP/SQL 离线导入任务")
    public Result<Boolean> execute(
            @PathVariable("id") Long id,
            @RequestBody(required = false) OfflineImportExecuteDTO dto) {
        offlineImportTaskService.execute(id, dto == null ? null : dto.getPassword());
        return Result.buildSuc(true);
    }
}
