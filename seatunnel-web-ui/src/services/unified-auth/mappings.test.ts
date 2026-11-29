import HttpUtils from '@/utils/HttpUtils';
import { bindUnifiedAuthMapping, getUnifiedAuthMappings, unbindUnifiedAuthMapping } from './index';

jest.mock('@/utils/HttpUtils', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), delete: jest.fn() },
}));

const mappingRequests = [
  { send: () => bindUnifiedAuthMapping(66, 8), request: jest.mocked(HttpUtils.post) },
  { send: () => unbindUnifiedAuthMapping(66), request: jest.mocked(HttpUtils.delete) },
  { send: getUnifiedAuthMappings, request: jest.mocked(HttpUtils.get) },
];

afterEach(() => jest.clearAllMocks());

test.each([
  ['HTTP response', { status: 403, statusText: 'Forbidden' }],
  ['network error', undefined],
  ['expired login', { code: 1, data: [] }],
])('rejects a resolved %s instead of accepting it as a successful mapping request', async (_name, result) => {
  for (const { send, request } of mappingRequests) {
    request.mockResolvedValueOnce(result as unknown as { code: number; msg: string; data: unknown });
    await expect(send()).rejects.toThrow('身份映射请求失败');
  }
});

test('rejects an invalid mapping list but accepts an explicitly successful empty array', async () => {
  const request = jest.mocked(HttpUtils.get);
  request.mockResolvedValueOnce({ code: 0, msg: '', data: undefined });
  await expect(getUnifiedAuthMappings()).rejects.toThrow('身份映射列表无效');
  request.mockResolvedValueOnce({ code: 0, msg: '', data: [] });
  await expect(getUnifiedAuthMappings()).resolves.toEqual([]);
});

test('allows successful bind and unbind without a response body and defers error UI to the page', async () => {
  jest.mocked(HttpUtils.post).mockResolvedValueOnce({ code: 0, msg: '', data: undefined });
  jest.mocked(HttpUtils.delete).mockResolvedValueOnce({ code: 0, msg: '', data: undefined });
  await expect(bindUnifiedAuthMapping(66, 8)).resolves.toBeUndefined();
  await expect(unbindUnifiedAuthMapping(66)).resolves.toBeUndefined();
  expect(HttpUtils.post).toHaveBeenCalledWith(
    '/api/v1/unified-auth/mappings', { identityId: 66, localUserId: 8 }, { skipErrorHandler: true },
  );
  expect(HttpUtils.delete).toHaveBeenCalledWith(
    '/api/v1/unified-auth/mappings/66', undefined, { skipErrorHandler: true },
  );
});
