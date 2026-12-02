package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.metadata.IPage;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;

import java.util.List;

import org.apache.seatunnel.web.spi.bean.dto.governance.*;
import org.apache.seatunnel.web.spi.bean.vo.governance.*;

@RestController
@Profile("mysql")
@RequestMapping("/api/v1/protocols")
@RequiredArgsConstructor
public class ProtocolController {

    private final CurrentUserProvider users;
    private final ProtocolService protocols;
    private final ProtocolVersionService versions;
    private final SmartProtocolParseService smartParser;

    @GetMapping
    public Result<IPage<ProtocolVO>> list(@Valid GovernancePageDTO query) {
        users.requireCurrentUser();
        return Result.buildSuc(protocols.pageProtocols(query));
    }

    @GetMapping("/options")
    public Result<List<ProtocolVO>> options() {
        users.requireCurrentUser();
        return Result.buildSuc(protocols.options());
    }

    @GetMapping("/matrix")
    public Result<List<ProtocolMatrixCellVO>> matrix(
            @RequestParam(value = "runtime", defaultValue = "BATCH") String runtime,
            @RequestParam(value = "allTargets", defaultValue = "false") boolean allTargets) {
        users.requireCurrentUser();
        return Result.buildSuc(protocols.matrix(runtime, allTargets));
    }

    @GetMapping("/{id}")
    public Result<ProtocolVO> get(@PathVariable("id") Long id) {
        users.requireCurrentUser();
        return Result.buildSuc(protocols.get(id));
    }

    @PostMapping
    public Result<ProtocolVO> create(@Valid @RequestBody ProtocolUpsertDTO request) {
        return Result.buildSuc(protocols.create(request, admin()));
    }

    @PutMapping("/{id}")
    public Result<ProtocolVO> update(@PathVariable("id") Long id, @Valid @RequestBody ProtocolUpsertDTO request) {
        return Result.buildSuc(protocols.update(id, request, admin()));
    }

    @PutMapping("/{id}/enabled")
    public Result<Void> enabled(@PathVariable("id") Long id, @RequestParam("enabled") boolean enabled) {
        protocols.setEnabled(id, enabled, admin());
        return Result.buildSuc();
    }

    @DeleteMapping("/{id}")
    public Result<Void> delete(@PathVariable("id") Long id) {
        protocols.delete(id, admin());
        return Result.buildSuc();
    }

    @PostMapping("/smart-parse")
    public Result<SmartProtocolParseVO> parse(@Valid @RequestBody SmartProtocolParseDTO request) {
        users.requireCurrentUser();
        if (request.protocolId() != null) {
            protocols.find(request.protocolId(), false);
        }
        return Result.buildSuc(smartParser.describe(request));
    }

    @GetMapping("/{id}/versions")
    public Result<List<ProtocolVersionVO>> versions(@PathVariable("id") Long id) {
        users.requireCurrentUser();
        return Result.buildSuc(versions.list(id));
    }

    @PostMapping("/{id}/versions")
    public Result<ProtocolVersionVO> createVersion(
            @PathVariable("id") Long id, @Valid @RequestBody ProtocolVersionUpsertDTO request) {
        return Result.buildSuc(versions.create(id, request, admin()));
    }

    @PutMapping("/{id}/versions/{versionId}/default")
    public Result<Void> setDefault(@PathVariable("id") Long id, @PathVariable("versionId") Long versionId) {
        versions.setDefault(id, versionId, admin());
        return Result.buildSuc();
    }

    @PutMapping("/{id}/versions/{versionId}/deprecate")
    public Result<Void> deprecate(@PathVariable("id") Long id, @PathVariable("versionId") Long versionId) {
        versions.deprecate(id, versionId, admin());
        return Result.buildSuc();
    }

    @PostMapping("/{id}/versions/verify")
    public Result<ProtocolVersionVerifyVO> verify(
            @PathVariable("id") Long id, @Valid @RequestBody ProtocolVersionVerifyDTO request) {
        users.requireCurrentUser();
        return Result.buildSuc(versions.verify(id, request));
    }

    private Integer admin() {
        GovernanceSupport.requireAdmin(users);
        return users.getCurrentUserId();
    }
}
