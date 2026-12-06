package org.apache.seatunnel.web.api.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.Parameters;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.api.exceptions.ApiException;
import org.apache.seatunnel.web.api.service.BatchJobDefinitionService;
import org.apache.seatunnel.web.common.enums.ReleaseState;
import org.apache.seatunnel.web.common.utils.CodeGenerateUtils;
import org.apache.seatunnel.web.spi.bean.dto.BatchJobDefinitionQueryDTO;
import org.apache.seatunnel.web.spi.bean.dto.batch.BatchGuideMultiJobSaveCommand;
import org.apache.seatunnel.web.spi.bean.dto.batch.BatchGuideSingleJobSaveCommand;
import org.apache.seatunnel.web.spi.bean.dto.batch.BatchGuideSingleIncrementalJobSaveCommand;
import org.apache.seatunnel.web.spi.bean.dto.batch.BatchFileSyncJobSaveCommand;
import org.apache.seatunnel.web.spi.bean.dto.batch.BatchScriptJobSaveCommand;
import org.apache.seatunnel.web.spi.bean.dto.command.JobDefinitionBatchCreateCommand;
import org.apache.seatunnel.web.spi.bean.entity.PaginationResult;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.apache.seatunnel.web.spi.bean.vo.BatchJobDefinitionVO;
import org.apache.seatunnel.web.spi.bean.vo.JobDefinitionBatchCreateResultVO;
import org.apache.seatunnel.web.spi.bean.vo.JobDefinitionEditDetailVO;
import org.apache.seatunnel.web.spi.bean.vo.JobDefinitionOverviewVO;
import org.apache.seatunnel.web.spi.bean.vo.JobDefinitionSaveResultVO;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import static org.apache.seatunnel.web.spi.enums.Status.DELETE_BATCH_JOB_DEFINITION_ERROR;
import static org.apache.seatunnel.web.spi.enums.Status.GET_BATCH_JOB_UNIQUE_ID_ERROR;
import static org.apache.seatunnel.web.spi.enums.Status.QUERY_BATCH_JOB_DEFINITION_ERROR;
import static org.apache.seatunnel.web.spi.enums.Status.SAVE_OR_UPDATE_BATCH_JOB_DEFINITION_ERROR;

@Slf4j
@RestController
@Validated
@Tag(name = "BATCH_JOB_DEFINITION_TAG")
@RequestMapping("/api/v1/job/batch-definition")
public class BatchJobDefinitionController {

    @Resource
    private BatchJobDefinitionService batchJobDefinitionService;

    /**
     * 保存或更新 SCRIPT 模式任务
     */
    @PostMapping("/script/saveOrUpdate")
    @Operation(summary = "saveOrUpdateScriptJobDefinition", description = "SAVE_OR_UPDATE_SCRIPT_JOB_DEFINITION_NOTES")
    @ApiException(SAVE_OR_UPDATE_BATCH_JOB_DEFINITION_ERROR)
    public Result<JobDefinitionSaveResultVO> saveScript(@RequestBody BatchScriptJobSaveCommand command) {
        return Result.buildSuc(batchJobDefinitionService.saveOrUpdate(command));
    }

    /**
     * 预览生成 SCRIPT 模式 HOCON 配置
     */
    @PostMapping("/script/build-config")
    @Operation(summary = "buildScriptJobHoconConfig", description = "BUILD_SCRIPT_JOB_HOCON_CONFIG_NOTES")
    @ApiException(QUERY_BATCH_JOB_DEFINITION_ERROR)
    public Result<String> buildScriptConfig(@RequestBody BatchScriptJobSaveCommand command) {
        return Result.buildSuc(batchJobDefinitionService.buildHoconConfig(command));
    }

    /**
     * 保存或更新 GUIDE_SINGLE 模式任务
     */
    @PostMapping("/guide-single/saveOrUpdate")
    @Operation(summary = "saveOrUpdateGuideSingleJobDefinition", description = "SAVE_OR_UPDATE_GUIDE_SINGLE_JOB_DEFINITION_NOTES")
    @ApiException(SAVE_OR_UPDATE_BATCH_JOB_DEFINITION_ERROR)
    public Result<JobDefinitionSaveResultVO> saveGuideSingle(@RequestBody BatchGuideSingleJobSaveCommand command) {
        return Result.buildSuc(batchJobDefinitionService.saveOrUpdate(command));
    }

