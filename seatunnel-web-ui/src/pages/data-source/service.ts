import HttpUtils, { type RequestOptions } from '@/utils/HttpUtils';
import type {
  BusinessSystemOption,
  CommonApiResponse,
  DataSourceLifecycleStatus,
  DataSourcePageParams,
  DataSourcePageResult,
  DataSourceRecord,
  DataSourceUnitOption,
  DataExplorationDatabase,
  DataExplorationSchema,
  DataExplorationTablePage,
  DataExplorationTableDetail,
  DataExplorationProfile,
  DataExplorationPreview,
  DataExplorationErDiagram,
  DataExplorationMetadataJob,
  DataExplorationMetadataUpdate,
  DataInventoryDistributionItem,
  DataInventoryFilter,
  DataInventoryProfileCoverage,
  DataInventorySummary,
  DataInventoryOverview,
  DataSourceTopologyNode,
  DataSourceTopologyNodeType,
  DataSourceMetadataStatus,
  MetadataAgentLogs,
  MetadataAgentRuns,
  DataSourceCatalogFileEntry,
  DataSourceCatalogOption,
  DataExplorationAssetDetail,
  DataExplorationAssetPage,
  ExplorationAssetType,
} from './types';

const DATA_SOURCE_API_PREFIX = '/api/v1/data-source';
// 新增和编辑弹窗在表单内呈现保存失败，不与全局错误通知重复。
const DATA_SOURCE_SAVE_OPTIONS: RequestOptions = { skipErrorHandler: true };
const DATA_SOURCE_UNIT_API_PREFIX = '/api/v1/data-source-units';
const BUSINESS_SYSTEM_API_PREFIX = '/api/v1/business-systems';
const DATA_EXPLORATION_API_PREFIX = '/api/v1/data-exploration';
const DATA_INVENTORY_API_PREFIX = '/api/v1/data-inventory';
// Metadata aggregates rebuild on the server after cache invalidation; give
// these reads room beyond the global 15s default instead of aborting them.
const METADATA_REQUEST_OPTIONS: RequestOptions = { timeout: 60_000 };
const DATA_SOURCE_TOPOLOGY_API_PREFIX = '/api/v1/data-source-topology';
export const EXPLORATION_TABLE_PAGE_SIZE = 100;

export type MasterDataList<T> =
  | T[]
  | {
      bizData: T[];
      pagination: {
        pageNo: number;
        pageSize: number;
        total: number;
      };
    };

export type MasterDataListResponse<T> = CommonApiResponse<MasterDataList<T>>;

export function unwrapMasterDataList<T>(response?: MasterDataListResponse<T>): T[] {
  const data = response?.data;
  return Array.isArray(data) ? data : data?.bizData || [];
}

export async function fetchDataSourcePage(
  params: DataSourcePageParams,
): Promise<CommonApiResponse<DataSourcePageResult>> {
  return HttpUtils.post(`${DATA_SOURCE_API_PREFIX}/page`, params);
}

/**
 * Some legacy deployments return all matching rows but leave the MyBatis
 * pagination total at zero. Keep the page usable while the server is being
 * upgraded; a real positive total always wins.
 */
export function normalizeDataSourcePageResult(data?: Partial<DataSourcePageResult> | null): DataSourcePageResult {
  const bizData = Array.isArray(data?.bizData) ? data.bizData : [];
  const rawPagination = data?.pagination;
  const total = Number(rawPagination?.total || 0);
  return {
    bizData,
    pagination: {
      pageNo: Number(rawPagination?.pageNo || 1),
      pageSize: Number(rawPagination?.pageSize || 10),
      total: total > 0 ? total : bizData.length,
    },
  };
}

export async function fetchDataSourceDetail(id: string): Promise<CommonApiResponse<DataSourceRecord>> {
  return HttpUtils.get(`${DATA_SOURCE_API_PREFIX}/${id}`);
}

export async function fetchDataSourceAll(): Promise<CommonApiResponse<DataSourcePageResult>> {
  return HttpUtils.get(`${DATA_SOURCE_API_PREFIX}/all`);
}

export async function createDataSource(payload: Record<string, unknown>): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.post(DATA_SOURCE_API_PREFIX, payload, DATA_SOURCE_SAVE_OPTIONS);
}

export async function updateDataSource(
  id: string,
  payload: Record<string, unknown>,
): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.put(`${DATA_SOURCE_API_PREFIX}/${id}`, payload, DATA_SOURCE_SAVE_OPTIONS);
}

