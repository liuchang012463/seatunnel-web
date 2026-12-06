import { displayOwner, normalizeDataSourceList, withoutSystemManagedSources } from '@/pages/data-exploration/shared';
import {
  EXPLORATION_TABLE_PAGE_SIZE, fetchDataExplorationTable, fetchDataExplorationTables, fetchDataSourceAll,
} from '@/pages/data-source/service';
import type { CommonApiResponse, DataExplorationTable, DataExplorationTableDetail } from '@/pages/data-source/types';
import { getDataSourceCategory, normalizeDataSourceType } from '@/constants/dataSourceTaxonomy';
import HttpUtils, { type RequestOptions } from '@/utils/HttpUtils';
import type { TaskKind } from '@/pages/common/workflow/TaskDefinitionView';
import { apiPrefix as batchDefinitions } from '@/pages/batch-link-up/api';
import { apiPrefix as streamingDefinitions } from '@/pages/stream-link-up/api';
import { taskGroupId } from './graph';

export interface LineageSource {
  id: string;
  name: string;
  dbType?: string | null;
}

export interface CatalogSource extends LineageSource {
  ready?: boolean;
  tableCatalog: boolean;
  unitId?: string;
  businessSystemId?: string;
  unitName?: string;
  systemName?: string;
}

export interface LineageAsset {
  id: string;
  dataSourceId: string;
  type: string;
  name: string;
  database?: string | null;
  schema?: string | null;
  fullyQualifiedName: string;
}

export interface LineageTask {
  id: string;
  kind: TaskKind;
  name?: string | null;
  deleted: boolean;
}

export interface TaskSnapshot {
  id: string | number;
  jobName?: string;
  lastJobStatus?: string;
}

export interface LineageLink {
  sourceId: string;
  targetId: string;
  task?: LineageTask | null;
}

export interface Topology {
  sources: LineageSource[];
  assets: LineageAsset[];
  edges: LineageLink[];
  readAt?: string | null;
}

export interface FieldLink {
  sourceId: string;
  targetId: string;
  fromColumn: string;
  toColumn: string;
}

const LINEAGE_URL = '/api/v1/data-source-topology/lineage';
const topologyRequestOptions: RequestOptions = { timeout: 60_000, skipErrorHandler: true };

async function readLineage<T>(url: string, failure: string): Promise<T> {
  const response = await HttpUtils.get<T>(url, topologyRequestOptions);
  if (response?.code !== 0 || !response.data) {
    throw new Error(failure);
  }
  return response.data;
}

export async function fetchTopology() {
  const graph = await readLineage<Topology>(LINEAGE_URL, '读取数据拓扑失败');
  if (!Array.isArray(graph.sources) || !Array.isArray(graph.assets) || !Array.isArray(graph.edges)) {
    throw new Error('数据拓扑响应格式无效');
  }
  return graph;
}

export async function fetchTaskSnapshots(links: LineageLink[], signal: AbortSignal) {
  const tasks = new Map<string, LineageTask>();
  for (const { task } of links) {
    if (task && !task.deleted) tasks.set(taskGroupId(task), task);
  }
  const snapshots = new Map<string, TaskSnapshot>();
  const entries = [...tasks];
  // 最新运行状态在任务列表响应上，按可见任务去重并限制并发，失败只影响对应状态点。
  for (let start = 0; start < entries.length && !signal.aborted; start += 6) {
    await Promise.allSettled(entries.slice(start, start + 6).map(async ([key, task]) => {
      const path = task.kind === 'STREAMING' ? streamingDefinitions : batchDefinitions;
      const response = await HttpUtils.post<{ bizData: TaskSnapshot[] }>(
        `${path}/page`, { id: task.id, pageNo: 1, pageSize: 1 }, { skipErrorHandler: true },
      );
      const snapshot = response?.code === 0
        ? response.data?.bizData?.find(({ id }) => String(id) === task.id) : undefined;
      if (snapshot) snapshots.set(key, snapshot);
    }));
  }
  return snapshots;
}

export function fetchFieldLineage(asset: LineageAsset) {
  const query = new URLSearchParams({ entityType: asset.type, entityId: asset.id });
  return readLineage<FieldLink[]>(`${LINEAGE_URL}/fields?${query}`, '读取字段血缘失败');
}