    /**
     * 保存或更新单表增量任务。该入口使用独立模式，避免把全量任务
     * 的手工/普通调度语义误当成增量水位任务。
     */
    @PostMapping("/guide-single-incremental/saveOrUpdate")
    @Operation(summary = "saveOrUpdateGuideSingleIncrementalJobDefinition",
            description = "保存或更新单表增量任务")
    @ApiException(SAVE_OR_UPDATE_BATCH_JOB_DEFINITION_ERROR)
    public Result<JobDefinitionSaveResultVO> saveGuideSingleIncremental(
            @RequestBody BatchGuideSingleIncrementalJobSaveCommand command) {
        return Result.buildSuc(batchJobDefinitionService.saveOrUpdate(command));
    }

    @PostMapping("/file-sync/saveOrUpdate")
    @Operation(summary = "saveOrUpdateFileSyncJobDefinition",
            description = "保存或更新文件/对象存储同步任务")
    @ApiException(SAVE_OR_UPDATE_BATCH_JOB_DEFINITION_ERROR)
    public Result<JobDefinitionSaveResultVO> saveFileSync(@RequestBody BatchFileSyncJobSaveCommand command) {
        return Result.buildSuc(batchJobDefinitionService.saveOrUpdate(command));
    }

    /**
     * Create offline copies of selected batch job definitions.
     */
    @PostMapping("/batch-create")
    @Operation(summary = "batchCreateJobDefinitions", description = "批量复制创建批任务定义")
    @ApiException(SAVE_OR_UPDATE_BATCH_JOB_DEFINITION_ERROR)
    public Result<JobDefinitionBatchCreateResultVO> batchCreate(
            @RequestBody @Validated JobDefinitionBatchCreateCommand command) {
        return Result.buildSuc(batchJobDefinitionService.batchCreate(command));
    }

    @PostMapping("/file-sync/build-config")
    @Operation(summary = "buildFileSyncJobHoconConfig",
            description = "预览文件/对象存储同步 HOCON")
    @ApiException(QUERY_BATCH_JOB_DEFINITION_ERROR)
    public Result<String> buildFileSyncConfig(@RequestBody BatchFileSyncJobSaveCommand command) {
        return Result.buildSuc(batchJobDefinitionService.buildHoconConfig(command));
    }

    /**
     * 预览生成 GUIDE_SINGLE 模式 HOCON 配置
     */
    @PostMapping("/guide-single/build-config")
    @Operation(summary = "buildGuideSingleJobHoconConfig", description = "BUILD_GUIDE_SINGLE_JOB_HOCON_CONFIG_NOTES")
    @ApiException(QUERY_BATCH_JOB_DEFINITION_ERROR)
    public Result<String> buildGuideSingleConfig(@RequestBody BatchGuideSingleJobSaveCommand command) {
        return Result.buildSuc(batchJobDefinitionService.buildHoconConfig(command));
    }

    @PostMapping("/guide-single-incremental/build-config")
    @Operation(summary = "buildGuideSingleIncrementalJobHoconConfig",
            description = "预览单表增量 HOCON")
    @ApiException(QUERY_BATCH_JOB_DEFINITION_ERROR)
    public Result<String> buildGuideSingleIncrementalConfig(
            @RequestBody BatchGuideSingleIncrementalJobSaveCommand command) {
        return Result.buildSuc(batchJobDefinitionService.buildHoconConfig(command));
    }

    /**
     * 保存或更新 GUIDE_MULTI 模式任务
     */
    @PostMapping("/guide-multi/saveOrUpdate")
    @Operation(summary = "saveOrUpdateGuideMultiJobDefinition", description = "SAVE_OR_UPDATE_GUIDE_MULTI_JOB_DEFINITION_NOTES")
    @ApiException(SAVE_OR_UPDATE_BATCH_JOB_DEFINITION_ERROR)
    public Result<JobDefinitionSaveResultVO> saveGuideMulti(@RequestBody BatchGuideMultiJobSaveCommand command) {
        return Result.buildSuc(batchJobDefinitionService.saveOrUpdate(command));
    }

    /**
     * 预览生成 GUIDE_MULTI 模式 HOCON 配置
     */
    @PostMapping("/guide-multi/build-config")
    @Operation(summary = "buildGuideMultiJobHoconConfig", description = "BUILD_GUIDE_MULTI_JOB_HOCON_CONFIG_NOTES")
    @ApiException(QUERY_BATCH_JOB_DEFINITION_ERROR)
    public Result<String> buildGuideMultiConfig(@RequestBody BatchGuideMultiJobSaveCommand command) {
        return Result.buildSuc(batchJobDefinitionService.buildHoconConfig(command));
    }

