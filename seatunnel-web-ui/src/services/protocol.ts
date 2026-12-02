import HttpUtils from '@/utils/HttpUtils';

export type Id = number | string;
export interface GovernancePage<T> { records: T[]; total: number }
export interface Reference { jobId: Id; jobType: 'BATCH' | 'STREAMING'; jobName?: string }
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
export interface Revision {
  id: Id; protocolId: Id; version: string; compatMode: string; status: string;
  fields: Field[]; samplePayload?: string; changeLog?: string; referencedJobCount: number;
}
export interface RuleDraft {
  code: string; name: string; sourceProtocolId?: Id; targetProtocolId?: Id;
  sourceVersion?: string; targetVersion?: string; sourceFormat?: string; targetFormat?: string;
  fieldMappings: Mapping[]; remark?: string; parseConfig?: unknown;
}
export interface Rule extends RuleDraft {
  id: Id; status: string; referencedJobCount: number; updateTime: string;
}
export interface ParseResult { parseEngine: string; format: string; fields: Field[]; suggestedMappings: Mapping[] }
export interface PreviewResult { source: unknown; target: unknown; warnings: string[] }
export interface VersionResult { compatible: boolean; fields: Field[]; errors: string[] }
export interface MatrixCell { sourceProtocolId: Id; targetProtocolId: Id; supported: boolean; publishedRuleCount: number }
export const protocolBase = '/api/v1/protocols';
export const rulesBase = '/api/v1/protocol-rules';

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
export const listVersions = (id: Id) => getData<Revision[]>(protocolBase + '/' + id + '/versions');
export const listVersionRuleOptions = (sourceProtocolId: Id, sourceVersion: string) =>
  getData<Rule[]>(queryPath(rulesBase + '/version-options', { sourceProtocolId, sourceVersion }));

export async function verifyVersionSample(protocolId: Id, version: string, samplePayload: string, rule?: Rule) {
  const structure = await postData<VersionResult>(protocolBase + '/' + protocolId + '/versions/verify', { version, samplePayload });
  if (!structure?.compatible || !rule) return { structure };

  const preview = await postData<PreviewResult>(rulesBase + '/preview', {
    samplePayload,
    sourceFormat: rule.sourceFormat,
    targetFormat: rule.targetFormat,
    parseConfig: rule.parseConfig,
    fieldMappings: rule.fieldMappings,
  });
  return { structure, preview };
}

export const listRuleOptions = (source: string[], target: string[]) =>
  getData<Rule[]>(queryPath(rulesBase + '/options', { source: source.join(','), target: target.join(',') }));
export const scriptRuleOptions = (hoconContent: string) =>
  postData<{ source: string[]; target: string[]; rules: Rule[] }>(rulesBase + '/script-options', { hoconContent });
