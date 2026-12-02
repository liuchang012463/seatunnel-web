/** Non-relational data sources explored from OpenMetadata assets, not the table profiler. */
export const ASSET_EXPLORATION_DB_TYPES = [
  'KAFKA',
  'ELASTICSEARCH',
  'HTTP',
  'MINIO',
  'S3',
  'FTP',
  'SFTP',
] as const;

export type AssetExplorationDbType = (typeof ASSET_EXPLORATION_DB_TYPES)[number];

export function normalizeExplorationDbType(dbType?: string): string {
  return String(dbType || '').trim().toUpperCase().replace(/-/g, '_');
}

export function isAssetExplorationDbType(dbType?: string): boolean {
  return (ASSET_EXPLORATION_DB_TYPES as readonly string[])
    .includes(normalizeExplorationDbType(dbType));
}

