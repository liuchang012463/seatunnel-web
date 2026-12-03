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
  render(React.createElement(ProtocolDocTab, { protocols: [{ id: 18, code: 'EDGESOCKET', name: 'EdgeSocket', supportSource: true, supportSink: false, connectorName: 'EdgeSocket' } as Protocol] }));
  await waitFor(() => expect(screen.getByText('queue_full_retry_after_ms')).toBeTruthy());
  const sink = screen.getByText('Sink（去向配置）').closest('label'); expect(sink?.className).toContain('disabled');
  fireEvent.click(screen.getByText('复制 HOCON'));
  await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(example));
  expect(getData).toHaveBeenCalledWith('/api/v1/protocols/18/params?direction=SOURCE');
});

test('sink documentation survives asynchronously loading the protocol catalog', async () => {
  (getData as jest.Mock).mockClear().mockResolvedValue({ direction: 'SINK', parameters: [], hoconExample: 'sink { Jdbc {} }' });
  const props = { protocols: [] as Protocol[], initialCode: 'MYSQL', initialDirection: 'SINK' };
  const view = render(React.createElement(ProtocolDocTab, props));
  view.rerender(React.createElement(ProtocolDocTab, { ...props, protocols: [{ id: 5, code: 'MYSQL', name: 'MySQL', supportSource: true, supportSink: true } as Protocol] }));
  await waitFor(() => expect(getData).toHaveBeenCalledWith('/api/v1/protocols/5/params?direction=SINK'));
  expect(getData).not.toHaveBeenCalledWith('/api/v1/protocols/5/params?direction=SOURCE');
});
