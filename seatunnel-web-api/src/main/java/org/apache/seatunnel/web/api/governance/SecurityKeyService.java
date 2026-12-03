package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.dao.entity.ProtocolEntity;
import org.apache.seatunnel.web.dao.entity.SecurityKeyEntity;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao.ReferenceType;
import org.apache.seatunnel.web.dao.repository.ProtocolDao;
import org.apache.seatunnel.web.dao.repository.SecurityKeyDao;
import org.apache.seatunnel.web.spi.bean.dto.governance.GovernancePageDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.SecurityKeyTestDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.SecurityKeyUpsertDTO;
import org.apache.seatunnel.web.spi.bean.vo.governance.SecurityKeyTestVO;
import org.apache.seatunnel.web.spi.bean.vo.governance.SecurityKeyVO;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Date;
import java.util.List;
import java.util.UUID;

import static org.apache.seatunnel.web.api.governance.GovernanceSupport.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class SecurityKeyService {

    private final SecurityKeyDao keys;
    private final ProtocolDao protocols;
    private final GovernanceReferences references;
    private final GmCryptoService crypto;
    private final org.apache.seatunnel.web.dao.repository.ClientAuthDao clients;

    public IPage<SecurityKeyVO> pageKeys(GovernancePageDTO query) {
        String keyword = trim(query.getKeyword());
        String algorithm = trim(query.getAlgorithm());
        String status = trim(query.getStatus());
        Date now = new Date();
        var wrapper = new QueryWrapper<SecurityKeyEntity>()
                .and(keyword != null, clause -> clause.like("name", keyword).or().like("key_code", keyword))
                .eq(algorithm != null, "algorithm", algorithm)
                .eq("EXPIRED".equals(status) || "ENABLED".equals(status), "status", "ENABLED")
                .eq("DISABLED".equals(status), "status", "DISABLED");
        if ("EXPIRED".equals(status)) {
            wrapper.le("expire_time", now);
        } else if ("ENABLED".equals(status)) {
            wrapper.and(clause -> clause.isNull("expire_time").or().gt("expire_time", now));
        }
        return convert(keys.selectPage(page(query), wrapper.orderByDesc("id")), row -> view(row, true));
    }

    public List<SecurityKeyVO> options() {
        return keys.selectList(new QueryWrapper<SecurityKeyEntity>()
                        .eq("status", "ENABLED")
                        .and(clause -> clause.isNull("expire_time").or().gt("expire_time", new Date()))
                        .orderByDesc("id"))
                .stream().filter(row -> java.util.Set.of("SM2", "SM3", "HMAC-SM3", "SM4", "AES-256-GCM").contains(row.getAlgorithm()))
                .map(row -> view(row, false)).toList();
    }

    public SecurityKeyVO get(Long id) {
        return view(find(id, false), true);
    }

    @Transactional
    public SecurityKeyVO create(SecurityKeyUpsertDTO request, Integer operator) {
        String algorithm = request.getAlgorithm() == null ? "SM4" : upper(request.getAlgorithm());
        var row = new SecurityKeyEntity();
        String keyCode = trim(request.getKeyCode());
        row.setKeyCode(keyCode == null ? newCode() : keyCode);
        row.setAlgorithm(algorithm);
        row.setCipherMode(crypto.normalizeMode(algorithm, request.getCipherMode()));
        String usage = request.getUsageScene() == null ? "GENERAL" : upper(request.getUsageScene());
        if (!List.of("TRANSPORT", "FIELD", "INTEGRITY", "GENERAL").contains(usage)) {
            throw invalid("请选择正确的密钥用途");
        }
        row.setUsageScene(usage);
        setMetadata(row, request);
        row.setVersion(1);
        row.setStatus("ENABLED");
        storeMaterial(row, crypto.material(algorithm, request.getCreationMode(),
                request.getKeyMaterial(), request.getEncoding()));
        insert(row);
        log.info("引接密钥新增: id={}, algorithm={}, operator={}", row.getId(), algorithm, operator);
        return view(row, true);
    }

    @Transactional
    public SecurityKeyVO update(Long id, SecurityKeyUpsertDTO request, Integer operator) {
        var row = find(id, true);
        setMetadata(row, request);
        keys.updateById(row);
        log.info("引接密钥元数据更新: id={}, operator={}", id, operator);
        return view(row, true);
    }

    @Transactional
    public SecurityKeyVO setEnabled(Long id, boolean enabled, Integer operator) {
        var row = find(id, true);
        row.setStatus(enabled ? "ENABLED" : "DISABLED");
        keys.updateById(row);
        log.info("引接密钥状态更新: id={}, enabled={}, operator={}", id, enabled, operator);
        return view(row, true);
    }

    @Transactional
    public SecurityKeyVO rotate(Long id, Integer operator) {
        var previous = find(id, true);
        if (previous.getEncryptedSecret() == null) {
            throw invalid("此登记项没有可轮换的密钥材料");
        }
        if (!"ENABLED".equals(previous.getStatus())) {
            throw conflict("请先启用该密钥再轮换");
        }

        var next = new SecurityKeyEntity();
        next.setKeyCode(newCode());
        next.setName(previous.getName());
        next.setAlgorithm(previous.getAlgorithm());
        next.setCipherMode(previous.getCipherMode());
        next.setUsageScene(previous.getUsageScene());
        next.setVersion(previous.getVersion() + 1);
        next.setExpireTime(previous.getExpireTime());
        next.setRemark(previous.getRemark());
        next.setStatus("ENABLED");
        storeMaterial(next, crypto.material(next.getAlgorithm(), "AUTO_GENERATE", null, null));
        insert(next);
        previous.setStatus("DISABLED");
        keys.updateById(previous);
        log.info("引接密钥轮换: previousId={}, nextId={}, version={}, operator={}",
                id, next.getId(), next.getVersion(), operator);
        return view(next, true);
    }

    @Transactional
    public void delete(Long id, Integer operator) {
        find(id, true);
        references.requireUnused(ReferenceType.SECURITY_KEY, id);
        List<String> defaults = protocols.selectList(new QueryWrapper<ProtocolEntity>()
                        .select("id", "name").eq("default_security_key_id", id))
                .stream().map(ProtocolEntity::getName).toList();
        if (!defaults.isEmpty()) {
            throw conflict("密钥仍被协议引用：" + String.join("、", defaults));
        }
        if (!clients.selectList(new QueryWrapper<org.apache.seatunnel.web.dao.entity.ClientAuthEntity>()
                .eq("encryption_key_id", id)).isEmpty()) { throw conflict("密钥仍被采集端凭证引用，请先解除绑定"); }
        keys.deleteById(id);
        log.info("引接密钥删除: id={}, operator={}", id, operator);
    }

    public SecurityKeyTestVO test(Long id, SecurityKeyTestDTO request, Integer operator) {
        var row = find(id, false);
        if (!"ENABLED".equals(status(row))) {
            throw invalid("仅启用且未过期的密钥可以执行自检");
        }
        String encrypted = row.getEncryptedSecret();
        var result = crypto.test(row.getAlgorithm(), row.getCipherMode(),
                encrypted == null ? null : GovernanceSecrets.reveal(encrypted), row.getPublicKey(), request);
        log.info("引接密钥自检: id={}, operation={}, passed={}, operator={}",
                id, result.operation(), result.passed(), operator);
        return result;
    }

    String oneTimeAesSecret(Long id) {
        var row = find(id, false);
        return "AES-256-GCM".equals(row.getAlgorithm()) ? GovernanceSecrets.reveal(row.getEncryptedSecret()) : null;
    }

    private static String status(SecurityKeyEntity row) {
        return "ENABLED".equals(row.getStatus()) && row.getExpireTime() != null
                && !row.getExpireTime().after(new Date()) ? "EXPIRED" : row.getStatus();
    }

    private SecurityKeyEntity find(Long id, boolean lock) {
        var query = new QueryWrapper<SecurityKeyEntity>().eq("id", id).last(lock ? "FOR UPDATE" : "");
        return required(keys.selectList(query).stream().findFirst().orElse(null), "密钥不存在");
    }

    private SecurityKeyVO view(SecurityKeyEntity row, boolean count) {
        return new SecurityKeyVO(row.getId(), row.getKeyCode(), row.getName(), row.getAlgorithm(),
                row.getCipherMode(), row.getUsageScene(), row.getFingerprintSm3(), row.getVersion(),
                row.getExpireTime(), status(row), row.getRemark(),
                count ? references.count(ReferenceType.SECURITY_KEY, row.getId()) : 0);
    }

    private void insert(SecurityKeyEntity row) {
        try {
            keys.insert(row);
        } catch (DuplicateKeyException ignored) {
            throw conflict("密钥标识已存在");
        }
    }

    private static void setMetadata(SecurityKeyEntity row, SecurityKeyUpsertDTO request) {
        row.setName(request.getName().trim());
        row.setExpireTime(request.getExpireTime());
        row.setRemark(trim(request.getRemark()));
    }

    private static void storeMaterial(SecurityKeyEntity row, GmCryptoService.Material material) {
        row.setEncryptedSecret(material.secret() == null ? null : GovernanceSecrets.protect(material.secret()));
        row.setPublicKey(material.publicKey());
        row.setFingerprintSm3(material.fingerprint());
    }

    private static String newCode() {
        return "KEY-" + UUID.randomUUID();
    }
}
