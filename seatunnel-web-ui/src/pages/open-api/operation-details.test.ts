import { parseOpenApiSpec, type OpenApiSpec } from './openapi-parser';
import { getOperationDetails } from './operation-details';

test('groups framework tags and resolves path and operation details from the same document', () => {
  const spec: OpenApiSpec = {
    paths: {
      '/task/{id}': {
        parameters: [
          { $ref: '#/components/parameters/taskId' },
          { name: 'limit', in: 'query', description: '通用分页数' },
        ],
        patch: {
          summary: '修改任务',
          tags: ['BATCH_JOB_DEFINITION_TAG'],
          parameters: [{ name: 'limit', in: 'query', description: '本接口返回数' }],
          requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Task' } } } },
          responses: { '200': { $ref: '#/components/responses/saved' } },
        },
      },
      '/old': { get: { operationId: 'internalMethod', tags: ['unknown-controller'] } },
    },
    components: {
      parameters: { taskId: { name: 'id', in: 'path', required: true, schema: { type: 'integer', format: 'int64' } } },
      schemas: {
        Task: {
          type: 'object',
          properties: { enabled: { type: 'boolean', default: false }, child: { $ref: '#/components/schemas/Task' } },
        },
      },
      responses: { saved: { description: '保存成功' } },
    },
  };
  const parsed = parseOpenApiSpec(spec);
  expect(parsed.controllers.map(({ name }) => name)).toEqual(['全部接口', '批量任务配置', '其他接口']);
  expect(parsed.apis[1].name).toBe('GET /old');
  const detail = getOperationDetails(parsed.apis[0], spec);
  expect(detail.parameters).toMatchObject([
    { name: 'id', in: 'path', required: true, type: 'integer / int64' },
    { name: 'limit', description: '本接口返回数' },
  ]);
  expect(JSON.parse(detail.body!.examples[0].example!)).toEqual({ enabled: false, child: null });
  expect(detail.responses).toEqual([{ code: '200', description: '保存成功' }]);
});

test('omits missing request examples without losing explicit JSON null or falsy values', () => {
  const spec: OpenApiSpec = { paths: { '/example': {
    post: { requestBody: { content: {
      'application/json': {},
      'text/plain': { example: null },
      'application/xml': { example: false },
    } } },
  } } };
  const [item] = parseOpenApiSpec(spec).apis;
  expect(getOperationDetails(item, spec).body?.examples).toEqual([
    { media: 'application/json', example: undefined },
    { media: 'text/plain', example: 'null' },
    { media: 'application/xml', example: 'false' },
  ]);
});
