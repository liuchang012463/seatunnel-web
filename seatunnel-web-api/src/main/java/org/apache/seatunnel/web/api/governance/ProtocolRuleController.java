package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.metadata.IPage;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;

import java.util.List;

import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao.ReferenceType;
import org.apache.seatunnel.web.spi.bean.dto.governance.*;
import org.apache.seatunnel.web.spi.bean.vo.governance.*;

import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@Profile("mysql")
@RequestMapping("/api/v1/protocol-rules")
@RequiredArgsConstructor
public class ProtocolRuleController {

    private final CurrentUserProvider users;
    private final ProtocolRuleService rules;
    private final GovernanceReferences references;
    private final TaskProtocols taskProtocols;

    @GetMapping
    public Result<IPage<ProtocolRuleVO>> list(@Valid GovernancePageDTO query) {
        users.requireCurrentUser();
        return Result.buildSuc(rules.pageRules(query));
    }

    @GetMapping("/options")
    public Result<List<ProtocolRuleVO>> options(@RequestParam(value = "source", defaultValue = "") String source,
                                                @RequestParam(value = "target", defaultValue = "") String target) {
        users.requireCurrentUser();
        return Result.buildSuc(rules.options(codes(source), codes(target)));
    }

    @GetMapping("/version-options")
    public Result<List<ProtocolRuleVO>> versionOptions(@RequestParam("sourceProtocolId") Long sourceProtocolId,
                                                       @RequestParam("sourceVersion") String sourceVersion) {
        users.requireCurrentUser();
        return Result.buildSuc(rules.versionOptions(sourceProtocolId, sourceVersion));
    }

    @PostMapping("/script-options")
    public Result<ScriptRuleOptions> scriptOptions(@RequestBody ScriptRequest request) {
        users.requireCurrentUser();
        var chain = taskProtocols.inspectScript(request.hoconContent());
        return Result.buildSuc(new ScriptRuleOptions(chain.source(), chain.target(),
                rules.options(chain.source(), chain.target())));
    }

    @GetMapping("/{id}")
    public Result<ProtocolRuleVO> get(@PathVariable("id") Long id) {
        users.requireCurrentUser();
        return Result.buildSuc(rules.get(id));
    }

    @PostMapping("/preview")
    public Result<ProtocolConvertPreviewVO> preview(@Valid @RequestBody ProtocolConvertPreviewDTO request) {
        users.requireCurrentUser();
        return Result.buildSuc(rules.preview(request));
    }

    @PostMapping
    public Result<ProtocolRuleVO> create(@Valid @RequestBody ProtocolRuleUpsertDTO request) {
        return Result.buildSuc(rules.create(request, users.getCurrentUserId()));
    }

    @PutMapping("/{id}")
    public Result<ProtocolRuleVO> update(@PathVariable("id") Long id, @Valid @RequestBody ProtocolRuleUpsertDTO request) {
        return Result.buildSuc(rules.update(id, request, users.getCurrentUserId()));
    }

    @PostMapping("/{id}/copy")
    public Result<ProtocolRuleVO> copy(@PathVariable("id") Long id) {
        return Result.buildSuc(rules.copy(id, users.getCurrentUserId()));
    }

    @PostMapping("/{id}/publish")
    public Result<Void> publish(@PathVariable("id") Long id) {
        rules.publish(id, admin());
        return Result.buildSuc();
    }

    @PostMapping("/{id}/disable")
    public Result<Void> disable(@PathVariable("id") Long id) {
        rules.disable(id, admin());
        return Result.buildSuc();
    }

    @GetMapping("/{id}/references")
    public Result<List<GovernanceJobRefVO>> references(@PathVariable("id") Long id) {
        admin();
        return Result.buildSuc(references.list(ReferenceType.PROTOCOL_RULE, id));
    }

    @DeleteMapping("/{id}")
    public Result<Void> delete(@PathVariable("id") Long id) {
        rules.delete(id, admin());
        return Result.buildSuc();
    }

    private Integer admin() {
        GovernanceSupport.requireAdmin(users);
        return users.getCurrentUserId();
    }

    private static Set<String> codes(String input) {
        return Arrays.stream(input.split(",")).map(GovernanceSupport::upper)
                .filter(value -> !value.isBlank()).collect(Collectors.toSet());
    }

    public record ScriptRequest(String hoconContent) {
        @Override
        public String toString() {
            return "ScriptRequest";
        }
    }

    public record ScriptRuleOptions(Set<String> source, Set<String> target, List<ProtocolRuleVO> rules) {
    }
}
