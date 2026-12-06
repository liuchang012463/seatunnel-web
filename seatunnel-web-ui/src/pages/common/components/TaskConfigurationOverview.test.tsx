import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import HttpUtils from '@/utils/HttpUtils';
import { readTaskDefinition } from '@/pages/common/workflow/TaskDefinitionView';
import TaskConfigurationOverview from './TaskConfigurationOverview';

jest.mock('@/pages/batch-link-up/api', () => ({ apiPrefix: '/api/v1/job/batch-definition' }));
jest.mock('@/pages/stream-link-up/api', () => ({ apiPrefix: '/api/v1/job/streaming-definition' }));
jest.mock('@/utils/HttpUtils', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('@/pages/common/workflow/TaskDefinitionView', () => ({ readTaskDefinition: jest.fn() }));
jest.mock('@/pages/common/workflow/GovernanceEnvFields', () => ({ scopeLabels: { ALL: '全部字段' } }));
jest.mock('@/pages/batch-link-up/workflow/operator/CodeBlockWithCopy', () => ({
  __esModule: true, default: ({ content }: { content: string }) => require('react').createElement('pre', null, content),
}));

const readDefinition = readTaskDefinition as jest.Mock;
const get = HttpUtils.get as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    media: query, matches: false, addListener: jest.fn(), removeListener: jest.fn(),
    addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn(),
  }));
  readDefinition.mockResolvedValue({ jobName: '尚未运行的已上线任务', releaseState: 'ONLINE', sourceDatasourceName: null });
  get.mockImplementation((url: string) => Promise.resolve({ code: 0, data: url.endsWith('includeHocon=true')
    ? { hocon: 'source { Http { headers = "******" } }' }
    : { tables: [{ source: 'orders', target: 'orders_archive' }] } }));
});

it('shows saved mappings and schedule without an instance and reads HOCON only on expansion', async () => {
  render(React.createElement(TaskConfigurationOverview, { kind: 'BATCH', item: {
    id: 71, sourceDatasourceName: '用户已有来源', executionMode: 'AUTO', cronExpression: '0 0 7 * * ?',
  } }));
  expect(await screen.findByText('orders_archive')).toBeTruthy();
  expect(screen.getByText('用户已有来源')).toBeTruthy();
  expect(screen.getByText('0 0 7 * * ?')).toBeTruthy();
  expect(get).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: /HOCON 预览$/ }));
  expect(await screen.findByText(/headers = "\*\*\*\*\*\*"/)).toBeTruthy();
  expect(get).toHaveBeenCalledTimes(2);
});

it('keeps basic configuration visible and can retry a failed saved script read', async () => {
  let failure = true;
  get.mockImplementation((url: string) => {
    if (!url.endsWith('includeHocon=true')) return Promise.resolve({ code: 0, data: {} });
    if (failure) return Promise.reject(new Error('private-message-not-for-display'));
    return Promise.resolve({ code: 0, data: { hocon: 'env { job.mode = STREAMING }' } });
  });
  render(React.createElement(TaskConfigurationOverview, { kind: 'STREAMING', item: { id: 72 } }));
  expect(await screen.findByText('尚未运行的已上线任务')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /HOCON 预览$/ }));
  expect(await screen.findByText('暂时无法生成脚本预览')).toBeTruthy();
  expect(screen.queryByText('private-message-not-for-display')).toBeNull();
  expect(screen.getByText('持续运行')).toBeTruthy();
  failure = false;
  fireEvent.click(screen.getByRole('button', { name: '重试脚本' }));
  await waitFor(() => expect(screen.getByText(/job.mode = STREAMING/)).toBeTruthy());
});

it('shows a dynamic match scope and only public encryption metadata', async () => {
  readDefinition.mockResolvedValue({
    governance: { encryptionKeyId: 9, encryptionKeyName: '验收密钥', encryptionKeyVersion: 2, encryptionAlgorithm: 'AES-256-GCM' },
  });
  get.mockResolvedValue({ code: 0, data: { tables: [], selection: { mode: '2', keyword: 'orders_.*', namespace: 'orders_db' } } });
  render(React.createElement(TaskConfigurationOverview, {
    kind: 'STREAMING', item: { id: 73, sourceTable: 'previous_catalog_only' },
  }));
  expect(await screen.findByText('正则匹配 · orders_.*')).toBeTruthy();
  expect(screen.getByText('orders_db')).toBeTruthy();
  expect(screen.getByText('AES-256-GCM · 验收密钥 v2')).toBeTruthy();
  expect(screen.queryByText('previous_catalog_only')).toBeNull();
});
