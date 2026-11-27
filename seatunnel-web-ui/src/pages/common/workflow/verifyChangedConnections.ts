import { seatunnelClientApi } from '@/pages/client/api';

type Id = string | number;
type CheckedConnections = { clientId?: Id; sourceId?: Id; targetId?: Id };
type Draft = { checkedConnections?: CheckedConnections; sourceType?: any; targetType?: any };
type Endpoint = { dataSourceId?: Id; datasourceId?: Id; connectorType?: string; pluginName?: string; sourceMode?: string };
type Workflow = { nodes?: Array<{ data?: Endpoint & { nodeType?: string; config?: Endpoint } }>; source?: Endpoint; target?: Endpoint; hoconContent?: string };
type Payload = {
  basic?: { clientId?: Id; sourceDataSourceId?: Id; targetDataSourceId?: Id };
  workflow?: Workflow;
  content?: Workflow;
};

/** A return to step 2 records a new snapshot. Untouched historical editors don't require one. */
export async function verifyChangedConnections(draft: Draft, payload: Payload, scene: 'offline' | 'realtime' = 'offline') {
  const checked = draft?.checkedConnections;
  if (!checked) return;

  const workflow = payload.workflow ?? payload.content;
  const sourceNode = workflow?.nodes?.find((node) => node.data?.nodeType === 'source');
  const targetNode = workflow?.nodes?.find((node) => node.data?.nodeType === 'sink');
  const normalizeEndpoint = (node: typeof sourceNode) => node?.data ? { ...node.data, ...node.data.config } : undefined;
  const source = normalizeEndpoint(sourceNode) ?? workflow?.source;
  const target = normalizeEndpoint(targetNode) ?? workflow?.target;
  const clientId = payload.basic?.clientId ?? checked.clientId;
  const pairs = [
    {
      role: 'SOURCE' as const, label: '来源',
      before: checked.sourceId,
      after: source?.sourceMode === 'FILE_RESOURCE' || source?.sourceMode === 'WEB_UPLOAD'
        ? undefined : source?.dataSourceId ?? source?.datasourceId ?? payload.basic?.sourceDataSourceId,
      endpoint: source,
      type: draft.sourceType,
    },
    {
      role: 'SINK' as const, label: '去向',
      before: checked.targetId,
      after: target?.dataSourceId ?? target?.datasourceId ?? payload.basic?.targetDataSourceId,
      endpoint: target,
      type: draft.targetType,
    },
  ];
  await Promise.all(pairs.filter(({ before, after }) => after && (
    String(after) !== String(before) || String(clientId) !== String(checked.clientId)
  )).map(async ({ role, label, after, endpoint, type }) => {
    if (!clientId) throw new Error('请选择引接引擎后重新测试连接');
    const extra = scene === 'realtime' ? { linkType: 'REALTIME', roleScene: role === 'SOURCE' ? 'REALTIME_SOURCE' : 'REALTIME_SINK' } : {};
    const response = await seatunnelClientApi.verifyDatasource(String(clientId), {
      datasourceId: after!,
      connectorType: endpoint?.connectorType || type?.connectorType,
      pluginName: endpoint?.pluginName || type?.pluginName,
      role,
      scene,
      triggerMode: 'MANUAL',
      forceRefresh: true,
      ...extra,
    });
    if (response?.code !== 0 || !response.data?.success) {
      throw new Error(`${label}连接重新测试未通过，请检查数据源或返回上一步`);
    }
  }));
}
