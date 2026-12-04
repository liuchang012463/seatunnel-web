export type Direction = 'SOURCE' | 'SINK';
export type OpenManual = (code: string, direction: Direction) => void;

export const categories: Record<string, string> = {
  RELATIONAL: '关系型 JDBC', CDC: 'CDC', MESSAGE_QUEUE: '消息队列', EDGE: '边缘接入',
  API: 'HTTP/API', OLAP: '数仓/搜索', FILE_TRANSFER: '文件与对象存储',
};