export async function updateDataSourceUsage(
  id: string,
  payload: { sourceEnabled: boolean; sinkEnabled: boolean },
): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.put(`${DATA_SOURCE_API_PREFIX}/${id}/usage`, payload, DATA_SOURCE_SAVE_OPTIONS);
}

/**
 * Updates only the canonical ownership binding. Connection parameters are
 * deliberately not accepted by this endpoint, so legacy/job-referenced
 * sources can be assigned safely during a data-governance backfill.
 */
export async function assignDataSourceBusinessSystem(
  id: string,
  businessSystemId: string | number,
): Promise<CommonApiResponse<DataSourceRecord>> {
  return HttpUtils.put(`${DATA_SOURCE_API_PREFIX}/${id}/ownership`, { businessSystemId });
}

export async function selectDataSourceById(id: any): Promise<any> {
  return HttpUtils.get(`${DATA_SOURCE_API_PREFIX}/${id}`);
}

export async function deleteDataSource(id: string): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.delete(`${DATA_SOURCE_API_PREFIX}/${id}`);
}

export async function checkDataSourceUsage(id: string): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.get(`${DATA_SOURCE_API_PREFIX}/${id}/usage`);
}

export async function updateDataSourceStatus(
  id: string,
  status: DataSourceLifecycleStatus,
): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.put(`${DATA_SOURCE_API_PREFIX}/${id}/status`, { status });
}

export async function testDataSourceConnection(id: string): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.get(`${DATA_SOURCE_API_PREFIX}/${id}/connect-test`);
}

export async function triggerDataSourceScan(id: string): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.post(`${DATA_SOURCE_API_PREFIX}/${id}/scan`);
}

export async function retryDataSourceMetadataSync(
  id: string,
): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.post(`${DATA_SOURCE_API_PREFIX}/${id}/metadata-sync/retry`);
}

export async function triggerDataSourceExploration(
  id: string,
  databaseFqn: string,
  schemaFqn?: string,
): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.post(`${DATA_SOURCE_API_PREFIX}/${id}/explore`, {
    databaseFqn,
    ...(schemaFqn ? { schemaFqn } : {}),
  });
}

/** Triggers the sample-collection agent for one data source. */
export async function triggerDataSourceSampleCollection(
  id: string,
): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.post(`${DATA_SOURCE_API_PREFIX}/${id}/sample-collect`);
}

export async function fetchDataSourceMetadataStatus(
  id: string,
): Promise<CommonApiResponse<DataSourceMetadataStatus>> {
  return HttpUtils.get(`${DATA_SOURCE_API_PREFIX}/${id}/metadata-status`);
}

export async function fetchDataSourceMetadataDatabases(
  id: string,
): Promise<CommonApiResponse<Array<{ value: string; label: string }>>> {
  return HttpUtils.get(`${DATA_SOURCE_API_PREFIX}/${id}/metadata-databases`);
}

export async function fetchDataSourceMetadataSchemas(
  id: string,
  databaseFqn: string,
): Promise<CommonApiResponse<Array<{ value: string; label: string }>>> {
  return HttpUtils.get(
    `${DATA_SOURCE_API_PREFIX}/${id}/metadata-schemas?databaseFqn=${encodeURIComponent(databaseFqn)}`,
  );
}

export async function fetchDataSourceMetadataRuns(
  id: string,
  type: 'SCAN' | 'EXPLORATION',
  limit = 5,
): Promise<CommonApiResponse<Array<{
  runId: string;
  pipelineType?: string;
  status: string;
  startTime?: string;
  endTime?: string;
  errorMessage?: string;
}>>> {
  return HttpUtils.get(`${DATA_SOURCE_API_PREFIX}/${id}/runs?type=${type}&limit=${limit}`);
}

/** Reads the run history of every OpenMetadata agent the data source owns. */
export async function fetchDataSourceMetadataAgents(
  id: string,
  limit = 10,
): Promise<CommonApiResponse<MetadataAgentRuns[]>> {
  return HttpUtils.get(
    `${DATA_SOURCE_API_PREFIX}/${encodeURIComponent(id)}/metadata-agents?limit=${limit}`,
    METADATA_REQUEST_OPTIONS,
  );
}

