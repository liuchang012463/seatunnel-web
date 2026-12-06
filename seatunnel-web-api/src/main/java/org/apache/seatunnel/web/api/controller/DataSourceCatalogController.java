package org.apache.seatunnel.web.api.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.Parameters;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.api.exceptions.ApiException;
import org.apache.seatunnel.web.api.service.DataSourceCatalogService;
import org.apache.seatunnel.web.api.service.FileFilterPreview;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.apache.seatunnel.web.common.QueryResult;
import org.apache.seatunnel.web.common.utils.FileFilterOptions.InvalidPatternException;
import org.apache.seatunnel.web.spi.bean.vo.ColumnOptionVO;
import org.apache.seatunnel.web.spi.bean.vo.OptionVO;
import org.apache.seatunnel.web.spi.bean.vo.FileEntryVO;
import org.apache.seatunnel.web.spi.bean.vo.FileBrowseVO;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

import static org.apache.seatunnel.web.spi.enums.Status.*;


@Slf4j
@RestController
@RequestMapping("/api/v1/data-source/catalog")
@Tag(name = "DATA_SOURCE_CATALOG_TAG")
public class DataSourceCatalogController {

    @Resource
    private DataSourceCatalogService dataSourceCatalogService;

    /**
     * List all tables from datasource.
     */
    @GetMapping("/list/{id}")
    @Operation(summary = "listTable", description = "LIST_DATASOURCE_TABLE_NOTES")
    @Parameters({
            @Parameter(name = "id", description = "DATA_SOURCE_ID", required = true)
    })
    @ApiException(DATASOURCE_CATALOG_TABLE_LIST_ERROR)
    public Result<List<OptionVO>> listTable(@PathVariable("id") Long id) {
        return Result.buildSuc(dataSourceCatalogService.listTable(id));
    }

    /** List every database exposed by a hierarchical JDBC catalog. */
    @GetMapping("/databases/{id}")
    @Operation(summary = "listDatabase", description = "LIST_DATASOURCE_DATABASE_NOTES")
    @ApiException(DATASOURCE_CATALOG_TABLE_LIST_ERROR)
    public Result<List<OptionVO>> listDatabase(@PathVariable("id") Long id) {
        return Result.buildSuc(dataSourceCatalogService.listDatabase(id));
    }

    /** List every schema exposed below one database. */
    @GetMapping("/schemas/{id}")
    @Operation(summary = "listSchema", description = "LIST_DATASOURCE_SCHEMA_NOTES")
    @ApiException(DATASOURCE_CATALOG_TABLE_LIST_ERROR)
    public Result<List<OptionVO>> listSchema(
            @PathVariable("id") Long id,
            @RequestParam("database") String databaseName) {
        return Result.buildSuc(dataSourceCatalogService.listSchema(id, databaseName));
    }

    /** List tables in one database exposed by a hierarchical JDBC catalog. */
    @GetMapping("/tables/{id}")
    @Operation(summary = "listTableByDatabase", description = "LIST_DATASOURCE_TABLE_NOTES")
    @ApiException(DATASOURCE_CATALOG_TABLE_LIST_ERROR)
    public Result<List<OptionVO>> listTableByDatabase(
            @PathVariable("id") Long id,
            @RequestParam("database") String databaseName,
            @RequestParam(value = "schema", required = false) String schemaName) {
        return Result.buildSuc(dataSourceCatalogService.listTable(id, databaseName, schemaName));
    }

    @GetMapping("/files/{id}")
    @Operation(summary = "listRemoteFiles",
            description = "List one level of a remote file directory or object-storage prefix")
    public Result<List<FileEntryVO>> listRemoteFiles(
            @PathVariable("id") Long id,
            @RequestParam(value = "path", required = false) String path) {
        return Result.buildSuc(dataSourceCatalogService.listFiles(id, path));
    }

    @GetMapping("/files/{id}/browse")
    @Operation(summary = "browseRemoteFiles", description = "Browse directories within a file datasource root")
    public Result<FileBrowseVO> browseRemoteFiles(
            @PathVariable("id") Long id, @RequestParam(value = "path", required = false) String path) {
        return Result.buildSuc(dataSourceCatalogService.browseFiles(id, path));
    }

    @PostMapping("/file-filter/check")
    @Operation(summary = "checkFileFilter", description = "Compile a file filter and try Java whole-string matching")
    public Result<FileFilterPreview.Preview> checkFileFilter(@RequestBody FileFilterCheck request) {
        try {
            String path = request.datasourceId() != null && request.path() != null && !request.path().isBlank()
                    ? dataSourceCatalogService.resolveFileBrowsePath(request.datasourceId(), request.path())
                    : request.path();
            return Result.buildSuc(FileFilterPreview.check(
                    request.config() == null ? Map.of() : request.config(), path, request.samples()));
        } catch (InvalidPatternException e) {
            return Result.buildSuc(new FileFilterPreview.Preview("", false, List.of(), null, e.getMessage(), null));
        } catch (IllegalArgumentException e) {
            return Result.buildSuc(new FileFilterPreview.Preview("", false, List.of(), e.getMessage(), null, null));
        }
    }

