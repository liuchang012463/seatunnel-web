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

@RestController
@Profile("mysql")
@RequestMapping("/api/v1/security/keys")
@RequiredArgsConstructor
public class SecurityKeyController {

    private final CurrentUserProvider users;
    private final SecurityKeyService keys;
    private final GovernanceReferences references;

    @GetMapping
    public Result<IPage<SecurityKeyVO>> page(@Valid GovernancePageDTO query) {
        admin();
        return Result.buildSuc(keys.pageKeys(query));
    }

    @GetMapping("/options")
    public Result<List<SecurityKeyVO>> options() {
        users.requireCurrentUser();
        return Result.buildSuc(keys.options());
    }

    @GetMapping("/{id}")
    public Result<SecurityKeyVO> get(@PathVariable("id") Long id) {
        admin();
        return Result.buildSuc(keys.get(id));
    }

    @PostMapping
    public Result<SecurityKeyVO> create(@Valid @RequestBody SecurityKeyUpsertDTO request) {
        return Result.buildSuc(keys.create(request, admin()));
    }

    @PutMapping("/{id}")
    public Result<SecurityKeyVO> update(@PathVariable("id") Long id, @Valid @RequestBody SecurityKeyUpsertDTO request) {
        return Result.buildSuc(keys.update(id, request, admin()));
    }

    @PutMapping("/{id}/enabled")
    public Result<SecurityKeyVO> enable(@PathVariable("id") Long id, @RequestParam("enabled") boolean enabled) {
        return Result.buildSuc(keys.setEnabled(id, enabled, admin()));
    }

    @PostMapping("/{id}/rotate")
    public Result<SecurityKeyVO> rotate(@PathVariable("id") Long id) {
        return Result.buildSuc(keys.rotate(id, admin()));
    }

    @PostMapping("/{id}/test")
    public Result<SecurityKeyTestVO> test(@PathVariable("id") Long id, @Valid @RequestBody SecurityKeyTestDTO request) {
        return Result.buildSuc(keys.test(id, request, admin()));
    }

    @GetMapping("/{id}/references")
    public Result<List<GovernanceJobRefVO>> references(@PathVariable("id") Long id) {
        admin();
        return Result.buildSuc(references.list(ReferenceType.SECURITY_KEY, id));
    }

    @DeleteMapping("/{id}")
    public Result<Void> delete(@PathVariable("id") Long id) {
        keys.delete(id, admin());
        return Result.buildSuc();
    }

    private Integer admin() {
        GovernanceSupport.requireAdmin(users);
        return users.getCurrentUserId();
    }
}
