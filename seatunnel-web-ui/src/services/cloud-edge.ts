import { getData, type Id } from './protocol';

export const cloudBase = '/api/v1/cloud-edge/tasks';
export const edgeBase = '/api/v1/edge-access';
export interface CloudTask {
  id: Id; name: string; clientId: Id; syncMode: string; port: number; endpoint: string; packetMode: string;
  edgeAgentConfigId?: Id;
  clientAuthId: Id; encryptionKeyId?: Id; schemaJson?: string; edgeOptionsJson?: string;
  sinkDatasourceId: Id; sinkType: string; sinkDatasourceName?: string; sinkConfigJson: string; checkpointInterval: number; priority: string;
  engineJobId?: string; status: string; createUserId: number; remark?: string;
}
export interface EdgeConfig {
  id: Id; name: string; agentId: string; cloudEdgeTaskId?: Id; endpoint: string; clientAuthId: Id; encryptionKeyId?: Id;
  clientId?: Id; port?: number;
  packetMode: string; manualConnection: boolean; deliveryGuarantee: string; inputId: string; inputPathsJson: string;
  readFromBeginning?: boolean;
  walSqlitePath: string; retryOptionsJson?: string; createUserId: number; updateTime?: string; remark?: string;
}
export interface AgentPackage { fileName: string; version: string; fileSize: number; sha256: string }
export const listCloudTasks = () => getData<CloudTask[]>(cloudBase);
export const listEdgeConfigs = () => getData<EdgeConfig[]>(edgeBase + '/configs');
export const readPackage = () => getData<AgentPackage>(edgeBase + '/package');
export interface EngineOption { value: Id; label: string }
export const listEngineOptions = () => getData<EngineOption[]>('/api/v1/devops/client/option');
async function artifactRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...options });
  const result = await response.json().catch(() => undefined);
  if (!response.ok || result?.code !== 0) {
    throw new Error(result?.message || result?.msg || '发行包操作失败，请重试或确认登录状态');
  }
  return result.data;
}
export async function uploadPackage(file: File) {
  const body = new FormData(); body.append('file', file); body.append('version', '3.0.0');
  return artifactRequest<AgentPackage>(edgeBase + '/package', { method: 'POST', body });
}
export async function downloadArtifact(path: string, filename: string) {
  if (!(await artifactRequest<boolean>(path + '?prepare=true', { signal: AbortSignal.timeout(15000) }))) {
    throw new Error('下载预检未通过，请重试');
  }
  // Let the browser receive the attachment directly instead of loading the whole archive into a Blob.
  const link = document.createElement('a');
  link.href = path; link.download = filename; link.hidden = true;
  document.body.append(link);
  try { link.click(); } finally { link.remove(); }
}
