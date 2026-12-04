package org.apache.seatunnel.web.api.governance;

import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.dao.entity.EdgeAgentConfigEntity;
import org.apache.seatunnel.web.dao.entity.EdgeAgentPackageEntity;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

@RestController
@Profile("mysql")
@RequestMapping("/api/v1/edge-access")
@RequiredArgsConstructor
public class EdgeAccessController {
    private final EdgeAgentConfigService configs;
    private final EdgeAgentPackageService packages;
    private final CurrentUserProvider users;
    @GetMapping("/configs") public Result<List<EdgeAgentConfigEntity>> list() { return Result.buildSuc(configs.list()); }
    @PostMapping("/configs") public Result<EdgeAgentConfigEntity> create(@RequestBody EdgeAgentConfigEntity input) { return Result.buildSuc(configs.save(null,input)); }
    @PutMapping("/configs/{id}") public Result<EdgeAgentConfigEntity> update(@PathVariable("id") Long id,@RequestBody EdgeAgentConfigEntity input) { return Result.buildSuc(configs.save(id,input)); }
    @PostMapping("/configs/{id}/copy") public Result<EdgeAgentConfigEntity> copy(@PathVariable("id") Long id) { return Result.buildSuc(configs.copy(id)); }
    @DeleteMapping("/configs/{id}") public Result<Void> delete(@PathVariable("id") Long id) { configs.delete(id); return Result.buildSuc(); }
    @PostMapping("/preview") public Result<String> preview(@RequestBody EdgeAgentConfigEntity input) { return Result.buildSuc(configs.preview(input)); }
    @GetMapping("/configs/{id}/preview") public Result<String> preview(@PathVariable("id") Long id) { return Result.buildSuc(configs.preview(id)); }
    @GetMapping("/configs/{id}/connection") public Result<CloudEdgeTaskService.ConnectionObservation> connection(@PathVariable("id") Long id) {
        return Result.buildSuc(configs.observeConnection(id));
    }
    @GetMapping("/configs/{id}/agent-yaml") public void yaml(@PathVariable("id") Long id,HttpServletResponse response) throws IOException {
        String yaml=configs.download(id); attachment(response,"agent.yaml","application/yaml;charset=UTF-8");
        response.getOutputStream().write(yaml.getBytes(StandardCharsets.UTF_8));
    }
    @GetMapping("/configs/{id}/bundle") public void bundle(@PathVariable("id") Long id,HttpServletResponse response) throws IOException {
        String yaml=configs.download(id); var hosted=packages.current();
        if(hosted==null) { throw GovernanceSupport.invalid("请先上传 Edge Agent 部署包"); }
        attachment(response,"edge-agent-"+id+".tar.gz","application/gzip");
        packages.bundle(hosted,yaml,response.getOutputStream());
    }
    @GetMapping("/package") public Result<EdgeAgentPackageEntity> current() { users.requireCurrentUser(); return Result.buildSuc(packages.current()); }
    @PostMapping("/package") public Result<EdgeAgentPackageEntity> upload(@RequestParam("file") MultipartFile file,
            @RequestParam(value="version",defaultValue="3.0.0") String version) throws IOException {
        GovernanceSupport.requireAdmin(users); return Result.buildSuc(packages.upload(file,version,users.getCurrentUserId()));
    }
    @GetMapping("/package/download") public void download(HttpServletResponse response) throws IOException {
        users.requireCurrentUser(); var hosted=packages.current();
        if(hosted==null) { throw GovernanceSupport.invalid("请先上传 Edge Agent 部署包"); }
        attachment(response,hosted.getFileName(),"application/octet-stream"); packages.download(hosted,response.getOutputStream());
    }
    private static void attachment(HttpServletResponse response,String name,String type) {
        response.setContentType(type); response.setHeader("Cache-Control","no-store");
        response.setHeader("Content-Disposition","attachment; filename=\""+name+"\"");
    }
}
