import { getData, type Id } from './protocol';

export const securityBase = '/api/v1/security';
export const keysBase = securityBase + '/keys';
export const clientsBase = securityBase + '/client-auth';

export interface SecurityKey {
  id: Id; keyCode: string; name: string; algorithm: string; cipherMode?: string; usageScene: string;
  fingerprintSm3?: string; version: number; expireTime?: string; status: string; remark?: string; referencedJobCount: number; tokenFingerprint?: string; defaultPort?: number; encryptionKeyId?: Id;
}
export interface ClientCredential {
  id: Id; appId: string; name: string; authType: string; ipWhitelist?: string; maskedToken?: string;
  expireTime?: string; status: string; lastVerifyTime?: string; remark?: string; referencedJobCount: number; tokenFingerprint?: string; defaultPort?: number; encryptionKeyId?: Id;
}
export interface IssuedCredential { id: Id; appId: string; appSecret: string }
export interface SecurityOverview {
  cryptoSelfCheckStatus: string; staticEncryptionEnabled: boolean;
  activeKeyCount: number; expiringKeyCount: number; authorizedClientCount: number; revokedClientCount: number;
  configuredTaskCount: number; totalTaskCount: number; configuredTaskPercentage: number;
}
export interface KeyTestResult { passed: boolean; operation: string; output?: string; iv?: string; elapsedMillis: number; message: string }
export interface AuthTestResult { passed: boolean; checks: { code: string; passed: boolean; message: string }[] }
export interface IssuedKey { key: SecurityKey; secretKeyBase64?: string }

export const listKeyOptions = () => getData<SecurityKey[]>(keysBase + '/options');
export const listCredentialOptions = () => getData<ClientCredential[]>(clientsBase + '/options');
export const readClientToken = async (id: Id) => (await getData<{ token: string }>(`${clientsBase}/${id}/token`)).token;
export const securityOverview = () => getData<SecurityOverview>(securityBase + '/overview');
