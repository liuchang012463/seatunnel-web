import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import GovernanceEnvFields from './GovernanceEnvFields';
import { protocolOptions } from '@/services/protocol';
import { listKeyOptions } from '@/services/security';
jest.mock('@/services/protocol', () => ({ protocolOptions: jest.fn() }));
jest.mock('@/services/security', () => ({ listKeyOptions: jest.fn() }));

test('read-only tasks show their retained key and protocol chain without retired rule or client controls', async () => {
  (protocolOptions as jest.Mock).mockResolvedValue([{ code: 'MYSQL', name: 'MySQL' }, { code: 'ZEONEDB', name: 'ZeoneDB-D' }]);
  (listKeyOptions as jest.Mock).mockResolvedValue([]);
  const { container } = render(React.createElement(GovernanceEnvFields, { context: { source: 'MYSQL', target: 'ZEONEDB' }, value: { encryptionKeyId: 3, encryptionKeyName: '原密钥', encryptionScope: 'TRANSPORT' } }));
  await waitFor(() => expect(screen.getByLabelText('当前协议链').textContent).toContain('MySQL → SeaTunnel 3.0.0 → ZeoneDB-D'));
  expect(screen.queryByText('协议规则及版本')).toBeNull(); expect(screen.queryByText('采集端身份鉴权')).toBeNull();
  expect(container.textContent).toContain('原密钥（原绑定）'); expect(container.querySelectorAll('.ant-select-disabled').length).toBe(2);
});
