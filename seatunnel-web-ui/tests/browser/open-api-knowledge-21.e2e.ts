import { expect, test, type Locator, type Page } from '@playwright/test';

const screens = [{ width: 1440, height: 900 }, { width: 1280, height: 720 }];
const captureErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
};

async function expectFitsCell(locator: Locator) {
  await expect.poll(() => locator.evaluate((element) => {
    const cell = element.closest('td')!;
    const outer = cell.getBoundingClientRect();
    const inner = element.getBoundingClientRect();
    const style = getComputedStyle(cell);
    return inner.width > 0
      && inner.left >= outer.left + parseFloat(style.paddingLeft) - 1
      && inner.right <= outer.right - parseFloat(style.paddingRight) + 1;
  })).toBe(true);
}

test('filters actual methods and opens a business API detail with parameters, request sample and responses', async ({ page, context }) => {
  const errors = captureErrors(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('**/v3/api-docs', (route) => route.fulfill({ json: {
    openapi: '3.0.3',
    paths: {
      '/api/example/{id}': {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        patch: {
          summary: '修改验收任务', description: '更新任务配置并保留历史版本',
          operationId: 'updateReviewTaskInternal', tags: ['BATCH_JOB_DEFINITION_TAG'],
          parameters: [
            { name: 'draft', in: 'query', required: false },
            { name: 'X-Trace-Id', in: 'header', description: '请求追踪标识' },
          ],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Task' } } } },
          responses: { 200: { description: '配置保存成功' }, 409: { description: '版本已变更' } },
        },
      },
      '/api/auth/example': { get: {
        summary: '查看统一账号', description: '查询账号详情', tags: ['unified-auth-controller'],
        requestBody: { content: { 'application/json': {} } },
      } },
    },
    components: { schemas: { Task: { type: 'object', properties: { name: { type: 'string', example: '验收名称' } } } } },
  } }));
  for (const screen of screens) {
    await page.setViewportSize(screen);
    await page.goto('/open-api');
    await expect(page.getByRole('button', { name: /批量任务配置/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /统一用户认证/ })).toBeVisible();
    await expect(page.getByText('BATCH_JOB_DEFINITION_TAG', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/operationId/)).toHaveCount(0);
    await expect(page.getByRole('radio', { name: 'POST' })).toHaveCount(0);
    await page.locator('.method-segmented').getByText('PATCH', { exact: true }).click();
    await expect(page.getByText('查看统一账号', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '查看详情' }).click();
    const drawer = page.getByRole('dialog', { name: '修改验收任务' });
    await expect(drawer.getByText('更新任务配置并保留历史版本')).toBeVisible();
    const params = drawer.getByRole('region', { name: '请求参数' });
    await expect(params.getByRole('row', { name: /id.*路径/ })).toBeVisible();
    await expect(params.getByRole('row', { name: /draft.*查询/ })).toBeVisible();
    await expect(params.getByRole('row', { name: /X-Trace-Id.*请求头/ })).toBeVisible();
    await expect(drawer.getByRole('region', { name: '请求体' })).toContainText('"name": "验收名称"');
    await expect(drawer.getByRole('region', { name: '响应说明' }).getByRole('row', { name: /409.*版本已变更/ })).toBeVisible();
    await drawer.getByRole('button', { name: '复制路径' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('/api/example/{id}');
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await page.locator('.method-segmented').getByText('GET', { exact: true }).click();
    await expect(page.getByText('查看统一账号', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '查看详情' }).click();
    const emptyBody = page.getByRole('dialog', { name: '查看统一账号' }).getByRole('region', { name: '请求体' });
    await expect(emptyBody.getByText('暂无示例', { exact: true })).toBeVisible();
    await expect(emptyBody.getByText('null', { exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
  }
  expect(errors).toEqual([]);
});

test('keeps dictionary columns visible and built-in time variables read-only on desktop', async ({ page }) => {
  const errors = captureErrors(page);
  const longDescription = '校验字典表格中的说明是否保留可读宽度，并在确实发生截断时提供完整提示。'.repeat(2);
  const system = {
    id: 401, paramName: 'schedule_time', paramDesc: '任务调度时间，用于运行时变量替换',
    valueType: 'DYNAMIC', variableSource: 'SYSTEM', timeFormat: 'yyyy-MM-dd HH:mm:ss',
    expression: 'schedule_time', exampleValue: '2026-11-27 12:00:00', enabled: true,
  };
  const custom = {
    ...system, id: 402, paramName: 'fixture_time', variableSource: 'CUSTOM', expression: 'schedule_time',
  };
  let customDeleted = false;
  await page.route('**/api/v1/connector-param-meta/page', (route) => route.fulfill({ json: {
    code: 0, data: { bizData: [{
      id: 501, connectorName: 'Jdbc', connectorType: 'Source', paramName: 'fixture_timeout',
      paramDesc: longDescription, paramType: 'number', requiredFlag: 1, defaultValue: '600', exampleValue: '1200',
    }, {
      id: 502, connectorName: 'Jdbc', connectorType: 'Source', paramName: 'fixture_enabled',
      paramType: 'boolean', requiredFlag: 0, defaultValue: 'false', exampleValue: 'true',
    }], pagination: { total: 2 } },
  } }));
  await page.route('**/api/v1/time-variable/page', (route) => {
    const records = customDeleted ? [system] : [system, custom];
    return route.fulfill({ json: { code: 0, data: { records, total: records.length } } });
  });
  await page.route('**/api/v1/time-variable/402', (route) => {
    expect(route.request().method()).toBe('DELETE');
    customDeleted = true;
    return route.fulfill({ json: { code: 0, data: true } });
  });
  for (const screen of screens) {
    customDeleted = false;
    await page.setViewportSize(screen);
    await page.goto('/knowledge-management');
    for (const name of ['说明', '默认值', '示例值']) {
      await expect(page.getByRole('columnheader', { name, exact: true })).toBeInViewport({ ratio: 0.95 });
    }
    const row = page.getByRole('row', { name: /fixture_timeout/ });
    await expect(row.getByText('600', { exact: true })).toBeVisible();
    await expect(row.getByText('1200', { exact: true })).toBeVisible();
    await row.getByText(longDescription, { exact: true }).hover();
    await expect(page.getByRole('tooltip')).toHaveText(longDescription);
    const booleanRow = page.getByRole('row', { name: /fixture_enabled/ });
    for (const label of ['boolean', '非必填']) {
      await expectFitsCell(booleanRow.locator('.ant-tag').filter({ hasText: new RegExp(`^${label}$`) }));
    }
    for (const name of ['编辑', '删除']) {
      await expectFitsCell(booleanRow.getByRole('button', { name, exact: true }));
    }
    await page.getByRole('button', { name: /时间变量/ }).first().click();
    const timeDescription = page.getByRole('columnheader', { name: '说明', exact: true });
    await expect(timeDescription).toBeInViewport({ ratio: 0.95 });
    expect((await timeDescription.boundingBox())!.width).toBeGreaterThanOrEqual(160);
    await page.getByRole('row', { name: /schedule_time/ }).getByRole('button', { name: '查看', exact: true }).click();
    const modal = page.getByRole('dialog', { name: /查看时间变量/ });
    await expect(modal.getByText('系统内置变量仅支持查看')).toBeVisible();
    await expect(modal.getByRole('textbox', { name: '参数名称' })).toBeDisabled();
    await expect(modal.getByRole('button', { name: '保存', exact: true })).toHaveCount(0);
    await modal.locator('.ant-modal-footer').getByRole('button', { name: /^关\s*闭$/ }).click();
    await expect(modal).toBeHidden();
    const customRow = page.getByRole('row', { name: /fixture_time/ });
    for (const label of ['动态表达式', 'yyyy-MM-dd HH:mm:ss']) {
      await expectFitsCell(customRow.locator('.ant-tag').filter({ hasText: new RegExp(`^${label}$`) }));
    }
    for (const name of ['编辑', '删除']) {
      await expectFitsCell(customRow.getByRole('button', { name, exact: true }));
    }
    await customRow.getByRole('button', { name: '删除', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: '确认删除' });
    await expect(confirm.getByText('确定删除「fixture_time」吗？')).toBeVisible();
    await confirm.getByRole('button', { name: /^确\s*定$/ }).click();
    await expect(customRow).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