/** Reads the log of the last run of one OpenMetadata agent. */
export async function fetchDataSourceMetadataAgentLogs(
  id: string,
  agentType: string,
  limit = 2000,
): Promise<CommonApiResponse<MetadataAgentLogs>> {
  return HttpUtils.get(
    `${DATA_SOURCE_API_PREFIX}/${encodeURIComponent(id)}/metadata-agents/`
      + `${encodeURIComponent(agentType)}/logs?limit=${limit}`,
    METADATA_REQUEST_OPTIONS,
  );
}

export async function fetchDataExplorationDatabases(
  id: string,
  options?: RequestOptions,
): Promise<CommonApiResponse<DataExplorationDatabase[]>> {
  return HttpUtils.get(`${DATA_EXPLORATION_API_PREFIX}/databases?dataSourceId=${encodeURIComponent(id)}`, { ...METADATA_REQUEST_OPTIONS, ...options });
}

export async function fetchDataExplorationSchemas(
  id: string,
  databaseFqn: string,
  options?: RequestOptions,
): Promise<CommonApiResponse<DataExplorationSchema[]>> {
  return HttpUtils.get(
    `${DATA_EXPLORATION_API_PREFIX}/schemas?dataSourceId=${encodeURIComponent(id)}&databaseFqn=${encodeURIComponent(databaseFqn)}`,
    { ...METADATA_REQUEST_OPTIONS, ...options },
  );
}

export async function fetchDataExplorationTables(
  id: string,
  databaseFqn: string,
  schemaFqn: string,
  pageNo = 1,
  pageSize = EXPLORATION_TABLE_PAGE_SIZE,
  options?: RequestOptions,
): Promise<CommonApiResponse<DataExplorationTablePage>> {
  const query = new URLSearchParams({
    dataSourceId: id,
    databaseFqn,
    schemaFqn,
    pageNo: String(pageNo),
    pageSize: String(pageSize),
  });
  return HttpUtils.get(`${DATA_EXPLORATION_API_PREFIX}/tables?${query.toString()}`, { ...METADATA_REQUEST_OPTIONS, ...options });
}

export async function fetchDataExplorationTable(
  id: string,
  tableId: string,
): Promise<CommonApiResponse<DataExplorationTableDetail>> {
  return HttpUtils.get(
    `${DATA_EXPLORATION_API_PREFIX}/tables/${encodeURIComponent(tableId)}?dataSourceId=${encodeURIComponent(id)}`,
  );
}

export async function fetchDataExplorationProfile(
  id: string,
  tableId: string,
): Promise<CommonApiResponse<DataExplorationProfile>> {
  return HttpUtils.get(
    `${DATA_EXPLORATION_API_PREFIX}/tables/${encodeURIComponent(tableId)}/profile?dataSourceId=${encodeURIComponent(id)}`,
  );
}

export async function fetchDataExplorationErDiagram(
  id: string,
  databaseFqn: string,
  schemaFqn?: string,
): Promise<CommonApiResponse<DataExplorationErDiagram>> {
  const query = new URLSearchParams({
    dataSourceId: id,
    databaseFqn,
  });
  if (schemaFqn) query.set('schemaFqn', schemaFqn);
  return HttpUtils.get(`${DATA_EXPLORATION_API_PREFIX}/er-diagram?${query.toString()}`);
}

export async function updateDataExplorationMetadata(
  id: string,
  tableId: string,
  payload: DataExplorationMetadataUpdate,
): Promise<CommonApiResponse<DataExplorationTableDetail>> {
  return HttpUtils.request(
    `${DATA_EXPLORATION_API_PREFIX}/tables/${encodeURIComponent(tableId)}/metadata?dataSourceId=${encodeURIComponent(id)}`,
    'PATCH',
    payload,
  );
}

export async function startDataExplorationMetadataCompletion(
  id: string,
  tableId: string,
): Promise<CommonApiResponse<DataExplorationMetadataJob>> {
  return HttpUtils.post(
    `${DATA_EXPLORATION_API_PREFIX}/tables/${encodeURIComponent(tableId)}/metadata-completion?dataSourceId=${encodeURIComponent(id)}`,
    {},
  );
}

export async function fetchDataExplorationMetadataCompletion(
  id: string,
  tableId: string,
  jobId: string,
): Promise<CommonApiResponse<DataExplorationMetadataJob>> {
  return HttpUtils.get(
    `${DATA_EXPLORATION_API_PREFIX}/tables/${encodeURIComponent(tableId)}/metadata-completion/jobs/${encodeURIComponent(jobId)}?dataSourceId=${encodeURIComponent(id)}`,
  );
}

