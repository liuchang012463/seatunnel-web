import HttpUtils from '@/utils/HttpUtils';

export type Id = number | string;
export interface GovernancePage<T> { records: T[]; total: number }
export interface Reference { jobId: Id; jobType: 'BATCH' | 'STREAMING' | 'CLOUD_EDGE' | 'EDGE_AGENT'; jobName?: string }
export interface Field { fieldName: string; jsonPath?: string; dataType: string; sampleValue?: unknown; comment?: string }
export interface Mapping {
  sourceField: string;
  targetField: string;
  targetType?: string;
  defaultValue?: string | number | boolean;
  expression?: string;
  enabled?: boolean;
}
export interface Protocol {
  id: Id;
  code: string;
  name: string;
  category: string;
  connectorName?: string;
  dbType?: string;
  dataSourceTypes: string[];
  transportType: string;
  supportSource: boolean;
  supportSink: boolean;
  builtIn: boolean;
  enabled: boolean;
  defaultVersion?: string;
  defaultSecurityKeyId?: Id;
  parameters?: Record<string, unknown>;
  remark?: string;
  dataSourceCount: number;
  taskCount: number;
  connectorParameters?: { type: string; connectorType: string; paramName: string; paramDesc?: string; defaultValue?: string }[];
}
export const protocolBase = '/api/v1/protocols';

export function queryPath(path: string, values: Record<string, string | number | boolean | undefined>) {
  const query = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== '') query.set(key, String(value));
  });
  return query.size ? path + '?' + query.toString() : path;
}

export async function getData<T>(path: string) {
  return (await HttpUtils.get<T>(path, { skipErrorHandler: true })).data;
}

export async function postData<T>(path: string, body?: Record<string, unknown>) {
  return (await HttpUtils.post<T>(path, body, { skipErrorHandler: true })).data;
}

export async function putData<T>(path: string, body?: Record<string, unknown>) {
  return (await HttpUtils.put<T>(path, body)).data;
}

export async function deleteData(path: string) {
  await HttpUtils.delete(path);
}

export const protocolOptions = () => getData<Protocol[]>(protocolBase + '/options');
export type ProtocolDirection = 'SOURCE' | 'SINK' | 'TRANSFORM' | 'ENV';
export interface ProtocolComponent {
  code: string;
  name: string;
  direction: 'TRANSFORM' | 'ENV';
  defaultVersion: string;
  modes: string[];
}
export interface ProtocolCatalog {
  protocols: Protocol[];
  components: ProtocolComponent[];
  dataSourceCount: number;
  batch: number;
  streaming: number;
  edge: number;
}
export const protocolCatalog = () => getData<ProtocolCatalog>(protocolBase + '/options?summary=true');
