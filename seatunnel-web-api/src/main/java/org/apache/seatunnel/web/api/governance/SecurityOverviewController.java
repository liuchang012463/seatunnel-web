package org.apache.seatunnel.web.api.governance;

import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.spi.bean.entity.Result;
import org.springframework.context.annotation.Profile;
import org.apache.seatunnel.web.spi.bean.vo.governance.SecurityOverviewVO;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Profile("mysql")
@RequestMapping("/api/v1/security/overview")
@RequiredArgsConstructor
public class SecurityOverviewController {

    private final CurrentUserProvider users;
    private final SecurityOverviewService overview;

    @GetMapping
    public Result<SecurityOverviewVO> get() {
        GovernanceSupport.requireAdmin(users);
        return Result.buildSuc(overview.overview());
    }
}
