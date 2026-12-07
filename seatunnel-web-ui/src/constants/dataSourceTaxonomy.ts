import { ENABLE_ALL_TARGET_DATASOURCES } from '../config/featureFlags';

/**
 * 数据源分类。
 * 图数据库、时序数据库尚未接入 SeaTunnel 连接器：见 PLANNED_DATA_SOURCE_CATEGORIES。
 * 接入步骤：在 DATA_SOURCE_REGISTRY 增加条目（category 用对应 key）→ 登记对应的分类元数据。
 */
export type DataSourceCategoryKey =
  | 'RELATIONAL'
  | 'OLAP'
  | 'MESSAGE_QUEUE'
  | 'FILE_TRANSFER'
  | 'API'
  | 'OTHER'
  | 'GRAPH'
  | 'TIME_SERIES';

/** 规划中分类：无 REGISTRY 条目时不出现在管理页分类页签 */
export const PLANNED_DATA_SOURCE_CATEGORIES = [
  { key: 'GRAPH' as const, label: '图数据库', note: '待接入图数据库连接器（如 Neo4j 等）' },
  { key: 'TIME_SERIES' as const, label: '时序数据库', note: '待接入时序库连接器（如 InfluxDB、TDengine 等）' },
];

export interface DataSourceRegistryItem {
  dbType: string;
  label: string;
  category: DataSourceCategoryKey;
  connectorType: string;
  pluginName?: string;
  /** Management views preserve legacy capability when omitted; task selectors keep explicit-true behavior. */
  source?: boolean;
  sink?: boolean;
  realtime?: boolean;
  taskSelector?: boolean;
  creatable?: boolean;
  /** 能通过物理入湖的 OpenMetadata 表解析。 */
  physicalLakeSource?: boolean;
  /** SeaTunnel EdgeSocket 云端任务已支持的去向连接器。 */
  cloudEdgeTarget?: boolean;
}

export type DataSourceUsageRole = 'SOURCE' | 'SINK';

/** Missing connector metadata preserves legacy usage; only explicit false disables it. */
export function supportsDataSourceUsage(
  item: Pick<DataSourceRegistryItem, 'source' | 'sink'> | undefined,
  usage: DataSourceUsageRole,
): boolean {
  if (!item) return false;
  return usage === 'SOURCE' ? item.source !== false : item.sink !== false;
}

export function filterDataSourceTypesByUsage<T extends DataSourceRegistryItem>(
  items: readonly T[],
  usage: DataSourceUsageRole,
): T[] {
  return items.filter((item) => supportsDataSourceUsage(item, usage));
}

export interface DataSourceCategory {
  key: DataSourceCategoryKey;
  label: string;
  icon: DataSourceCategoryIcon;
  color: string;
  dbTypes: string[];
}

/**
 * 引接任务「数据同步方式」下拉顺序跟注册表一致。
 * 常用国产库（达梦 / 金仓 / 海量）靠前，默认选中达梦。
 */
