import { getData, type Id } from './protocol';
import HttpUtils from '@/utils/HttpUtils';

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
  walSqlitePath: string; retryOptionsJson?: string; createUserId: number; updateTime?: string; remark?: string;
}
export interface AgentPackage { fileName: string; version: string; fileSize: number; sha256: string }
export const listCloudTasks = () => getData<CloudTask[]>(cloudBase);
export const listEdgeConfigs = () => getData<EdgeConfig[]>(edgeBase + '/configs');
export const readPackage = () => getData<AgentPackage>(edgeBase + '/package');
export interface EngineOption { value: Id; label: string }
export const listEngineOptions = () => getData<EngineOption[]>('/api/v1/devops/client/option');
export async function uploadPackage(file: File) {
  const body = new FormData(); body.append('file', file); body.append('version', '3.0.0');
  return (await HttpUtils.postForm<AgentPackage>(edgeBase + '/package', body)).data;
}
export async function downloadArtifact(path: string, filename: string) {
  const response = await fetch(path, { credentials: 'include', cache: 'no-store' });
  if (!response.ok || response.headers.get('Content-Type')?.includes('json')) {
    const error = await response.json().catch(() => ({})); throw new Error(error.message || error.msg || '下载失败，请核对权限与安全配置');
  }
  const url = URL.createObjectURL(await response.blob()); const link = document.createElement('a');
  link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
