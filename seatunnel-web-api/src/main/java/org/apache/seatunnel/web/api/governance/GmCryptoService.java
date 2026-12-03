package org.apache.seatunnel.web.api.governance;

import org.apache.seatunnel.web.spi.bean.dto.governance.SecurityKeyTestDTO;
import org.apache.seatunnel.web.spi.bean.vo.governance.SecurityKeyTestVO;
import org.bouncycastle.jce.ECNamedCurveTable;
import org.bouncycastle.jce.interfaces.ECPrivateKey;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.bouncycastle.jce.spec.ECParameterSpec;
import org.bouncycastle.jce.spec.ECPublicKeySpec;
import org.springframework.stereotype.Service;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.Provider;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.spec.AlgorithmParameterSpec;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Set;
import java.util.concurrent.TimeUnit;

import static org.apache.seatunnel.web.api.governance.GovernanceSupport.invalid;

@Service
public class GmCryptoService {

    private static final int MAX_INPUT = 16384;
    private static final String GCM = "GCM";
    private static final String SM2_CURVE = "sm2p256v1";
    private static final String SM4 = "SM4";
    private static final String SM2 = "SM2";
    private static final String SM3 = "SM3";
    private static final String HMAC_SM3 = "HMAC-SM3";
    private static final String AES = "AES-256-GCM";
    private static final String TLCP = "TLCP";
    private static final Set<String> SM4_MODES = Set.of("CBC", GCM, "ECB", "CTR");
    private static final HexFormat HEX = HexFormat.of();

    private final Provider provider = new BouncyCastleProvider();
    private final SecureRandom random = new SecureRandom();
    private final String selfCheckStatus = runSelfCheck();

    record Material(String secret, String publicKey, String fingerprint) {
        @Override
        public String toString() {
            return "Material[hasSecret=" + (secret != null) + "]";
        }
    }

    public String selfCheck() {
        return selfCheckStatus;
    }

    public String normalizeMode(String algorithm, String mode) {
        return switch (algorithm) {
            case SM4 -> {
                String normalized = mode == null || mode.isBlank() ? GCM : GovernanceSupport.upper(mode);
                if (!SM4_MODES.contains(normalized)) {
                    throw invalid("不支持的 SM4 工作模式");
                }
                yield normalized;
            }
            case AES -> GCM;
            case SM2, SM3, HMAC_SM3 -> null;
            default -> throw invalid("不支持的算法");
        };
    }

    public boolean usableForEncryption(String algorithm) {
        return Set.of(SM4, SM2, AES).contains(algorithm);
    }

    Material material(String algorithm, String creation, String input, String encoding) {
        String creationMode = GovernanceSupport.upper(creation);
        if (creationMode.isEmpty()) {
            creationMode = "AUTO_GENERATE";
        }
        if (!Set.of("AUTO_GENERATE", "MANUAL_IMPORT").contains(creationMode)) {
            throw invalid("不支持的密钥创建方式");
        }
        boolean imported = "MANUAL_IMPORT".equals(creationMode);
        if (SM3.equals(algorithm) || TLCP.equals(algorithm)) {
            if (imported) {
                throw invalid("当前登记项不需要导入密钥材料");
            }
            return new Material(null, null, null);
        }

        try {
            byte[] secret;
            byte[] publicKey = null;
            if (SM2.equals(algorithm)) {
                if (imported) {
                    secret = decodeImport(input, encoding);
                    var factory = KeyFactory.getInstance("EC", provider);
                    var privateKey = factory.generatePrivate(new PKCS8EncodedKeySpec(secret));
                    ECParameterSpec domain = ECNamedCurveTable.getParameterSpec(SM2_CURVE);
                    if (!(privateKey instanceof ECPrivateKey ecKey)
                            || !domain.equals(ecKey.getParameters())
                            || ecKey.getD().signum() <= 0
                            || ecKey.getD().compareTo(domain.getN().subtract(java.math.BigInteger.ONE)) >= 0) {
                        throw invalid("SM2 私钥必须是 sm2p256v1 曲线的 PKCS#8 私钥");
                    }
                    secret = privateKey.getEncoded();
                    publicKey = factory.generatePublic(new ECPublicKeySpec(
                            domain.getG().multiply(ecKey.getD()).normalize(), domain)).getEncoded();
                } else {
                    var generator = KeyPairGenerator.getInstance("EC", provider);
                    generator.initialize(new ECGenParameterSpec(SM2_CURVE), random);
                    var pair = generator.generateKeyPair();
                    secret = pair.getPrivate().getEncoded();
                    publicKey = pair.getPublic().getEncoded();
                }
            } else {
                int keyBytes = switch (algorithm) {
                    case SM4 -> 16;
                    case AES, HMAC_SM3 -> 32;
                    default -> throw invalid("不支持的算法");
                };
                secret = imported ? decodeImport(input, encoding) : randomBytes(keyBytes);
                if (secret.length != keyBytes) {
                    throw invalid("密钥长度必须为 " + (keyBytes * 8) + " 位");
                }
            }
            return new Material(base64(secret), publicKey == null ? null : base64(publicKey),
                    sm3Fingerprint(publicKey == null ? secret : publicKey));
        } catch (GeneralSecurityException exception) {
            throw invalid("密钥生成失败或导入格式不正确");
        }
    }