export const DATA_SOURCE_REGISTRY: DataSourceRegistryItem[] = [
  { dbType: 'DAMENG', label: '达梦（Dameng）', category: 'RELATIONAL', connectorType: 'Jdbc', pluginName: 'JDBC-DAMENG', source: true, sink: true, taskSelector: true, physicalLakeSource: true, cloudEdgeTarget: true },
  { dbType: 'KINGBASE', label: '人大金仓（Kingbase）', category: 'RELATIONAL', connectorType: 'Jdbc', pluginName: 'JDBC-KINGBASE', source: true, sink: true, taskSelector: true, physicalLakeSource: true, cloudEdgeTarget: true },
  { dbType: 'VASTBASE', label: '海量（Vastbase）', category: 'RELATIONAL', connectorType: 'Jdbc', pluginName: 'JDBC-VASTBASE', source: true, sink: true, taskSelector: true, physicalLakeSource: true, cloudEdgeTarget: true },
  { dbType: 'MYSQL', label: 'MySQL', category: 'RELATIONAL', connectorType: 'Jdbc', pluginName: 'JDBC-MYSQL', source: true, sink: true, taskSelector: true, physicalLakeSource: true, cloudEdgeTarget: true },
  { dbType: 'POSTGRE_SQL', label: 'PostgreSQL', category: 'RELATIONAL', connectorType: 'Jdbc', pluginName: 'JDBC-POSTGRESQL', source: true, sink: true, taskSelector: true, physicalLakeSource: true, cloudEdgeTarget: true },
  { dbType: 'ORACLE', label: 'Oracle', category: 'RELATIONAL', connectorType: 'Jdbc', pluginName: 'JDBC-ORACLE', source: true, sink: true, taskSelector: true, physicalLakeSource: true, cloudEdgeTarget: true },
  { dbType: 'ZEONEDB', label: 'ZeoneDB-D', category: 'RELATIONAL', connectorType: 'Jdbc', pluginName: 'JDBC-POSTGRESQL', source: true, sink: true, taskSelector: true, physicalLakeSource: true, cloudEdgeTarget: true },
  { dbType: 'JDBC', label: 'JDBC', category: 'RELATIONAL', connectorType: 'Jdbc', pluginName: 'JDBC-JDBC', source: true, sink: true, taskSelector: true, physicalLakeSource: true, cloudEdgeTarget: true },
  { dbType: 'DORIS', label: 'Doris', category: 'OLAP', connectorType: 'Doris', pluginName: 'DORIS', source: true, sink: true, taskSelector: true, physicalLakeSource: true, cloudEdgeTarget: true },
  { dbType: 'ELASTICSEARCH', label: 'Elasticsearch', category: 'OLAP', connectorType: 'Elasticsearch', pluginName: 'ELASTICSEARCH', source: true, sink: true, realtime: true, taskSelector: true, cloudEdgeTarget: true },
  { dbType: 'KAFKA', label: 'Kafka', category: 'MESSAGE_QUEUE', connectorType: 'Kafka', pluginName: 'KAFKA', source: true, sink: true, realtime: true, taskSelector: true, cloudEdgeTarget: true },
  { dbType: 'FTP', label: 'FTP', category: 'FILE_TRANSFER', connectorType: 'FtpFile' },
  { dbType: 'SFTP', label: 'SFTP', category: 'FILE_TRANSFER', connectorType: 'SftpFile' },
  { dbType: 'S3', label: 'Amazon S3', category: 'FILE_TRANSFER', connectorType: 'S3File' },
  { dbType: 'MINIO', label: 'MinIO', category: 'FILE_TRANSFER', connectorType: 'S3File' },
  { dbType: 'HTTP', label: 'HTTP / API', category: 'API', connectorType: 'Http', pluginName: 'HTTP', source: true, sink: false, realtime: true, taskSelector: true },
  { dbType: 'H2', label: 'H2', category: 'OTHER', connectorType: 'Jdbc', creatable: false },
];

/** 新建离线引接任务默认来源（达梦） */
export const DEFAULT_TASK_DATASOURCE_TYPE = {
  dbType: 'DAMENG',
  connectorType: 'Jdbc',
  pluginName: 'JDBC-DAMENG',
} as const;

/**
 * 新建实时引接任务默认来源（MySQL-CDC）。
 * 实时任务只接受 CDC/消息/HTTP 等实时源，不能复用离线的达梦默认值。
 */
export const DEFAULT_REALTIME_SOURCE_TYPE = {
  dbType: 'MYSQL',
  // connectorType 会作为 SeaTunnel HOCON 插件块名使用，CDC 必须写 MySQL-CDC。
  connectorType: 'MySQL-CDC',
  pluginName: 'MYSQL-CDC',
} as const;

/**
 * 引接任务「去向」仅开放 ZeoneDB-D / 海量。
 * 顺序：ZeoneDB-D → 海量；新建任务默认使用 ZeoneDB-D。
 */
export const TASK_TARGET_DB_TYPES = ['ZEONEDB', 'VASTBASE'] as const;

export function availableTargetDataSourceTypes(
  enableAll = ENABLE_ALL_TARGET_DATASOURCES,
): DataSourceRegistryItem[] {
  const writable = DATA_SOURCE_REGISTRY.filter((item) => item.sink === true);
  if (enableAll) return writable;
  return TASK_TARGET_DB_TYPES.flatMap((dbType) => writable.filter((item) => item.dbType === dbType));
}

export function supportsManagedDataSourceUsage(
  item: DataSourceRegistryItem | undefined,
  usage: DataSourceUsageRole,
  pinnedSinkDbType?: string,
): boolean {
  // 专用向导可内联创建已指定协议的去向，但不扩大数据源管理页的开放范围。
  if (usage !== 'SINK' || (pinnedSinkDbType && pinnedSinkDbType === item?.dbType)) {
    return supportsDataSourceUsage(item, usage);
  }
  return availableTargetDataSourceTypes().some((type) => type.dbType === item?.dbType);
}