export async function previewDataExplorationTable(
  id: string,
  tableId: string,
): Promise<CommonApiResponse<DataExplorationPreview>> {
  return HttpUtils.post(
    `${DATA_EXPLORATION_API_PREFIX}/tables/${encodeURIComponent(tableId)}/preview?dataSourceId=${encodeURIComponent(id)}`,
    {},
  );
}

export async function fetchDataInventorySummary(
  filter: DataInventoryFilter = {},
): Promise<CommonApiResponse<DataInventorySummary>> {
  const query = new URLSearchParams();
  Object.entries(filter).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value));
    }
  });
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return HttpUtils.get(`${DATA_INVENTORY_API_PREFIX}/summary${suffix}`, METADATA_REQUEST_OPTIONS);
}

export async function fetchDataInventoryOverview(
  filter: DataInventoryFilter = {},
): Promise<CommonApiResponse<DataInventoryOverview>> {
  const query = new URLSearchParams();
  Object.entries(filter).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  });
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return HttpUtils.get(`${DATA_INVENTORY_API_PREFIX}/overview${suffix}`, METADATA_REQUEST_OPTIONS);
}

export async function fetchDataInventorySourceTypes(
  filter: DataInventoryFilter = {},
): Promise<CommonApiResponse<DataInventoryDistributionItem[]>> {
  return fetchInventoryDistribution('source-type', filter);
}

export async function fetchDataInventoryUnits(
  filter: DataInventoryFilter = {},
): Promise<CommonApiResponse<DataInventoryDistributionItem[]>> {
  return fetchInventoryDistribution('unit', filter);
}

export async function fetchDataInventoryBusinessSystems(
  filter: DataInventoryFilter = {},
): Promise<CommonApiResponse<DataInventoryDistributionItem[]>> {
  return fetchInventoryDistribution('business-system', filter);
}

export async function fetchDataInventoryProfileCoverage(
  filter: DataInventoryFilter = {},
): Promise<CommonApiResponse<DataInventoryProfileCoverage>> {
  const query = new URLSearchParams();
  Object.entries(filter).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value));
    }
  });
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return HttpUtils.get(`${DATA_INVENTORY_API_PREFIX}/profile-coverage${suffix}`, METADATA_REQUEST_OPTIONS);
}

async function fetchInventoryDistribution(
  dimension: string,
  filter: DataInventoryFilter,
): Promise<CommonApiResponse<DataInventoryDistributionItem[]>> {
  const query = new URLSearchParams();
  Object.entries(filter).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value));
    }
  });
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return HttpUtils.get(`${DATA_INVENTORY_API_PREFIX}/distribution/${dimension}${suffix}`, METADATA_REQUEST_OPTIONS);
}

export async function fetchDataSourceTopologyTree(
  filter: Pick<DataInventoryFilter, 'unitId' | 'businessSystemId' | 'dataSourceId'> = {},
): Promise<CommonApiResponse<DataSourceTopologyNode[]>> {
  const query = new URLSearchParams();
  Object.entries(filter).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value));
    }
  });
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return HttpUtils.get(`${DATA_SOURCE_TOPOLOGY_API_PREFIX}/tree${suffix}`);
}

export async function fetchDataSourceTopologyChildren(
  nodeType: DataSourceTopologyNodeType,
  nodeId: string,
  options?: RequestOptions,
): Promise<CommonApiResponse<DataSourceTopologyNode[]>> {
  const query = new URLSearchParams({ nodeType, nodeId });
  return HttpUtils.get(`${DATA_SOURCE_TOPOLOGY_API_PREFIX}/children?${query.toString()}`, options);
}

export async function testDataSourceConnectionWithParams(
  payload: Record<string, unknown>,
): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.post(`${DATA_SOURCE_API_PREFIX}/connect-test-with-param`, payload);
}

/**
 * Loads active data-source owning units for the unit/system selectors.
 * The endpoint returns a Result containing the active option list.
 */
export async function fetchDataSourceUnitOptions(): Promise<MasterDataListResponse<DataSourceUnitOption>> {
  return HttpUtils.get(`${DATA_SOURCE_UNIT_API_PREFIX}/active`);
}

/**
 * Loads active business systems belonging to a selected unit.
 */
