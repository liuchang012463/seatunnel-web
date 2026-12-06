import type { Protocol, ProtocolDirection } from '@/services/protocol';
import { DATA_SOURCE_CATEGORIES, dataSourceTypeLabel, getDataSourceCategory } from '@/constants/dataSourceTaxonomy';

export type Direction = ProtocolDirection;
export type OpenManual = (code: string, direction: Direction) => void;

export const typeLabels: Record<Direction, string> = { SOURCE: 'Source', SINK: 'Sink', TRANSFORM: 'Transform', ENV: 'Env' };
export const categories = DATA_SOURCE_CATEGORIES;

export function categoryOf(protocol: Protocol) {
  // EdgeSocket is a transport, not a data-source family. Keep its capability while grouping it under 其他.
  if (protocol.category === 'EDGE') return 'OTHER';
  if (protocol.category === 'CDC') return 'RELATIONAL';
  return dataSourceTypeLabel(protocol.code) !== '未知类型' ? getDataSourceCategory(protocol.code).key
    : categories.find(({ key }) => key === protocol.category)?.key ?? 'OTHER';
}

export const compatibleVersion = (protocol: Protocol) => String(protocol.parameters?.compatibleVersions || protocol.defaultVersion || '—');
export const modesOf = (protocol: Protocol) => (protocol.parameters?.supportedModes || []) as string[];