    /**
     * 根据 ID 查询任务定义详情
     */
    @GetMapping("/{id}")
    @Operation(summary = "selectBatchJobDefinitionById", description = "SELECT_BATCH_JOB_DEFINITION_BY_ID_NOTES")
    @Parameters({
            @Parameter(name = "id", description = "BATCH_JOB_DEFINITION_ID", required = true)
    })
    @ApiException(QUERY_BATCH_JOB_DEFINITION_ERROR)
    public Result<BatchJobDefinitionVO> selectById(@PathVariable("id") Long id) {
        return Result.buildSuc(batchJobDefinitionService.selectById(id));
    }

    /**
     * 分页查询任务定义
     */
    @PostMapping("/page")
    @Operation(summary = "queryBatchJobDefinitionPaging", description = "QUERY_BATCH_JOB_DEFINITION_PAGING_NOTES")
    @ApiException(QUERY_BATCH_JOB_DEFINITION_ERROR)
    public PaginationResult<BatchJobDefinitionVO> paging(@RequestBody BatchJobDefinitionQueryDTO dto) {
        return batchJobDefinitionService.paging(dto);
    }

    /**
     * 删除任务定义
     */
    @DeleteMapping("/{id}")
    @Operation(summary = "deleteBatchJobDefinition", description = "DELETE_BATCH_JOB_DEFINITION_NOTES")
    @Parameters({
            @Parameter(name = "id", description = "BATCH_JOB_DEFINITION_ID", required = true)
    })
    @ApiException(DELETE_BATCH_JOB_DEFINITION_ERROR)
    public Result<Boolean> delete(@PathVariable("id") Long id) {
        return Result.buildSuc(batchJobDefinitionService.delete(id));
    }

    /**
     * 生成唯一 ID
     */
    @GetMapping("/get-unique-id")
    @Operation(summary = "getBatchJobUniqueId", description = "GET_BATCH_JOB_UNIQUE_ID_NOTES")
    @ApiException(GET_BATCH_JOB_UNIQUE_ID_ERROR)
    public Result<Long> getUniqueId() {
        return Result.buildSuc(CodeGenerateUtils.getInstance().genCode());
    }

    /**
     * 查询任务编辑详情
     */
    @GetMapping("/{id}/edit-detail")
    @Operation(summary = "查询任务编辑详情")
    @ApiException(QUERY_BATCH_JOB_DEFINITION_ERROR)
    public Result<JobDefinitionEditDetailVO> selectEditDetail(@PathVariable("id") Long id) {
        return Result.buildSuc(batchJobDefinitionService.selectEditDetail(id));
    }

    @GetMapping("/{id}/configuration")
    @Operation(summary = "查询批任务只读配置概览")
    @ApiException(QUERY_BATCH_JOB_DEFINITION_ERROR)
    public Result<JobDefinitionOverviewVO> configurationOverview(
            @PathVariable("id") Long id, @RequestParam(name = "includeHocon", defaultValue = "false") boolean includeHocon) {
        return Result.buildSuc(batchJobDefinitionService.configurationOverview(id, includeHocon));
    }

    @GetMapping("/{id}/config-detail")
    @Operation(summary = "查看单表批量任务配置")
    @ApiException(QUERY_BATCH_JOB_DEFINITION_ERROR)
    public Result<JobDefinitionEditDetailVO> selectSingleConfigDetail(@PathVariable("id") Long id) {
        return Result.buildSuc(batchJobDefinitionService.selectSingleConfigDetail(id));
    }

    /**
     * 上线任务定义
     */
    @PutMapping("/{id}/online")
    @Operation(summary = "onlineBatchJobDefinition", description = "上线批任务定义")
    @Parameters({
            @Parameter(name = "id", description = "BATCH_JOB_DEFINITION_ID", required = true)
    })
    @ApiException(SAVE_OR_UPDATE_BATCH_JOB_DEFINITION_ERROR)
    public Result<Boolean> online(@PathVariable("id") Long id) {
        return Result.buildSuc(batchJobDefinitionService.updateReleaseState(id, ReleaseState.ONLINE));
    }

    /**
     * 下线任务定义
     */
    @PutMapping("/{id}/offline")
    @Operation(summary = "offlineBatchJobDefinition", description = "下线批任务定义")
    @Parameters({
            @Parameter(name = "id", description = "BATCH_JOB_DEFINITION_ID", required = true)
    })
    @ApiException(SAVE_OR_UPDATE_BATCH_JOB_DEFINITION_ERROR)
    public Result<Boolean> offline(@PathVariable("id") Long id) {
        return Result.buildSuc(batchJobDefinitionService.updateReleaseState(id, ReleaseState.OFFLINE));
    }
}
