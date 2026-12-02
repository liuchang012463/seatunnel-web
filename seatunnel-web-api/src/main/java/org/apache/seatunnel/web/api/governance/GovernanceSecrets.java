package org.apache.seatunnel.web.api.governance;

import org.apache.seatunnel.plugin.datasource.api.utils.PasswordUtils;

final class GovernanceSecrets {

    private static final String CIPHERTEXT_PREFIX = "aesgcm:";

    private GovernanceSecrets() {
    }

    static String protect(String secret) {
        try {
            String encrypted = PasswordUtils.encodePassword(secret);
            if (encrypted.startsWith(CIPHERTEXT_PREFIX)) {
                return encrypted;
            }
        } catch (IllegalStateException ignored) {
            throw GovernanceSupport.invalid("凭据静态加密不可用，请检查数据源主密钥配置");
        }
        throw GovernanceSupport.invalid("密钥材料不能为空");
    }

    static String reveal(String encrypted) {
        if (encrypted == null || !encrypted.startsWith(CIPHERTEXT_PREFIX)) {
            throw GovernanceSupport.invalid("凭据没有有效的 AES-GCM 保护");
        }
        try {
            return PasswordUtils.decodePassword(encrypted);
        } catch (IllegalStateException ignored) {
            throw GovernanceSupport.invalid("无法读取凭据，请检查数据源主密钥配置");
        }
    }

    static boolean ready() {
        try {
            String probe = "governance-storage-self-check";
            return probe.equals(reveal(protect(probe)));
        } catch (RuntimeException ignored) {
            return false;
        }
    }
}