    String randomSecret() {
        return HEX.formatHex(randomBytes(16));
    }

    String hmacHex(String secret, String payload) {
        try {
            return HEX.formatHex(hmac(HEX.parseHex(secret), utf8(payload)));
        } catch (GeneralSecurityException | IllegalArgumentException exception) {
            throw invalid("模拟签名计算失败");
        }
    }

    static boolean sameHex(String expected, String supplied) {
        if (supplied == null || supplied.length() != expected.length()) {
            return false;
        }
        try {
            return MessageDigest.isEqual(HEX.parseHex(expected), HEX.parseHex(supplied));
        } catch (IllegalArgumentException exception) {
            return false;
        }
    }

    public SecurityKeyTestVO test(
            String algorithm, String mode, String secret, String publicKey, SecurityKeyTestDTO request) {
        if (TLCP.equals(algorithm)) {
            throw invalid("TLCP 为套件登记，不提供链路或算法自检");
        }
        String operation = GovernanceSupport.upper(request.getOperation());
        String input = GovernanceSupport.required(request.getInput(), "请输入测试数据");
        if (input.length() > MAX_INPUT) {
            throw invalid("测试数据过长");
        }
        long startedAt = System.nanoTime();
        try {
            byte[] key = secret == null ? null : fromBase64(secret);
            boolean passed = true;
            String output;
            String iv = null;
            switch (operation) {
                case "DIGEST", "DIGEST_VERIFY", "MAC", "MAC_VERIFY" -> {
                    if (!SM3.equals(algorithm) && !HMAC_SM3.equals(algorithm)) {
                        throw invalid("当前算法不支持摘要或 MAC");
                    }
                    if ((operation.startsWith("MAC")) != HMAC_SM3.equals(algorithm)) {
                        throw invalid("请选择与密钥算法匹配的摘要或 MAC 操作");
                    }
                    output = HEX.formatHex(SM3.equals(algorithm) ? digest(utf8(input)) : hmac(key, utf8(input)));
                    if (operation.endsWith("VERIFY")) {
                        passed = sameHex(output, request.getSignature());
                    }
                }
                case "SIGN", "VERIFY" -> {
                    if (!SM2.equals(algorithm)) {
                        throw invalid("签名和验签需要 SM2 密钥");
                    }
                    Signature signer = Signature.getInstance("SM3withSM2", provider);
                    if ("SIGN".equals(operation)) {
                        signer.initSign(privateKey(key), random);
                        signer.update(utf8(input));
                        output = base64(signer.sign());
                    } else {
                        signer.initVerify(publicKey(publicKey));
                        signer.update(utf8(input));
                        try {
                            passed = signer.verify(fromBase64(request.getSignature()));
                        } catch (GeneralSecurityException | IllegalArgumentException exception) {
                            passed = false;
                        }
                        output = null;
                    }
                }
                case "ROUND_TRIP", "ENCRYPT", "DECRYPT" -> {
                    if (!usableForEncryption(algorithm)) {
                        throw invalid("当前算法不支持加解密");
                    }
                    boolean decryptOnly = "DECRYPT".equals(operation);
                    byte[] initialization = initialization(algorithm, mode, decryptOnly, request.getIv());
                    iv = initialization == null ? null : base64(initialization);
                    if (decryptOnly) {
                        output = new String(crypt(algorithm, mode, key, publicKey, initialization,
                                false, fromBase64(input)), StandardCharsets.UTF_8);
                    } else {
                        var plaintext = utf8(input);
                        var encrypted = crypt(algorithm, mode, key, publicKey, initialization, true, plaintext);
                        output = base64(encrypted);
                        if ("ROUND_TRIP".equals(operation)) {
                            byte[] decrypted = crypt(algorithm, mode, key, publicKey, initialization, false, encrypted);
                            passed = MessageDigest.isEqual(plaintext, decrypted);
                        }
                    }
                }
                default -> throw invalid("不支持的测试操作");
            }
            long elapsed = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt);
            return new SecurityKeyTestVO(passed, operation, output, iv, elapsed,
                    passed ? "算法自检通过" : "算法校验未通过");
        } catch (GeneralSecurityException | IllegalArgumentException exception) {
            throw invalid("算法运算失败，请检查测试数据、编码或密钥");
        }
    }

    private String runSelfCheck() {
        try {
            if (!"66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0"
                    .equals(HEX.formatHex(digest(utf8("abc"))))) {
                return "FAILED";
            }
            SecurityKeyTestDTO request = new SecurityKeyTestDTO();
            request.setOperation("ROUND_TRIP");
            request.setInput("governance-crypto-self-check");
            Material sm4 = material(SM4, "AUTO_GENERATE", null, null);
            Material sm2 = material(SM2, "AUTO_GENERATE", null, null);
            if (!test(SM4, GCM, sm4.secret(), null, request).passed()
                    || !test(SM2, null, sm2.secret(), sm2.publicKey(), request).passed()) {
                return "FAILED";
            }
            request.setOperation("SIGN");
            request.setSignature(test(SM2, null, sm2.secret(), sm2.publicKey(), request).output());
            request.setOperation("VERIFY");
            return test(SM2, null, sm2.secret(), sm2.publicKey(), request).passed() ? "READY" : "FAILED";
        } catch (RuntimeException | GeneralSecurityException exception) {
            return "FAILED";
        }
    }

    private byte[] crypt(String algorithm, String mode, byte[] secret, String publicKey,
                         byte[] iv, boolean encrypt, byte[] input) throws GeneralSecurityException {
        int direction = encrypt ? Cipher.ENCRYPT_MODE : Cipher.DECRYPT_MODE;
        if (SM2.equals(algorithm)) {
            Cipher cipher = Cipher.getInstance("SM2/C1C3C2/NoPadding", provider);
            cipher.init(direction, encrypt ? publicKey(publicKey) : privateKey(secret), random);
            return cipher.doFinal(input);
        }
        String base = AES.equals(algorithm) ? "AES" : SM4;
        String padding = "CBC".equals(mode) || "ECB".equals(mode) ? "PKCS7Padding" : "NoPadding";
        Cipher cipher = Cipher.getInstance(base + "/" + mode + "/" + padding, provider);
        var key = new SecretKeySpec(secret, base);
        if (iv == null) {
            cipher.init(direction, key);
        } else {
            AlgorithmParameterSpec parameters = GCM.equals(mode) ? new GCMParameterSpec(128, iv)
                    : new IvParameterSpec(iv);
            cipher.init(direction, key, parameters);
        }
        return cipher.doFinal(input);
    }

    private byte[] initialization(String algorithm, String mode, boolean decryptOnly, String encodedIv) {
        if (SM2.equals(algorithm) || "ECB".equals(mode)) {
            return null;
        }
        int length = GCM.equals(mode) ? 12 : 16;
        byte[] iv = decryptOnly ? fromBase64(encodedIv) : randomBytes(length);
        if (iv.length != length) {
            throw invalid("IV 长度与加密模式不匹配");
        }
        return iv;
    }

    private PrivateKey privateKey(byte[] encoded) throws GeneralSecurityException {
        return KeyFactory.getInstance("EC", provider).generatePrivate(new PKCS8EncodedKeySpec(encoded));
    }

    private PublicKey publicKey(String encoded) throws GeneralSecurityException {
        return KeyFactory.getInstance("EC", provider).generatePublic(new X509EncodedKeySpec(fromBase64(encoded)));
    }

    String tokenFingerprint(String token) {
        try { return sm3Fingerprint(token.getBytes(StandardCharsets.UTF_8)); }
        catch (GeneralSecurityException ex) { throw invalid("Token 指纹计算失败"); }
    }

    String sm3Fingerprint(byte[] input) throws GeneralSecurityException {
        return HEX.formatHex(digest(input)).substring(0, 16);
    }

    private byte[] digest(byte[] input) throws GeneralSecurityException {
        return MessageDigest.getInstance(SM3, provider).digest(input);
    }

    private byte[] hmac(byte[] secret, byte[] payload) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSM3", provider);
        mac.init(new SecretKeySpec(secret, "HmacSM3"));
        return mac.doFinal(payload);
    }

    private byte[] randomBytes(int length) {
        byte[] bytes = new byte[length];
        random.nextBytes(bytes);
        return bytes;
    }

    private static byte[] decodeImport(String input, String encoding) {
        if (input == null || input.isBlank() || input.length() > MAX_INPUT) {
            throw invalid("请输入有效的密钥材料");
        }
        try {
            return switch (GovernanceSupport.upper(encoding)) {
                case "HEX" -> HEX.parseHex(input.trim());
                case "BASE64" -> fromBase64(input.trim());
                default -> throw invalid("密钥导入仅支持 Hex 或 Base64");
            };
        } catch (IllegalArgumentException exception) {
            throw invalid("密钥材料与所选编码不匹配");
        }
    }

    private static String base64(byte[] bytes) {
        return Base64.getEncoder().encodeToString(bytes);
    }

    private static byte[] fromBase64(String text) {
        if (text == null || text.length() > MAX_INPUT) {
            throw new IllegalArgumentException("Missing or oversized test value");
        }
        return Base64.getDecoder().decode(text);
    }

    private static byte[] utf8(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }
}