export async function fetchBusinessSystemOptions(
  unitId: string | number,
): Promise<MasterDataListResponse<BusinessSystemOption>> {
  const query = `?unitId=${encodeURIComponent(String(unitId))}`;
  return HttpUtils.get(`${BUSINESS_SYSTEM_API_PREFIX}/active${query}`);
}

export function fetchBusinessSystemOption(id: string) {
  return HttpUtils.get<BusinessSystemOption>(`${BUSINESS_SYSTEM_API_PREFIX}/${encodeURIComponent(id)}`, { skipErrorHandler: true });
}

/** @deprecated Use fetchDataSourceUnitOptions. Kept as a compatibility alias for page integrations. */
export async function fetchDataSourceUnits(): Promise<MasterDataListResponse<DataSourceUnitOption>> {
  return fetchDataSourceUnitOptions();
}

export interface DataSourceOptionRecord {
  id?: string | number;
  value?: string | number;
  name?: string;
  label?: string;
  dbType?: string;
  systemManaged?: boolean;
  [key: string]: unknown;
}

export async function fetchDataSourceOptions(
  dbType: string,
  usage?: 'SOURCE' | 'SINK',
  pluginName?: string,
): Promise<CommonApiResponse<DataSourceOptionRecord[]>> {
  const query = new URLSearchParams({ dbType });
  if (usage) query.set('usage', usage);
  if (pluginName) query.set('pluginName', pluginName);
  return HttpUtils.get(`${DATA_SOURCE_API_PREFIX}/option?${query.toString()}`);
}

export const apiPrefixCatalog = '/api/v1/data-source/catalog';

/**
 * Catalog endpoints used by the non-database exploration workspace. These
 * typed functions sit beside the legacy dataSourceCatalogApi object so new
 * callers do not have to depend on `any` response payloads.
 */
export async function fetchDataSourceCatalogOptions(
  id: string,
): Promise<CommonApiResponse<DataSourceCatalogOption[]>> {
  return HttpUtils.get(`${apiPrefixCatalog}/list/${encodeURIComponent(id)}`);
}

export async function fetchDataSourceCatalogFiles(
  id: string,
  path?: string,
): Promise<CommonApiResponse<DataSourceCatalogFileEntry[]>> {
  const query = path ? `?path=${encodeURIComponent(path)}` : '';
  return HttpUtils.get(`${apiPrefixCatalog}/files/${encodeURIComponent(id)}${query}`);
}

/**
 * Reads one level of the OpenMetadata non-relational asset hierarchy. Topics and
 * search indexes are flat; containers, directories and API collections expose children.
 */
export async function fetchDataExplorationAssets(params: {
  dataSourceId: string;
  parentId?: string;
  parentType?: string;
  pageNo?: number;
  pageSize?: number;
  search?: string;
}): Promise<CommonApiResponse<DataExplorationAssetPage>> {
  const query = new URLSearchParams({
    dataSourceId: params.dataSourceId,
    pageNo: String(params.pageNo || 1),
    pageSize: String(params.pageSize || 50),
  });
  if (params.parentId) query.set('parentId', params.parentId);
  if (params.parentType) query.set('parentType', params.parentType);
  if (params.search) query.set('search', params.search);
  return HttpUtils.get(
    `${DATA_EXPLORATION_API_PREFIX}/assets?${query.toString()}`,
    METADATA_REQUEST_OPTIONS,
  );
}

export async function fetchDataExplorationAsset(
  dataSourceId: string,
  assetId: string,
  assetType: ExplorationAssetType | string,
): Promise<CommonApiResponse<DataExplorationAssetDetail>> {
  const query = new URLSearchParams({ dataSourceId, assetType });
  return HttpUtils.get(
    `${DATA_EXPLORATION_API_PREFIX}/assets/${encodeURIComponent(assetId)}?${query.toString()}`,
    METADATA_REQUEST_OPTIONS,
  );
}

export async function updateDataSourceSampleData(
  id: string,
  enabled: boolean,
): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.post(
    `${DATA_SOURCE_API_PREFIX}/${encodeURIComponent(id)}/sample-data?enabled=${enabled}`,
  );
}

/**
 * Saves the object-storage manifest that turns a plain container into a structured one
 * with a data model. An empty value clears it.
 */
export async function updateDataSourceStorageManifest(
  id: string,
  manifest: string,
): Promise<CommonApiResponse<boolean>> {
  return HttpUtils.post(
    `${DATA_SOURCE_API_PREFIX}/${encodeURIComponent(id)}/storage-manifest`,
    { manifest },
  );
}

