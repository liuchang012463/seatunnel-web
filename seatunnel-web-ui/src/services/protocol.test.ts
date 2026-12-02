import HttpUtils from '@/utils/HttpUtils';
import { verifyVersionSample } from './protocol';

jest.mock('@/utils/HttpUtils', () => ({
  __esModule: true,
  default: { post: jest.fn() },
}));

const post = jest.mocked(HttpUtils.post);
const httpOptions = { skipErrorHandler: true };
const compatible = { compatible: true, fields: [], errors: [] };
const incompatible = { compatible: false, fields: [], errors: ['未登记该协议版本：v3.0'] };

function ruleFor(version: string, field: string) {
  return {
    id: 7, code: 'NORMALIZE-DEPT', name: '单位编码转换', status: 'DRAFT', referencedJobCount: 0, updateTime: '',
    sourceProtocolId: 5, sourceVersion: version, sourceFormat: 'JSON', targetFormat: 'ROW',
    fieldMappings: [{ sourceField: field, targetField: 'dept_code', enabled: true }],
  };
}

beforeEach(() => { post.mockReset(); });

it.each([['v1.0', 'unit_code'], ['v2.0', 'org_id']])('按 %s 对应规则在结构校验通过后预览转换', async (version, field) => {
  const samplePayload = JSON.stringify({ [field]: 'U-01' });
  const rule = ruleFor(version, field);
  const preview = { source: { [field]: 'U-01' }, target: { dept_code: 'U-01' }, warnings: [] };
  post.mockResolvedValueOnce({ code: 0, msg: '', data: compatible })
    .mockResolvedValueOnce({ code: 0, msg: '', data: preview });

  expect(await verifyVersionSample(5, version, samplePayload, rule)).toEqual({ structure: compatible, preview });
  expect(post).toHaveBeenNthCalledWith(1, '/api/v1/protocols/5/versions/verify', { version, samplePayload }, httpOptions);
  expect(post).toHaveBeenNthCalledWith(2, '/api/v1/protocol-rules/preview', {
    samplePayload, sourceFormat: 'JSON', targetFormat: 'ROW', parseConfig: undefined, fieldMappings: rule.fieldMappings,
  }, httpOptions);
});

it('没有选规则时只执行结构校验', async () => {
  post.mockResolvedValueOnce({ code: 0, msg: '', data: compatible });

  expect(await verifyVersionSample(5, 'v1.0', '{"unit_code":"U-01"}')).toEqual({ structure: compatible });
  expect(post).toHaveBeenCalledTimes(1);
});

it('版本校验不通过时不运行转换', async () => {
  post.mockResolvedValueOnce({ code: 0, msg: '', data: incompatible });

  expect(await verifyVersionSample(5, 'v3.0', '{"org_id":"U-01"}', ruleFor('v2.0', 'org_id')))
    .toEqual({ structure: incompatible });
  expect(post).toHaveBeenCalledTimes(1);
});
