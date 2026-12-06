import { DATA_SOURCE_REGISTRY } from '@/constants/dataSourceTaxonomy';
import { relationSchemaMode } from '../components/LakeStatus';

// Match the source types already supported by the physical ingestion entry.
export const PHYSICAL_SOURCE_TYPES = DATA_SOURCE_REGISTRY
  .filter(({ physicalLakeSource }) => physicalLakeSource).map(({ dbType }) => dbType);

const schemaModeLabels: Record<string, string> = {
  CREATE_SCHEMA_WHEN_NOT_EXIST: '不存在则创建',
  RECREATE_SCHEMA: '重新创建',
  ERROR_WHEN_SCHEMA_NOT_EXIST: '不存在则报错',
  IGNORE: '忽略',
};

export function relationSchemaModeLabel(relation: Parameters<typeof relationSchemaMode>[0]): string {
  const value = relationSchemaMode(relation);
  return value ? schemaModeLabels[value] || '其他策略' : '未记录';
}

const runtimeLabels: Record<string, string> = { BATCH: '批量', STREAMING: '实时' };
const scopeLabels: Record<string, string> = { TABLE: '单表', NAMESPACE: '整库' };

export const relationRuntimeLabel = (type?: string) => type ? runtimeLabels[type] || '其他类型' : '未记录';
export const relationScopeLabel = (scope?: string) => scope ? scopeLabels[scope] || '其他范围' : '未记录';
