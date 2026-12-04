import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProtocolDocTab from './ProtocolDocTab';
import { getData } from '@/services/protocol';
type Protocol = import('@/services/protocol').Protocol;
jest.mock('@/services/protocol', () => ({ protocolBase: '/api/v1/protocols', getData: jest.fn() }));

test('EdgeSocket remains Source-only and copies actual HOCON parameter names and example', async () => {
  const example = 'source { EdgeSocket { port = 9999, token = "<token>", packet_mode = "PACKET" } }';
  (getData as jest.Mock).mockResolvedValue({ direction: 'SOURCE', parameters: [{ paramName: 'queue_full_retry_after_ms', paramDesc: '背压等待时间', paramType: 'int', requiredFlag: 0, defaultValue: '500' }], hoconExample: example });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: jest.fn().mockResolvedValue(undefined) } });
  render(React.createElement(ProtocolDocTab, { protocol: { id: 18, code: 'EDGESOCKET', name: 'EdgeSocket', supportSource: true, supportSink: false, connectorName: 'EdgeSocket' } as Protocol, direction: 'SOURCE', onDirection: jest.fn() }));
  await waitFor(() => expect(screen.getByText('queue_full_retry_after_ms')).toBeTruthy());
  const sink = screen.getByText('Sink（去向配置）').closest('label'); expect(sink?.className).toContain('disabled');
  fireEvent.click(screen.getByText('复制 HOCON'));
  await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(example));
  expect(getData).toHaveBeenCalledWith('/api/v1/protocols/18/params?direction=SOURCE');
});

test('loads sink documentation directly without requesting Source', async () => {
  (getData as jest.Mock).mockClear().mockResolvedValue({ direction: 'SINK', parameters: [], hoconExample: 'sink { Jdbc {} }' });
  render(React.createElement(ProtocolDocTab, { protocol: { id: 5, code: 'MYSQL', name: 'MySQL', supportSource: true, supportSink: true } as Protocol, direction: 'SINK', onDirection: jest.fn() }));
  await waitFor(() => expect(getData).toHaveBeenCalledWith('/api/v1/protocols/5/params?direction=SINK'));
  expect(getData).not.toHaveBeenCalledWith('/api/v1/protocols/5/params?direction=SOURCE');
});

test('shows Env settings without connector direction controls', async () => {
  (getData as jest.Mock).mockResolvedValue({
    direction: 'ENV', parameters: [{ paramName: 'checkpoint.interval', paramDesc: '两次保存任务进度之间的毫秒数' }],
    hoconExample: 'env { checkpoint.interval = 30000 }',
  });
  render(React.createElement(ProtocolDocTab, {
    component: { code: 'ENV', name: 'Env 全局运行环境', direction: 'ENV', defaultVersion: '3.0.0', modes: ['批量', '实时'] },
    direction: 'ENV',
  }));
  expect(await screen.findByText('两次保存任务进度之间的毫秒数')).toBeTruthy();
  expect(screen.queryByText('Source（来源配置）')).toBeNull();
  expect(getData).toHaveBeenCalledWith('/api/v1/protocols/components/ENV/params');
});
