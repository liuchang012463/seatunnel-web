import { listRuleOptions, protocolOptions, scriptRuleOptions } from '@/services/protocol';
import { listCredentialOptions, listKeyOptions } from '@/services/security';
import { render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import React from 'react';
import GovernanceEnvFields from './GovernanceEnvFields';

type Protocol = import('@/services/protocol').Protocol;
type Rule = import('@/services/protocol').Rule;
type GovernanceContext = import('./GovernanceEnvFields').GovernanceContext;
type GovernanceEnv = import('./GovernanceEnvFields').GovernanceEnv;

jest.mock('@/services/protocol', () => ({
  listRuleOptions: jest.fn(), protocolOptions: jest.fn(), scriptRuleOptions: jest.fn(),
}));
jest.mock('@/services/security', () => ({ listCredentialOptions: jest.fn(), listKeyOptions: jest.fn() }));

const protocol = (id: number, code: string, name: string, defaultVersion: string): Protocol => ({
  id, code, name, defaultVersion, category: 'RELATIONAL', dataSourceTypes: [code], transportType: 'JDBC',
  supportSource: true, supportSink: true, builtIn: true, enabled: true, dataSourceCount: 0, taskCount: 0,
});
const context = { source: 'MYSQL', target: 'POSTGRE_SQL' };
const rule: Rule = {
  id: '23', code: 'unit-code', name: '单位字段映射', sourceProtocolId: '5', targetProtocolId: '7',
  sourceVersion: 'v1.0', targetVersion: 'v1.1', fieldMappings: [], status: 'PUBLISHED',
  referencedJobCount: 1, updateTime: '',
};

function panel(value?: GovernanceEnv, workflow: GovernanceContext = context) {
  return React.createElement(App, null, React.createElement(GovernanceEnvFields, { context: workflow, value }));
}

const chain = () => screen.getByLabelText('当前协议链').textContent;

beforeEach(() => {
  jest.mocked(protocolOptions).mockResolvedValue([
    protocol(5, 'MYSQL', 'MySQL', 'v2.0'), protocol(7, 'POSTGRE_SQL', 'PostgreSQL', 'v3.0'),
    protocol(11, 'KAFKA', 'Kafka', 'v4.0'),
  ]);
  jest.mocked(listRuleOptions).mockResolvedValue([]);
  jest.mocked(listKeyOptions).mockResolvedValue([]);
  jest.mocked(listCredentialOptions).mockResolvedValue([]);
});

test('shows the current defaults without a rule and uses both saved versions when a rule is selected', async () => {
  jest.mocked(listRuleOptions).mockResolvedValue([rule]);
  const { rerender } = render(panel());

  await waitFor(() => expect(chain()).toBe('MySQL (v2.0) → SeaTunnel → PostgreSQL (v3.0)'));
  rerender(panel({ protocolRuleId: 23, protocolVersion: 'v1.0' }));

  await waitFor(() => expect(chain()).toBe('MySQL (v1.0) → SeaTunnel → PostgreSQL (v1.1)'));
});

test('shows only the saved source version when the bound rule is unavailable', async () => {
  render(panel({ protocolRuleId: 23, protocolRuleName: '旧规则', protocolVersion: 'v1.0' }));

  await waitFor(() => expect(chain()).toBe('MySQL (v1.0) → SeaTunnel → PostgreSQL'));
});

test('labels only identified rule endpoints in scripts and leaves ambiguous old bindings unversioned', async () => {
  const workflow = { script: 'saved-script' };
  jest.mocked(scriptRuleOptions).mockResolvedValue({ source: ['MYSQL', 'KAFKA'], target: ['POSTGRE_SQL'], rules: [rule] });
  const { rerender } = render(panel({ protocolRuleId: 23, protocolVersion: 'v1.0' }, workflow));

  await waitFor(() => expect(chain()).toBe('MySQL (v1.0)、Kafka → SeaTunnel → PostgreSQL (v1.1)'));
  rerender(panel({ protocolRuleId: 42, protocolVersion: 'v1.0' }, workflow));

  expect(chain()).toBe('MySQL、Kafka → SeaTunnel → PostgreSQL');
});