export const DEFAULT_TASK_TARGET_DATASOURCE_TYPE = {
  dbType: 'ZEONEDB',
  connectorType: 'Jdbc',
  pluginName: 'JDBC-POSTGRESQL',
} as const;

/** JDBC-backed task sources that expose database-first metadata. */
export const DATABASE_SCOPE_DATA_SOURCE_TYPES = new Set([
  'JDBC',
  'MYSQL',
  'ORACLE',
  'POSTGRE_SQL',
  'ZEONEDB',
  'VASTBASE',
  'KINGBASE',
  'DAMENG',
  'DORIS',
]);

/** Sources with a schema layer below the selected database. */
export const SCHEMA_SCOPE_DATA_SOURCE_TYPES = new Set([
  'JDBC',
  'ORACLE',
  'POSTGRE_SQL',
  'ZEONEDB',
  'VASTBASE',
  'KINGBASE',
  'DAMENG',
]);

export function supportsDatabaseScope(dbType?: string): boolean {
  return DATABASE_SCOPE_DATA_SOURCE_TYPES.has(String(dbType || '').toUpperCase());
}

export function supportsSchemaScope(dbType?: string): boolean {
  return SCHEMA_SCOPE_DATA_SOURCE_TYPES.has(String(dbType || '').toUpperCase());
}

/** 图数据库、时序数据库在实际接入后再进入这些筛选项。 */
export type DataSourceCategoryIcon = 'database' | 'analytics' | 'queue' | 'storage' | 'api' | 'other';
const CATEGORY_META: ReadonlyArray<Omit<DataSourceCategory, 'dbTypes'>> = [
  { key: 'RELATIONAL', label: '关系型数据库', icon: 'database', color: '#22d3ee' },
  { key: 'OLAP', label: 'OLAP 数据库', icon: 'analytics', color: '#60a5fa' },
  { key: 'MESSAGE_QUEUE', label: '消息队列', icon: 'queue', color: '#4ade80' },
  { key: 'FILE_TRANSFER', label: '文件与对象存储', icon: 'storage', color: '#fbbf24' },
  { key: 'API', label: 'API 服务', icon: 'api', color: '#c084fc' },
  { key: 'OTHER', label: '其他', icon: 'other', color: '#94a3b8' },
];

export const ALL_DATA_SOURCE_CATEGORY_LABEL = '全部类型';

/** API、逻辑入湖 adapter、历史地址及统计快照可能使用同一类型的旧拼写。 */
const TYPE_ALIASES: ReadonlyMap<string, string> = new Map([
  ['POSTGRESQL', 'POSTGRE_SQL'], ['POSTGRES', 'POSTGRE_SQL'], ['PG', 'POSTGRE_SQL'],
  ['POSTGRESQL_CDC', 'POSTGRE_SQL'], ['POSTGRE_SQL_CDC', 'POSTGRE_SQL'],
  ['MYSQL_CDC', 'MYSQL'], ['DM', 'DAMENG'], ['DM8', 'DAMENG'],
  ['ZEONEDB_D', 'ZEONEDB'], ['ES', 'ELASTICSEARCH'], ['HTTPS', 'HTTP'], ['API', 'HTTP'], ['REST', 'HTTP'],
]);

/** 已保存任务的来源值与握手协议仅用于显示，不出现在数据源新建选项中。 */
const DISPLAY_ONLY_TYPES: Record<string, { label: string; category: DataSourceCategoryKey }> = {
  FILE_RESOURCE: { label: '平台文件库', category: 'FILE_TRANSFER' },
  WEB_UPLOAD: { label: '本地文件', category: 'FILE_TRANSFER' },
  LOCAL_FILE: { label: '本地文件', category: 'FILE_TRANSFER' },
  FILE: { label: '本地文件', category: 'FILE_TRANSFER' },
  EDGESOCKET: { label: 'EdgeSocket', category: 'OTHER' },
};

export function normalizeDataSourceType(dbType?: string | null): string {
  const key = String(dbType || '').trim().toUpperCase().replace(/[ -]+/g, '_');
  return TYPE_ALIASES.get(key) ?? key;
}

