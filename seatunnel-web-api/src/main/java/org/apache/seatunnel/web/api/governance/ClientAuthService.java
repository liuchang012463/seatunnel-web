package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.google.common.net.InetAddresses;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.seatunnel.web.dao.entity.ClientAuthEntity;
import org.apache.seatunnel.web.dao.repository.ClientAuthDao;
import org.apache.seatunnel.web.dao.repository.JobGovernanceRefDao.ReferenceType;
import org.apache.seatunnel.web.spi.bean.dto.governance.ClientAuthUpsertDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.ClientAuthVerifyDTO;
import org.apache.seatunnel.web.spi.bean.dto.governance.GovernancePageDTO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ClientAuthIssuedVO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ClientAuthTestSignatureVO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ClientAuthVO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ClientAuthVerifyVO;
import org.apache.seatunnel.web.spi.bean.vo.governance.ClientAuthVerifyVO.Check;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import static org.apache.seatunnel.web.api.governance.GovernanceSupport.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class ClientAuthService {

    private static final int MAX_PAYLOAD = 16384;
    private static final List<String> NODE_TYPES = List.of("EDGE", "SYSTEM", "TERMINAL");

    private final ClientAuthDao clients;
    private final GovernanceReferences references;
    private final GmCryptoService crypto;

    public IPage<ClientAuthVO> pageClients(GovernancePageDTO query) {
        String keyword = trim(query.getKeyword());
        String nodeType = trim(query.getNodeType());
        String status = trim(query.getStatus());
        Date now = new Date();
        var wrapper = new QueryWrapper<ClientAuthEntity>()
                .and(keyword != null, clause -> clause.like("name", keyword).or().like("app_id", keyword))
                .eq(nodeType != null, "node_type", nodeType)
                .eq("REVOKED".equals(status), "status", "REVOKED")
                .eq("EXPIRED".equals(status) || "AUTHORIZED".equals(status), "status", "AUTHORIZED");
        if ("EXPIRED".equals(status)) {
            wrapper.le("expire_time", now);
        } else if ("AUTHORIZED".equals(status)) {
            wrapper.and(clause -> clause.isNull("expire_time").or().gt("expire_time", now));
        }
        return convert(clients.selectPage(page(query), wrapper.orderByDesc("id")), row -> view(row, true));
    }

    public List<ClientAuthVO> options() {
        return clients.selectList(new QueryWrapper<ClientAuthEntity>()
                        .eq("status", "AUTHORIZED")
                        .and(clause -> clause.isNull("expire_time").or().gt("expire_time", new Date()))
                        .orderByDesc("id"))
                .stream().map(row -> view(row, false)).toList();
    }

    public ClientAuthVO get(Long id) {
        return view(find(id, false), true);
    }

    @Transactional
    public ClientAuthIssuedVO create(ClientAuthUpsertDTO request, Integer operator) {
        var row = new ClientAuthEntity();
        row.setAppId(UUID.randomUUID().toString());
        row.setAuthType("HMAC-SM3");
        row.setStatus("AUTHORIZED");
        setMetadata(row, request);
        String secret = crypto.randomSecret();
        row.setEncryptedSecret(GovernanceSecrets.protect(secret));
        clients.insert(row);
        log.info("采集端凭证签发: id={}, operator={}", row.getId(), operator);
        return new ClientAuthIssuedVO(row.getId(), row.getAppId(), secret);
    }

    @Transactional
    public ClientAuthVO update(Long id, ClientAuthUpsertDTO request, Integer operator) {
        var row = find(id, true);
        setMetadata(row, request);
        clients.updateById(row);
        log.info("采集端凭证更新: id={}, operator={}", id, operator);
        return view(row, true);
    }

    @Transactional
    public ClientAuthIssuedVO reset(Long id, Integer operator) {
        var row = find(id, true);
        String secret = crypto.randomSecret();
        row.setEncryptedSecret(GovernanceSecrets.protect(secret));
        clients.updateById(row);
        log.info("采集端凭证重置: id={}, operator={}", id, operator);
        return new ClientAuthIssuedVO(id, row.getAppId(), secret);
    }

    @Transactional
    public ClientAuthVO authorize(Long id, boolean authorized, Integer operator) {
        var row = find(id, true);
        row.setStatus(authorized ? "AUTHORIZED" : "REVOKED");
        clients.updateById(row);
        log.info("采集端授权状态更新: id={}, authorized={}, operator={}", id, authorized, operator);
        return view(row, true);
    }

    @Transactional
    public void delete(Long id, Integer operator) {
        find(id, true);
        references.requireUnused(ReferenceType.CLIENT_AUTH, id);
        clients.deleteById(id);
        log.info("采集端凭证删除: id={}, operator={}", id, operator);
    }

    public ClientAuthTestSignatureVO signTest(Long id, ClientAuthVerifyDTO request) {
        var row = find(id, false);
        long timestamp = System.currentTimeMillis();
        return new ClientAuthTestSignatureVO(timestamp,
                crypto.hmacHex(GovernanceSecrets.reveal(row.getEncryptedSecret()), signingInput(row, timestamp, request)));
    }

    @Transactional
    public ClientAuthVerifyVO verifyTest(Long id, ClientAuthVerifyDTO request, Integer operator) {
        var row = find(id, true);
        Date now = new Date();
        var checks = new ArrayList<Check>();
        boolean authorized = "AUTHORIZED".equals(row.getStatus());
        checks.add(new Check("STATUS", authorized, authorized ? "凭证已授权" : "凭证已吊销"));
        boolean valid = authorized && (row.getExpireTime() == null || row.getExpireTime().after(now));
        checks.add(new Check("EXPIRY", valid, !authorized ? "未执行" : valid ? "凭证在有效期内" : "凭证已过期"));
        boolean ipAllowed = valid && matchesIp(request.getSourceIp(), row.getIpWhitelist());
        checks.add(new Check("IP", ipAllowed, !valid ? "未执行" : ipAllowed ? "IP 匹配白名单" : "IP 不在白名单内"));
        boolean signed = false;
        if (ipAllowed && request.getTimestamp() != null) {
            String expected = crypto.hmacHex(GovernanceSecrets.reveal(row.getEncryptedSecret()),
                    signingInput(row, request.getTimestamp(), request));
            signed = GmCryptoService.sameHex(expected, request.getSignature());
        }
        checks.add(new Check("SIGNATURE", signed, !ipAllowed ? "未执行"
                : signed ? "HMAC-SM3 验签通过" : "HMAC-SM3 签名不一致"));
        row.setLastVerifyTime(now);
        clients.updateById(row);
        log.info("采集端模拟鉴权: id={}, passed={}, operator={}", id, signed, operator);
        return new ClientAuthVerifyVO(signed, List.copyOf(checks));
    }

    static boolean matchesIp(String candidate, String whitelist) {
        byte[] address;
        try {
            address = InetAddresses.forString(candidate.trim()).getAddress();
        } catch (IllegalArgumentException exception) {
            return false;
        }
        return whitelist == null || Arrays.stream(whitelist.split(","))
                .map(ClientAuthService::network).anyMatch(entry -> entry.matches(address));
    }

    private static Network network(String entry) {
        try {
            String[] pieces = entry.trim().split("/", -1);
            if (pieces.length > 2) {
                throw new IllegalArgumentException();
            }
            byte[] address = InetAddresses.forString(pieces[0]).getAddress();
            int bits = pieces.length == 1 ? address.length * 8 : Integer.parseInt(pieces[1]);
            if (bits < 0 || bits > address.length * 8) {
                throw new IllegalArgumentException();
            }
            return new Network(address, bits);
        } catch (IllegalArgumentException exception) {
            throw invalid("IP 白名单只接受精确 IP 或 CIDR 网段");
        }
    }

    private record Network(byte[] bytes, int bits) {
        boolean matches(byte[] candidate) {
            if (bytes.length != candidate.length) {
                return false;
            }
            int fullBytes = bits / 8;
            int remaining = bits % 8;
            return Arrays.equals(bytes, 0, fullBytes, candidate, 0, fullBytes)
                    && (remaining == 0 || ((bytes[fullBytes] ^ candidate[fullBytes])
                            & (0xff << (8 - remaining))) == 0);
        }
    }

    private static String signingInput(ClientAuthEntity row, long timestamp, ClientAuthVerifyDTO request) {
        String payload = required(request.getPayload(), "请输入测试报文");
        if (payload.length() > MAX_PAYLOAD) {
            throw invalid("测试报文过长");
        }
        return row.getAppId() + "\n" + timestamp + "\n" + payload;
    }

    private ClientAuthEntity find(Long id, boolean lock) {
        var query = new QueryWrapper<ClientAuthEntity>().eq("id", id).last(lock ? "FOR UPDATE" : "");
        return required(clients.selectList(query).stream().findFirst().orElse(null), "采集端凭证不存在");
    }

    private static void setMetadata(ClientAuthEntity row, ClientAuthUpsertDTO request) {
        String nodeType = upper(request.nodeType());
        if (!NODE_TYPES.contains(nodeType)) {
            throw invalid("请选择正确的采集端类型");
        }
        String whitelist = trim(request.ipWhitelist());
        if (whitelist != null) {
            Arrays.stream(whitelist.split(",", -1)).forEach(ClientAuthService::network);
        }
        row.setName(request.name().trim());
        row.setNodeType(nodeType);
        row.setIpWhitelist(whitelist);
        row.setExpireTime(request.expireTime());
        row.setRemark(trim(request.remark()));
    }

    private ClientAuthVO view(ClientAuthEntity row, boolean count) {
        String status = "AUTHORIZED".equals(row.getStatus()) && row.getExpireTime() != null
                && !row.getExpireTime().after(new Date()) ? "EXPIRED" : row.getStatus();
        return new ClientAuthVO(row.getId(), row.getAppId(), row.getName(), row.getNodeType(), row.getAuthType(),
                row.getIpWhitelist(), row.getExpireTime(), status, row.getLastVerifyTime(), row.getRemark(),
                count ? references.count(ReferenceType.CLIENT_AUTH, row.getId()) : 0);
    }
}
