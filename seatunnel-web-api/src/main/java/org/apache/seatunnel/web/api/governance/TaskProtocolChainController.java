package org.apache.seatunnel.web.api.governance;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;

/** 只计算当前脚本的协议链，不保存脚本或凭据。 */
@RestController
@Profile("mysql")
@RequestMapping("/api/v1/task-protocol-chain")
@RequiredArgsConstructor
public class TaskProtocolChainController {
    private final CurrentUserProvider users;
    private final TaskProtocols protocols;
    public record Script(@Size(max = 262144) String hoconContent) {}
    @PostMapping public Result<TaskProtocols.Chain> inspect(@Valid @RequestBody Script script) {
        users.requireCurrentUser(); return Result.buildSuc(protocols.inspectScript(script.hoconContent()));
    }
}
