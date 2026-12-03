import type { Edge, Node } from 'reactflow';

export interface GovernanceGraph { nodes: Node[]; edges: Edge[] }
export interface WorkflowEndpoint { dbType?: string; value?: string; pluginName?: string; connectorType?: string; sourceMode?: string }

export function protocolCode(endpoint?: WorkflowEndpoint | string): string {
  const data = typeof endpoint === 'string' ? { dbType: endpoint } : endpoint;
  const plugin = (data?.pluginName || data?.connectorType || '').trim().toUpperCase();
  const aliases: Record<string, string> = {
    MINIO: 'S3', S3FILE: 'S3', FTPFILE: 'FTP', SFTPFILE: 'SFTP',
    POSTGRESQL: 'POSTGRE_SQL', POSTGRES: 'POSTGRE_SQL', 'POSTGRES-CDC': 'POSTGRESQL-CDC',
  };
  if (['MYSQL-CDC', 'POSTGRES-CDC', 'POSTGRESQL-CDC', 'S3FILE', 'FTPFILE', 'SFTPFILE',
    'KAFKA', 'HTTP', 'DORIS', 'ELASTICSEARCH'].includes(plugin)) return aliases[plugin] || plugin;
  const code = String(data?.dbType || data?.value || plugin.replace(/^JDBC-/, '')).trim().toUpperCase();
  return aliases[code] || code;
}

/** Saved workflows may contain only nodes and edges, without the wizard's endpoint summary. */
export function workflowEndpoint(nodes: Node[], role: 'source' | 'sink'): WorkflowEndpoint | undefined {
  const data = nodes.find((node) => node.data?.nodeType === role)?.data;
  if (!data) return undefined;
  const endpoint = {
    dbType: data.config?.dbType || data.dbType,
    pluginName: data.config?.pluginName || data.pluginName,
    connectorType: data.config?.connectorType || data.connectorType,
    sourceMode: data.config?.sourceMode || data.sourceMode,
  };
  return protocolCode(endpoint) || endpoint.sourceMode ? endpoint : undefined;
}

export function sourceFieldNames(nodes: Node[]): string[] {
  const result = new Set<string>();
  for (const node of nodes.filter((item) => item.data?.nodeType === 'source')) {
    const schema = node.data.meta?.outputSchema;
    if (Array.isArray(schema)) {
      schema.forEach((field) => { if (typeof field?.name === 'string') result.add(field.name); });
    }
    const columns = node.data.config?.schema?.fields;
    if (columns && typeof columns === 'object' && !Array.isArray(columns)) {
      Object.keys(columns).forEach((column) => result.add(column));
    }
  }
  return [...result];
}