    public record FileFilterCheck(Long datasourceId, String path, Map<String, Object> config, List<String> samples) {}

    /**
     * List table references by match mode.
     */
    @GetMapping("/listByMatchMode/{id}")
    @Operation(summary = "listTableReference", description = "LIST_DATASOURCE_TABLE_REFERENCE_NOTES")
    @Parameters({
            @Parameter(name = "id", description = "DATA_SOURCE_ID", required = true),
            @Parameter(name = "matchMode", description = "MATCH_MODE"),
            @Parameter(name = "keyword", description = "KEYWORD")
    })
    @ApiException(DATASOURCE_CATALOG_TABLE_REFERENCE_ERROR)
    public Result<List<OptionVO>> listTableReference(
            @PathVariable("id") Long id,
            @RequestParam(value = "matchMode", required = false) String matchMode,
            @RequestParam(value = "keyword", required = false) String keyword) {

        return Result.buildSuc(
                dataSourceCatalogService.listTableReference(id, matchMode, keyword)
        );
    }

    /**
     * List columns of table.
     */
    @PostMapping("/column/{id}")
    @Operation(summary = "listColumn", description = "LIST_DATASOURCE_COLUMN_NOTES")
    @Parameters({
            @Parameter(name = "id", description = "DATA_SOURCE_ID", required = true)
    })
    @ApiException(DATASOURCE_CATALOG_COLUMN_LIST_ERROR)
    public Result<List<ColumnOptionVO>> listColumn(
            @PathVariable("id") Long id,
            @RequestBody Map<String, Object> requestBody) {

        return Result.buildSuc(
                dataSourceCatalogService.listColumn(id, requestBody)
        );
    }

    /**
     * Preview top 20 rows of data.
     */
    @PostMapping("/getTop20Data/{id}")
    @Operation(summary = "getTop20Data", description = "GET_TOP20_DATA_NOTES")
    @Parameters({
            @Parameter(name = "id", description = "DATA_SOURCE_ID", required = true)
    })
    @ApiException(DATASOURCE_CATALOG_PREVIEW_DATA_ERROR)
    public Result<QueryResult> getTop20Data(
            @PathVariable("id") Long id,
            @RequestBody Map<String, Object> requestBody) {

        return Result.buildSuc(
                dataSourceCatalogService.getTop20Data(id, requestBody)
        );
    }

    /**
     * Execute one HTTP Source request for interactive response/schema parsing.
     */
    @PostMapping("/parse-http/{id}")
    @Operation(summary = "parseHttpResponse", description = "Parse one HTTP Source response")
    @Parameters({
            @Parameter(name = "id", description = "DATA_SOURCE_ID", required = true)
    })
    @ApiException(DATASOURCE_CATALOG_PREVIEW_DATA_ERROR)
    public Result<Map<String, Object>> parseHttpResponse(
            @PathVariable("id") Long id,
            @RequestBody Map<String, Object> requestBody) {

        return Result.buildSuc(
                dataSourceCatalogService.parseHttpResponse(id, requestBody)
        );
    }

    /**
     * Count rows from table.
     */
    @PostMapping("/count/{id}")
    @Operation(summary = "count", description = "COUNT_DATASOURCE_TABLE_NOTES")
    @Parameters({
            @Parameter(name = "id", description = "DATA_SOURCE_ID", required = true)
    })
    @ApiException(DATASOURCE_CATALOG_COUNT_ERROR)
    public Result<Integer> count(
            @PathVariable("id") Long id,
            @RequestBody Map<String, Object> requestBody) {

        return Result.buildSuc(
                dataSourceCatalogService.count(id, requestBody)
        );
    }

    /**
     * Build SQL template.
     */
    @PostMapping("/sql-template/{id}")
    @Operation(summary = "buildSqlTemplate", description = "BUILD_SQL_TEMPLATE_NOTES")
    @Parameters({
            @Parameter(name = "id", description = "DATA_SOURCE_ID", required = true)
    })
    @ApiException(DATASOURCE_CATALOG_SQL_TEMPLATE_ERROR)
    public Result<String> buildSqlTemplate(
            @PathVariable("id") Long id,
            @RequestBody Map<String, Object> requestBody) {

        return Result.buildSuc(
                dataSourceCatalogService.buildSqlTemplate(id, requestBody)
        );
    }

    /**
     * Resolve SQL variables.
     */
    @PostMapping("/resolve-sql/{id}")
    @Operation(summary = "resolveSql", description = "RESOLVE_SQL_NOTES")
    @Parameters({
            @Parameter(name = "id", description = "DATA_SOURCE_ID", required = true)
    })
    @ApiException(DATASOURCE_CATALOG_RESOLVE_SQL_ERROR)
    public Result<String> resolveSql(
            @PathVariable("id") Long id,
            @RequestBody Map<String, Object> requestBody) {

        return Result.buildSuc(
                dataSourceCatalogService.resolveSql(id, requestBody)
        );
    }
}