/** 连接器副标题用协议说明，不暴露内部代码（DESIGN.md §4.8）。 */
const CONNECTOR_TYPE_LABELS: Record<string, string> = {
  Jdbc: 'JDBC 通用连接',
  FtpFile: 'FTP 文件同步',
  SftpFile: 'SFTP 文件同步',
  S3File: 'S3 协议对象存储',
  Kafka: 'Kafka 消息队列',
  Http: 'HTTP 接口',
  Elasticsearch: 'Elasticsearch 引擎',
  Doris: 'Doris OLAP',
};

export function getConnectorTypeLabel(connectorType?: string, fallback = '数据源连接器'): string {
  if (!connectorType) {
    return fallback;
  }
  return CONNECTOR_TYPE_LABELS[connectorType] || connectorType;
}

export const DATA_SOURCE_CATEGORIES: DataSourceCategory[] = CATEGORY_META.map((category) => ({
  ...category,
  dbTypes: DATA_SOURCE_REGISTRY.filter((item) => item.category === category.key).map((item) => item.dbType),
}));

const categoryByKey = new Map(DATA_SOURCE_CATEGORIES.map((category) => [category.key, category]));
const registryByType = new Map(DATA_SOURCE_REGISTRY.map((item) => [item.dbType, item]));

export function dataSourceCategoryLabel(key?: string, fallback = '其他'): string {
  return categoryByKey.get(key as DataSourceCategoryKey)?.label ?? fallback;
}

export function getDataSourceCategory(dbType?: string | null): DataSourceCategory {
  const normalized = normalizeDataSourceType(dbType);
  const category = registryByType.get(normalized)?.category ?? DISPLAY_ONLY_TYPES[normalized]?.category ?? 'OTHER';
  return categoryByKey.get(category)!;
}

export function dataSourceTypeLabel(dbType?: string | null): string {
  const normalized = normalizeDataSourceType(dbType);
  return registryByType.get(normalized)?.label ?? DISPLAY_ONLY_TYPES[normalized]?.label ?? '未知类型';
}

export type DataSourceCategoryFilterOption = Pick<DataSourceCategory, 'label' | 'dbTypes'> & {
  key: DataSourceCategoryKey | 'ALL';
};

export function buildCategoryFilterOptions(
  allowedDbTypes?: readonly string[],
  includeAll = true,
): DataSourceCategoryFilterOption[] {
  const permitted = allowedDbTypes ? [...new Set(allowedDbTypes.map(normalizeDataSourceType))] : undefined;
  const categories = permitted
    ? DATA_SOURCE_CATEGORIES.map((category) => ({
        ...category,
        dbTypes: permitted.filter((type) => getDataSourceCategory(type).key === category.key),
      })).filter((category) => category.dbTypes.length > 0)
    : DATA_SOURCE_CATEGORIES;
  return includeAll ? [
    { key: 'ALL', label: ALL_DATA_SOURCE_CATEGORY_LABEL, dbTypes: categories.flatMap((item) => item.dbTypes) },
    ...categories,
  ] : categories;
}

export function groupDataSourcesByCategory<T extends { dbType?: string | null }>(
  records: readonly T[],
): Array<{ category: DataSourceCategory; records: T[] }> {
  const buckets = new Map<DataSourceCategoryKey, T[]>();
  records.forEach((record) => {
    const category = getDataSourceCategory(record.dbType);
    const group = buckets.get(category.key);
    if (group) group.push(record);
    else buckets.set(category.key, [record]);
  });
  return DATA_SOURCE_CATEGORIES.flatMap((category) => {
    const recordsInCategory = buckets.get(category.key);
    return recordsInCategory ? [{ category, records: recordsInCategory }] : [];
  });
}

export function buildGroupedDataSourceOptions(
  allowedDbTypes: readonly string[] = DATA_SOURCE_REGISTRY.map(({ dbType }) => dbType),
) {
  return buildCategoryFilterOptions(allowedDbTypes, false).map(({ label, dbTypes }) => ({
    label,
    options: dbTypes.map((value) => ({ value, label: dataSourceTypeLabel(value) })),
  }));
}

export function aggregateByDataSourceCategory(
  items: readonly { dbType?: string | null; count: number }[],
) {
  return groupDataSourcesByCategory(items).map(({ category, records }) => ({
    ...category,
    count: records.reduce((total, row) => total + row.count, 0),
  }));
}
