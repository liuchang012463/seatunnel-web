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
    @GetMapping(value={"/configs/{id}/agent-yaml","/configs/{id}/bundle"},params="prepare=true")
    public Result<Boolean> prepareConfigDownload(@PathVariable("id") Long id,HttpServletResponse response,
            jakarta.servlet.http.HttpServletRequest request) {
        configs.checkDownload(id);
        if (request.getRequestURI().endsWith("/bundle")) { packages.requireReadable(requirePackage()); }
        response.setHeader("Cache-Control","no-store");
        return Result.buildSuc(true);
    }
    @GetMapping(value="/configs/{id}/agent-yaml",params="!prepare") public void yaml(@PathVariable("id") Long id,HttpServletResponse response) throws IOException {
        String yaml=configs.download(id); attachment(response,"agent.yaml","application/yaml;charset=UTF-8");
        byte[] bytes = yaml.getBytes(StandardCharsets.UTF_8);
        response.setContentLength(bytes.length); response.getOutputStream().write(bytes);
    }
    @GetMapping(value="/configs/{id}/bundle",params="!prepare") public void bundle(@PathVariable("id") Long id,HttpServletResponse response) throws IOException {
        String yaml=configs.download(id); var hosted=requirePackage();
        packages.requireReadable(hosted);
        attachment(response,"edge-agent-"+id+".tar.gz","application/gzip");
        packages.bundle(hosted,yaml,response.getOutputStream());
    }
    @GetMapping("/package") public Result<EdgeAgentPackageEntity> current() { users.requireCurrentUser(); return Result.buildSuc(packages.current()); }
    @PostMapping("/package") public Result<EdgeAgentPackageEntity> upload(@RequestParam("file") MultipartFile file,
            @RequestParam(value="version",defaultValue="3.0.0") String version) throws IOException {
        GovernanceSupport.requireAdmin(users); return Result.buildSuc(packages.upload(file,version,users.getCurrentUserId()));
    }
    @GetMapping(value="/package/download",params="prepare=true")
    public Result<Boolean> prepareReleaseDownload(HttpServletResponse response) {
        users.requireCurrentUser(); packages.requireReadable(requirePackage());
        response.setHeader("Cache-Control","no-store");
        return Result.buildSuc(true);
    }
    @GetMapping(value="/package/download",params="!prepare") public void download(HttpServletResponse response) throws IOException {
        users.requireCurrentUser(); var hosted=requirePackage(); packages.requireReadable(hosted);
        attachment(response,hosted.getFileName(),"application/octet-stream");
        response.setContentLengthLong(hosted.getFileSize());
        packages.download(hosted,response.getOutputStream());
    }
    private EdgeAgentPackageEntity requirePackage() {
        var hosted=packages.current();
        if(hosted==null) { throw GovernanceSupport.invalid("请先在发行包管理中上传 Edge Agent 发行包"); }
        return hosted;
    }
    private static void attachment(HttpServletResponse response,String name,String type) {
        response.setContentType(type); response.setHeader("Cache-Control","no-store");
        response.setHeader("Content-Disposition","attachment; filename=\""+name+"\"");
    }
}
