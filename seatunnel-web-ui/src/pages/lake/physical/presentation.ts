import { relationSchemaMode } from '../components/LakeStatus';

// Match the source types already supported by the physical ingestion entry.
export const PHYSICAL_SOURCE_TYPES = ['MYSQL', 'POSTGRE_SQL', 'ORACLE', 'JDBC', 'DORIS', 'DAMENG', 'KINGBASE', 'VASTBASE'];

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
