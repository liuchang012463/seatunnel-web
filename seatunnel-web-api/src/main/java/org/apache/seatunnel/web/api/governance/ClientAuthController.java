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
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;

@RestController
@Profile("mysql")
@RequestMapping("/api/v1/security/client-auth")
@RequiredArgsConstructor
public class ClientAuthController {

    private final CurrentUserProvider users;
    private final ClientAuthService clients;
    private final GovernanceReferences references;

    @GetMapping
    public Result<IPage<ClientAuthVO>> page(@Valid GovernancePageDTO query) {
        users.requireCurrentUser();
        return Result.buildSuc(clients.pageClients(query));
    }

    @GetMapping("/options")
    public Result<List<ClientAuthVO>> options() {
        users.requireCurrentUser();
        return Result.buildSuc(clients.options());
    }

    @GetMapping("/{id}")
    public Result<ClientAuthVO> get(@PathVariable("id") Long id) {
        users.requireCurrentUser();
        return Result.buildSuc(clients.get(id));
    }

    @GetMapping("/{id}/token")
    public ResponseEntity<Result<ClientAuthService.RevealedToken>> token(@PathVariable("id") Long id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Result.buildSuc(clients.revealToken(id, admin())));
    }

    @PostMapping
    public ResponseEntity<Result<ClientAuthIssuedVO>> create(@Valid @RequestBody ClientAuthUpsertDTO request) {
        return issued(clients.create(request, admin()));
    }

    @PutMapping("/{id}")
    public Result<ClientAuthVO> update(@PathVariable("id") Long id, @Valid @RequestBody ClientAuthUpsertDTO request) {
        return Result.buildSuc(clients.update(id, request, admin()));
    }

    @PutMapping("/{id}/authorized")
    public Result<ClientAuthVO> authorize(
            @PathVariable("id") Long id, @RequestParam("authorized") boolean authorized) {
        return Result.buildSuc(clients.authorize(id, authorized, admin()));
    }

    @PostMapping("/{id}/reset")
    public ResponseEntity<Result<ClientAuthIssuedVO>> reset(@PathVariable("id") Long id) {
        return issued(clients.reset(id, admin()));
    }

    @PostMapping("/{id}/verify-test")
    public Result<ClientAuthVerifyVO> verify(@PathVariable("id") Long id, @Valid @RequestBody ClientAuthVerifyDTO request) {
        return Result.buildSuc(clients.verifyTest(id, request, admin()));
    }

    @GetMapping("/{id}/references")
    public Result<List<GovernanceJobRefVO>> references(@PathVariable("id") Long id) {
        users.requireCurrentUser();
        return Result.buildSuc(references.list(ReferenceType.CLIENT_AUTH, id));
    }

    @GetMapping("/{id}/config")
    public Result<java.util.Map<String, String>> config(@PathVariable("id") Long id) {
        users.requireCurrentUser();
        var client = clients.get(id);
        return Result.buildSuc(EdgeAgentYamlRenderer.fragments(client.defaultPort(), client.encryptionKeyId() != null));
    }

    @DeleteMapping("/{id}")
    public Result<Void> delete(@PathVariable("id") Long id) {
        clients.delete(id, admin());
        return Result.buildSuc();
    }

    private static ResponseEntity<Result<ClientAuthIssuedVO>> issued(ClientAuthIssuedVO result) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Result.buildSuc(result));
    }

    private Integer admin() {
        GovernanceSupport.requireAdmin(users);
        return users.getCurrentUserId();
    }
}