export type ReadFieldLineage = (asset: LineageAsset) => Promise<FieldLink[]>;

/** 按数据资产缓存字段血缘请求，支持画布同时展开多张表而不重复请求已加载表的字段映射。 */
export function createFieldLineageReader(): ReadFieldLineage {
  const requests = new Map<string, Promise<FieldLink[]>>();
  return (asset) => {
    const existing = requests.get(asset.id);
    if (existing) return existing;
    const request = fetchFieldLineage(asset).catch((error) => {
      requests.delete(asset.id);
      throw error;
    });
    requests.set(asset.id, request);
    return request;
  };
}

export async function readMetadata<T>(request: Promise<CommonApiResponse<T>>) {
  const response = await request;
  if (response?.code !== 0 || !response.data) throw new Error('读取元数据失败');
  return response.data;
}

export async function fetchCatalogSources(): Promise<CatalogSource[]> {
  const records = withoutSystemManagedSources(normalizeDataSourceList(await readMetadata(fetchDataSourceAll())));
  return records.flatMap((record) => {
    if (!record.id || !supportsTableLineage(record.dbType)) return [];
    const { unit, system } = displayOwner(record);
    return [{
      id: String(record.id),
      name: record.name || String(record.id),
      dbType: record.dbType,
      ready: record.metadataSyncStatus === 'READY',
      tableCatalog: true,
      unitId: record.unitId == null ? undefined : String(record.unitId),
      businessSystemId: record.businessSystemId == null ? undefined : String(record.businessSystemId),
      unitName: unit,
      systemName: system,
    }];
  });
}

function supportsTableLineage(dbType?: string | null) {
  return getDataSourceCategory(dbType ?? undefined).key === 'RELATIONAL' || normalizeDataSourceType(dbType) === 'DORIS';
}

export function catalogSources(records: CatalogSource[], topology?: Topology) {
  const linked = new Set(topology?.sources.map(({ id }) => id));
  const sources = new Map(records.filter(({ id, ready }) => ready || linked.has(id)).map((item) => [item.id, item]));
  for (const source of topology?.sources ?? []) {
    if (!sources.has(source.id) && supportsTableLineage(source.dbType)) {
      sources.set(source.id, { ...source, tableCatalog: true });
    }
  }
  return [...sources.values()];
}

export async function fetchSchemaTables(sourceId: string, databaseFqn: string, schemaFqn: string, signal: AbortSignal) {
  const tables = new Map<string, DataExplorationTable>();
  const pageSize = EXPLORATION_TABLE_PAGE_SIZE;
  for (let pageNo = 1; !signal.aborted; pageNo++) {
    const page = await readMetadata(fetchDataExplorationTables(sourceId, databaseFqn, schemaFqn, pageNo, pageSize));
    const previousSize = tables.size;
    for (const table of page.records) tables.set(table.id, table);
    if (tables.size === previousSize || pageNo * pageSize >= page.total) break;
  }
  return [...tables.values()];
}

function fetchTableMetadata(asset: LineageAsset) {
  return readMetadata(fetchDataExplorationTable(asset.dataSourceId, asset.id));
}

export type ReadTableMetadata = typeof fetchTableMetadata;

export function createTableMetadataReader(): ReadTableMetadata {
  const requests = new Map<string, Promise<DataExplorationTableDetail>>();
  return (asset) => {
    const existing = requests.get(asset.id);
    if (existing) return existing;
    // The canvas, field view, and inspector share the same in-flight table read.
    const request = fetchTableMetadata(asset).catch((error) => {
      requests.delete(asset.id);
      throw error;
    });
    requests.set(asset.id, request);
    return request;
  };
}

export async function fetchTableDetails(assets: LineageAsset[], signal: AbortSignal, readTable: ReadTableMetadata) {
  const details = new Map<string, DataExplorationTableDetail>();
  const unavailable = new Set<string>();
  const tables = assets.filter(({ type }) => type === 'table');
  // Wide fan-out should not issue hundreds of profile and metadata reads at once.
  for (let start = 0; start < tables.length && !signal.aborted; start += 8) {
    await Promise.all(tables.slice(start, start + 8).map(async (asset) => {
      try {
        details.set(asset.id, await readTable(asset));
      } catch {
        unavailable.add(asset.id);
      }
    }));
  }
  return { details, unavailable };
}
