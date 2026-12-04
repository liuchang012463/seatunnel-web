package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.metadata.IPage;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.apache.seatunnel.web.spi.bean.dto.governance.GovernancePageDTO;
import org.apache.seatunnel.web.spi.bean.vo.governance.*;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;
import java.util.List;

@RestController
@Profile("mysql")
@RequestMapping("/api/v1/protocols")
@RequiredArgsConstructor
public class ProtocolController {
    private final CurrentUserProvider users;
    private final ProtocolService protocols;
    @GetMapping public Result<IPage<ProtocolVO>> list(@Valid GovernancePageDTO query) {
        users.requireCurrentUser(); return Result.buildSuc(protocols.pageProtocols(query));
    }
    @GetMapping("/options") public Result<List<ProtocolVO>> options() {
        users.requireCurrentUser(); return Result.buildSuc(protocols.options());
    }
    @GetMapping(value="/options", params="summary=true") public Result<ProtocolService.Catalog> catalog() {
        users.requireCurrentUser(); return Result.buildSuc(protocols.catalog());
    }
    @GetMapping("/matrix") public Result<List<ProtocolMatrixCellVO>> matrix(
            @RequestParam(value="runtime", defaultValue="BATCH") String runtime,
            @RequestParam(value="allTargets", defaultValue="true") boolean allTargets) {
        users.requireCurrentUser(); return Result.buildSuc(protocols.matrix(runtime, allTargets));
    }
    @GetMapping("/{id}") public Result<ProtocolVO> get(@PathVariable("id") Long id) {
        users.requireCurrentUser(); return Result.buildSuc(protocols.get(id));
    }
    @GetMapping("/{id}/params") public Result<ProtocolService.Document> params(@PathVariable("id") Long id,
            @RequestParam("direction") String direction) {
        users.requireCurrentUser(); return Result.buildSuc(protocols.params(id, direction));
    }
    @GetMapping("/components/{code}/params")
    public Result<ProtocolService.Document> componentParams(@PathVariable("code") String code) {
        users.requireCurrentUser();
        return Result.buildSuc(ProtocolComponentManuals.params(code));
    }
}