export interface FileBrowseEntry {
  name: string;
  path: string;
  type: 'DIRECTORY' | 'FILE' | 'LINK';
}

export interface FileBrowseResult {
  rootPath: string;
  currentPath: string;
  parentPath?: string;
  entries: FileBrowseEntry[];
}

export interface FileFilterPreview {
  pattern: string;
  fullPath: boolean;
  samples: { name: string; matched: boolean }[];
  error?: string;
  patternError?: string;
  sampleError?: string;
}

export const dataSourceCatalogApi = {
  listFiles: (id: string, path?: string): Promise<{ code: number; data: any[]; message?: string }> => {
    const query = path ? `?path=${encodeURIComponent(path)}` : '';
    return HttpUtils.get(`${apiPrefixCatalog}/files/${id}${query}`);
  },

  browseFiles: (id: string, path?: string, signal?: AbortSignal) => {
    const query = path ? `?path=${encodeURIComponent(path)}` : '';
    return HttpUtils.get<FileBrowseResult>(
      `${apiPrefixCatalog}/files/${encodeURIComponent(id)}/browse${query}`,
      { signal, skipErrorHandler: true },
    );
  },

  checkFileFilter: (body: Record<string, unknown>, signal?: AbortSignal) =>
    HttpUtils.post<FileFilterPreview>(`${apiPrefixCatalog}/file-filter/check`, body, {
      signal,
      skipErrorHandler: true,
    }),

  listTable: (id: string): Promise<{ code: number; data: any; message?: string }> => {
    return HttpUtils.get(`${apiPrefixCatalog}/list/${id}`);
  },

  listDatabases: (id: string): Promise<{ code: number; data: any[]; message?: string }> => {
    return HttpUtils.get(`${apiPrefixCatalog}/databases/${encodeURIComponent(id)}`);
  },

  listSchemas: (
    id: string,
    database: string,
  ): Promise<{ code: number; data: any[]; message?: string }> => {
    return HttpUtils.get(
      `${apiPrefixCatalog}/schemas/${encodeURIComponent(id)}?database=${encodeURIComponent(database)}`,
    );
  },

  listTablesByDatabase: (
    id: string,
    database: string,
    schema?: string,
  ): Promise<{ code: number; data: any[]; message?: string }> => {
    const query = new URLSearchParams({ database });
    if (schema) query.set('schema', schema);
    return HttpUtils.get(
      `${apiPrefixCatalog}/tables/${encodeURIComponent(id)}?${query.toString()}`,
    );
  },

  listTableReference: (
    id: string,
    matchMode: any,
    keyword: any,
  ): Promise<{ code: number; data: any[]; message?: string }> => {
    return HttpUtils.get(`${apiPrefixCatalog}/listByMatchMode/${id}?matchMode=${matchMode}&keyword=${keyword}`);
  },

  count: (datasourceId: string, requestBody: any): Promise<{ code: number; data: number; message?: string }> => {
    return HttpUtils.post(`${apiPrefixCatalog}/count/${datasourceId}`, requestBody);
  },

  listColumn: (id: any, requestBody: any): Promise<{ code: number; data: any[]; message?: string }> => {
    return HttpUtils.post(`${apiPrefixCatalog}/column/${id}`, requestBody);
  },

  getTop20Data: (datasourceId: string, requestBody: any): Promise<{ code: number; data: any[]; message?: string }> => {
    return HttpUtils.post(`${apiPrefixCatalog}/getTop20Data/${datasourceId}`, requestBody);
  },

  parseHttpResponse: (
    datasourceId: string,
    requestBody: any,
    options?: RequestOptions,
  ): Promise<{ code: number; data: { status: number; body: string; json: unknown }; message?: string }> => {
    return HttpUtils.post(`${apiPrefixCatalog}/parse-http/${datasourceId}`, requestBody, options);
  },

  buildSqlTemplate: (
    datasourceId: string,
    requestBody: any,
  ): Promise<{ code: number; data: string; message?: string }> => {
    return HttpUtils.post(`${apiPrefixCatalog}/sql-template/${datasourceId}`, requestBody);
  },

  resolveSql: (datasourceId: string, requestBody: any): Promise<{ code: number; data: string; message?: string }> => {
    return HttpUtils.post(`${apiPrefixCatalog}/resolve-sql/${datasourceId}`, requestBody);
  },
};
