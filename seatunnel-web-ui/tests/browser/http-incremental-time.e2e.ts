import { expect, test } from '@playwright/test';

test('HTTP 增量节点支持清空、识别紧凑格式、切源后解析及预览', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const mode = 'GUIDE_SINGLE_INCREMENTAL';
  const postgres = { dbType: 'ZEONEDB', pluginName: 'Jdbc' };
  const http = { dbType: 'HTTP', pluginName: 'Http' };
  const sourceConfig = {
    dbType: 'HTTP', dataSourceId: '21', method: 'POST', path: '/events',
    params: { from: '${window_start}' }, body: '{"to":${window_end},"query":${query_start}}',
    format: 'json', schema: { fields: { id: 'bigint' } }, contentField: '$.data.*',
    incrementalConfig: { enabled: true, timeFormat: 'yyyy-MM-dd HH:mm:ss', startValue: '2026-11-27 10:31:46' },
    pluginOutput: 'http-source',
  };
  const json = (data: unknown) => ({ json: { code: 0, data } });
  await page.route('**/api/v1/job/batch-definition/906601/edit-detail', (route) => route.fulfill(json({
    id: '906601', mode, basic: { jobName: 'HTTP 增量验收', clientId: '1', mode },
    schedule: { executionMode: 'AUTO', scheduleType: 'minute', cronExpression: '0 0/5 * * * ?', minuteValue: { intervalMinute: 5 } },
    workflow: {
      sourceType: http, targetType: postgres, sourceDataSourceId: '21', targetDataSourceId: '31',
      nodes: [
        { id: 'http-source', type: 'custom', position: { x: 100, y: 100 }, data: {
          ...http, nodeType: 'source', title: '来源 HTTP', config: sourceConfig,
        } },
        { id: 'database-sink', type: 'custom', position: { x: 480, y: 100 }, data: {
          ...postgres, nodeType: 'sink', title: '去向 ZeoneDB', config: {
            dbType: 'ZEONEDB', dataSourceId: '31', database: 'test', schemaName: 'public', targetMode: 'table',
            table: 'events', writeMode: 'append', pluginInput: 'http-source',
          },
        } },
      ],
      edges: [{ id: 'route', source: 'http-source', target: 'database-sink' }],
    },
    state: { releaseState: 'OFFLINE' },
  })));
  await page.route('**/api/v1/data-source/option?*', (route) => {
    const sink = new URL(route.request().url()).searchParams.get('usage') === 'SINK';
    return route.fulfill(json(sink ? [{ value: '31', label: '去向 ZeoneDB', dbType: 'ZEONEDB' }]
      : [{ value: '21', label: 'HTTP 首选来源', dbType: 'HTTP' }, { value: '22', label: 'HTTP 备用来源', dbType: 'HTTP' }]));
  });
  const formats: Array<{ id: string; format: string }> = [];
  await page.route('**/api/v1/data-source/catalog/parse-http/*', (route) => {
    formats.push({ id: new URL(route.request().url()).pathname.split('/').at(-1)!, format: route.request().postDataJSON().timeFormat });
    return route.fulfill(json({ status: 200, body: '{"data":[{"id":1}]}', json: { data: [{ id: 1 }] } }));
  });
  await page.route('**/api/v1/job/batch-definition/guide-single-incremental/build-config', (route) => {
    const source = route.request().postDataJSON().workflow.nodes.find((node: any) => node.data.nodeType === 'source');
    expect(source.data.config.incrementalConfig.timeFormat).toBe('yyMMddHHmmss');
    return route.fulfill(json('source { Http { params { from = "261127103146" } } }'));
  });

  await page.goto('/sync/batch-link-up/906601/config/single-incremental?scene=edit');
  await page.locator('.react-flow__node[data-id="http-source"]').click();
  const formatInput = page.getByRole('textbox', { name: '增量时间格式' });
  await expect(formatInput).toHaveValue('yyyy-MM-dd HH:mm:ss');
  await expect.poll(() => formats).toContainEqual({ id: '21', format: 'yyyy-MM-dd HH:mm:ss' });
  await formatInput.clear();
  await expect(formatInput).toHaveValue('');
  await page.getByRole('button', { name: /解析接口/ }).click();
  await expect(page.getByText('请填写 HTTP 增量时间格式')).toBeVisible();
  await page.getByPlaceholder('2024-06-15T09:30:12.123456').fill('261127103146');
  await page.getByRole('button', { name: '识别格式' }).click();
  await page.getByRole('button', { name: '应用格式' }).click();
  await expect(formatInput).toHaveValue('yyMMddHHmmss');
  await expect.poll(() => formats).toContainEqual({ id: '21', format: 'yyMMddHHmmss' });

  await page.getByTitle('HTTP 首选来源', { exact: true }).click();
  await page.locator('.ant-select-dropdown:visible').getByText('HTTP 备用来源', { exact: true }).click();
  await expect(formatInput).toHaveValue('yyMMddHHmmss');
  const parsed = page.waitForRequest((request) => request.url().endsWith('/parse-http/22'));
  await page.getByRole('button', { name: /解析接口/ }).click();
  expect((await parsed).postDataJSON().timeFormat).toBe('yyMMddHHmmss');
  await expect(page.getByText(/接口返回 HTTP 200/)).toBeVisible();

  const contentSelect = page.locator('.ant-select').filter({ hasText: '请选择内容字段' });
  await contentSelect.getByRole('combobox').click({ timeout: 5000 });
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: '$.data.*' }).first().click({ timeout: 5000 });
  await page.getByRole('button', { name: '预览', exact: true }).click({ timeout: 5000 });
  await expect(page.getByText('261127103146', { exact: false }).last()).toBeVisible();
});
