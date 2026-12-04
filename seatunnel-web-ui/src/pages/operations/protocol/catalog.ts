import type { Protocol, ProtocolDirection } from '@/services/protocol';
import { DATA_SOURCE_CATEGORIES } from '../../data-source/dataSourceRegistry';

export type Direction = ProtocolDirection;
export type OpenManual = (code: string, direction: Direction) => void;

export const typeLabels: Record<Direction, string> = { SOURCE: 'Source', SINK: 'Sink', TRANSFORM: 'Transform', ENV: 'Env' };
export const categories = [
  ...DATA_SOURCE_CATEGORIES.filter(({ key }) => key !== 'OTHER').map(({ key, label }) => ({ key, label })),
  { key: 'EDGE', label: '边缘接入' },
];

export function categoryOf(protocol: Protocol) {
  // CDC 在后端目录是独立能力分类，展示时与数据源管理中的关系库对齐。
  return protocol.category === 'CDC' ? 'RELATIONAL' : protocol.category;
}

export const compatibleVersion = (protocol: Protocol) => String(protocol.parameters?.compatibleVersions || protocol.defaultVersion || '—');
export const modesOf = (protocol: Protocol) => (protocol.parameters?.supportedModes || []) as string[];
