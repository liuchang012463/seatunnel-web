package org.apache.seatunnel.web.api.governance;

import org.apache.seatunnel.web.api.log.JobLogErrorPage;
import org.apache.seatunnel.web.api.log.JobLogFileReader;

import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.dao.entity.CloudEdgeTaskEntity;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;
import java.util.List;

@RestController
@Profile("mysql")
@RequestMapping("/api/v1/cloud-edge/tasks")
@RequiredArgsConstructor
public class CloudEdgeTaskController {
    private final CloudEdgeTaskService tasks;
    private final CurrentUserProvider users;
    @GetMapping public Result<List<CloudEdgeTaskEntity>> list(
            @RequestParam(value="keyword",required=false) String keyword,
            @RequestParam(value="status",required=false) String status) { return Result.buildSuc(tasks.list(keyword,status)); }
    @GetMapping("/recommend-port") public Result<Integer> recommend(@RequestParam("clientId") Long clientId) { return Result.buildSuc(tasks.recommendPort(clientId)); }
    @GetMapping("/clusters/{id}") public Result<java.util.Map<String,String>> cluster(@PathVariable("id") Long id) { return Result.buildSuc(tasks.clusterInfo(id)); }
    @GetMapping("/{id}") public Result<CloudEdgeTaskEntity> get(@PathVariable("id") Long id) {
        users.requireCurrentUser(); var task = tasks.get(id); tasks.owner(task.getCreateUserId()); return Result.buildSuc(task);
    }
    @PostMapping public Result<CloudEdgeTaskEntity> create(@RequestBody CloudEdgeTaskEntity input) { return Result.buildSuc(tasks.save(null,input)); }
    @PutMapping("/{id}") public Result<CloudEdgeTaskEntity> update(@PathVariable("id") Long id,@RequestBody CloudEdgeTaskEntity input) { return Result.buildSuc(tasks.save(id,input)); }
    @PostMapping("/{id}/start") public Result<CloudEdgeTaskEntity> start(@PathVariable("id") Long id) { return Result.buildSuc(tasks.start(id)); }
    @PostMapping("/{id}/stop") public Result<CloudEdgeTaskEntity> stop(@PathVariable("id") Long id) { return Result.buildSuc(tasks.stop(id)); }
    @GetMapping("/{id}/hocon") public Result<String> hocon(@PathVariable("id") Long id) { return Result.buildSuc(tasks.preview(id)); }
    @PostMapping("/hocon") public Result<String> previewNew(@RequestBody CloudEdgeTaskEntity input) { return Result.buildSuc(tasks.previewDraft(null,input)); }
    @PostMapping("/{id}/hocon") public Result<String> previewEdit(@PathVariable("id") Long id,@RequestBody CloudEdgeTaskEntity input) { return Result.buildSuc(tasks.previewDraft(id,input)); }
    @GetMapping("/{id}/logs") public Result<String> logs(@PathVariable("id") Long id) throws java.io.IOException {
        return Result.buildSuc(tasks.logPage(id, null, null).content());
    }
    @GetMapping("/{id}/logs/tail") public Result<JobLogFileReader.Page> logPage(
            @PathVariable("id") Long id, @RequestParam(value = "afterCursor", required = false) Long afterCursor,
            @RequestParam(value = "beforeCursor", required = false) Long beforeCursor) throws java.io.IOException {
        return Result.buildSuc(tasks.logPage(id, afterCursor, beforeCursor));
    }
    @GetMapping("/{id}/logs/errors") public Result<JobLogErrorPage> errors(
            @PathVariable("id") Long id, @RequestParam(value = "page", required = false) Integer page) throws java.io.IOException {
        return Result.buildSuc(tasks.errors(id, page));
    }
    @GetMapping("/{id}/metrics") public Result<org.apache.seatunnel.web.api.metrics.streaming.model.StreamingParsedJobMetrics> metrics(@PathVariable("id") Long id) {
        return Result.buildSuc(tasks.metrics(id));
    }
    @DeleteMapping("/{id}") public Result<Void> delete(@PathVariable("id") Long id) { users.requireCurrentUser(); tasks.delete(id); return Result.buildSuc(); }
}
