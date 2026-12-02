import type { Mapping } from '@/services/protocol';
import type { Edge, Node } from 'reactflow';
import { createTransformNode, createWorkflowEdge } from './graph';

export interface GovernanceGraph { nodes: Node[]; edges: Edge[] }
export interface MappingHandle { apply: (mappings: Mapping[]) => void }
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

function reaches(edges: Edge[], source: string, target: string): boolean {
  const pending = [source];
  const visited = new Set<string>();
  while (pending.length) {
    const current = pending.pop()!;
    if (current === target) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    edges.forEach((edge) => { if (edge.source === current) pending.push(edge.target); });
  }
  return false;
}

export function applyGovernanceMappings(graph: GovernanceGraph, mappings: Mapping[]): GovernanceGraph {
  const active = mappings.filter((rule) => rule.enabled !== false);
  if (!active.length) throw new Error('规则没有启用的字段映射');
  const source = graph.nodes.filter((node) => node.data?.nodeType === 'source');
  const sink = graph.nodes.filter((node) => node.data?.nodeType === 'sink');
  if (source.length !== 1 || sink.length !== 1) throw new Error('请选择有一个来源和一个去向的单表工作流');
  const [sourceNode] = source;
  const [sinkNode] = sink;
  const fields = sourceFieldNames(graph.nodes);
  const missing = fields.length ? active.find((item) => !fields.includes(item.sourceField)) : undefined;
  if (missing) throw new Error('来源不包含字段「' + missing.sourceField + '」，请核对规则版本或源表结构');

  const candidates = graph.nodes.filter((node) => node.data?.componentType === 'FIELDMAPPER'
    && reaches(graph.edges, sourceNode.id, node.id) && reaches(graph.edges, node.id, sinkNode.id));
  if (candidates.length > 1) throw new Error('当前链路有多个字段映射节点，无法确定应更新哪一个');

  let nodes = graph.nodes;
  let edges = graph.edges;
  let mapper = candidates[0];
  if (!mapper) {
    const incoming = edges.filter((edge) => edge.target === sinkNode.id && reaches(edges, sourceNode.id, edge.source));
    if (incoming.length !== 1) throw new Error('请先连接来源和去向，或在当前链路中添加字段映射节点');
    const upstream = nodes.find((node) => node.id === incoming[0].source);
    if (!upstream) throw new Error('无法定位字段映射的上游节点');
    mapper = createTransformNode({ label: '字段映射', componentType: 'FIELDMAPPER', iconType: 'braces',
      position: { x: (upstream.position.x + sinkNode.position.x) / 2, y: (upstream.position.y + sinkNode.position.y) / 2 } });
    nodes = [...nodes, mapper];
    edges = [...edges.filter((edge) => edge.id !== incoming[0].id),
      createWorkflowEdge(upstream.id, mapper.id), createWorkflowEdge(mapper.id, sinkNode.id)];
  }

  const mapperId = mapper.id;
  const upstreamIds = edges.filter((edge) => edge.target === mapperId).map((edge) => edge.source);
  const upstream = nodes.find((node) => node.id === upstreamIds[0]);
  if (upstreamIds.length !== 1 || !upstream) throw new Error('字段映射必须有一个上游节点');
  const inputSchema = upstream.data?.meta?.outputSchema || [];
  const pluginInput = upstream.data?.config?.pluginOutput || upstream.data?.pluginOutput || upstream.id;
  const configuredOutput = mapper.data?.config?.pluginOutput;
  const pluginOutput = configuredOutput && configuredOutput !== pluginInput ? configuredOutput : mapperId;
  const outputSchema = active.map((row) => {
    const inputField = inputSchema.find((field: { name: string }) => field.name === row.sourceField);
    return { ...inputField, name: row.targetField, type: row.targetType || inputField?.type || 'STRING',
      originFieldName: row.sourceField };
  });
  const downstream = new Set(edges.filter((edge) => edge.source === mapperId).map((edge) => edge.target));
  return {
    edges,
    nodes: nodes.map((node) => node.id === mapperId ? {
      ...node,
      data: {
        ...node.data,
        config: { ...node.data?.config, pluginInput, pluginOutput, passThroughUnmapped: false,
          mappings: active.map(({ sourceField, targetField, targetType, expression }, index) => ({
            id: mapperId + '-rule-' + index, sourceField, targetField, targetType, expression, enabled: true,
          })),
        },
        meta: { ...node.data?.meta, inputSchema, outputSchema, schemaStatus: 'success', schemaError: '' },
      },
    } : downstream.has(node.id) ? {
      ...node, data: { ...node.data, config: { ...node.data?.config, pluginInput: pluginOutput },
        meta: { ...node.data?.meta, inputSchema: outputSchema } },
    } : node.id === upstream.id && !node.data?.config?.pluginOutput ? {
      ...node, data: { ...node.data, config: { ...node.data?.config, pluginOutput: pluginInput } },
    } : node),
  };
}
