import { seatunnelClientApi } from '@/pages/client/api';
import { verifyChangedConnections } from './verifyChangedConnections';

jest.mock('@/pages/client/api', () => ({ seatunnelClientApi: { verifyDatasource: jest.fn() } }));

const verify = jest.mocked(seatunnelClientApi.verifyDatasource);
const draft = { checkedConnections: { clientId: '9', sourceId: '101', targetId: '102' } };

beforeEach(() => verify.mockReset());

test('does not repeat tests for unchanged form bindings or for historical tasks', async () => {
  const basic = { clientId: 9, sourceDataSourceId: 101, targetDataSourceId: 102 };
  await verifyChangedConnections(draft, { basic });
  await verifyChangedConnections({}, { basic: { ...basic, targetDataSourceId: 'old-target' } });
  expect(verify).not.toHaveBeenCalled();
});

test('tests only changed bindings and preserves realtime validation rules', async () => {
  verify.mockResolvedValue({ code: 0, data: { success: true } } as Awaited<ReturnType<typeof verify>>);
  await verifyChangedConnections(draft, {
    basic: { clientId: 9 },
    workflow: { nodes: [
      { data: { nodeType: 'source', config: { dataSourceId: 101 } } },
      { data: { nodeType: 'sink', config: { dataSourceId: 803, pluginName: 'Jdbc', connectorType: 'Jdbc' } } },
    ] },
  }, 'realtime');
  expect(verify).toHaveBeenCalledTimes(1);
  expect(verify).toHaveBeenCalledWith('9', expect.objectContaining({
    datasourceId: 803, role: 'SINK', scene: 'realtime', roleScene: 'REALTIME_SINK', forceRefresh: true,
  }));
});

test('blocks save on a failed changed connector without testing managed files', async () => {
  verify.mockResolvedValue({ code: 0, data: { success: false } } as Awaited<ReturnType<typeof verify>>);
  await expect(verifyChangedConnections(draft, {
    basic: { clientId: '18' },
    workflow: { nodes: [
      { data: { nodeType: 'source', config: { sourceMode: 'FILE_RESOURCE', dataSourceId: 'hidden' } } },
      { data: { nodeType: 'sink', config: { dataSourceId: '102' } } },
    ] },
  })).rejects.toThrow('去向连接重新测试未通过');
  expect(verify).toHaveBeenCalledTimes(1);
});
