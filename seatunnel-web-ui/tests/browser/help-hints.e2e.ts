import { expect, test, type Page } from '@playwright/test';

const mock = (page: Page, path: string, data: unknown) =>
  page.route(`**/api/v1/${path}`, (route) => route.fulfill({ json: { code: 0, data } }));

const source = { sourceDataSourceId: 60, sourceDataSourceName: '验收业务数据源', dbType: 'POSTGRE_SQL',
  sourceEnabled: true, odsDatabaseBindingId: 61, odsDatabase: { databaseName: 'ods_fixture' } };

for (const [route, definition] of [['batch-link-up', 'batch-definition'], ['stream-link-up', 'streaming-definition']]) {
  test(`${route} 脚本说明按需显示，覆盖确认仍可见`, async ({ page }) => {
    await mock(page, `job/${definition}/900799/edit-detail`, { id: 900799, mode: 'SCRIPT',
      basic: { mode: 'SCRIPT', jobName: '脚本说明验收', clientId: 1 },
      state: { releaseState: 'OFFLINE', editorSyncState: 'SYNCED' },
      schedule: { executionMode: 'AUTO' },
      content: { hoconContent: 'env { job.mode = "BATCH" }' } });
    await page.goto(`/sync/${route}/900799/config/script?scene=edit`);
    await expect(page.getByText(/直接编写.*HOCON/)).toBeHidden();
    await page.getByRole('img', { name: '查看脚本配置说明' }).hover();
    await expect(page.getByRole('tooltip')).toContainText('可在右侧配置');
    await page.getByRole('button', { name: '模板', exact: true }).click();
    await expect(page.getByText(/重新生成将覆盖当前编辑器内容/)).toBeVisible();
    await page.getByRole('button', { name: /^取\s*消$/ }).click();

    if (route === 'batch-link-up') {
      await page.getByText('调度', { exact: true }).click();
      await expect(page.getByText(/调度时区为 Asia\/Shanghai/)).toBeHidden();
      await page.getByRole('img', { name: '查看调度时区说明' }).focus();
      await expect(page.getByRole('tooltip')).toContainText('Asia/Shanghai');
    }
  });
}

test('物理入湖建表的规则按需显示，确认转换提醒仍阻止提交', async ({ page }) => {
  await mock(page, 'lake/physical/datasources/60', source);
  await mock(page, 'lake/lifecycle/policies/applicable?*', []);
  await mock(page, 'data-exploration/databases?*', [{ name: 'sales', fullyQualifiedName: 'st_ds_60.sales' }]);
  await mock(page, 'data-exploration/schemas?*', [{ name: 'public', fullyQualifiedName: 'st_ds_60.sales.public' }]);
  await mock(page, 'data-exploration/tables?*', { records: [{ id: 'table-1', name: 'orders', fullyQualifiedName: 'st_ds_60.sales.public.orders' }] });
  await mock(page, 'data-exploration/tables/table-1?*', { columns: [{ name: 'id', dataType: 'BIGINT', nullable: false }] });
  await mock(page, 'lake/physical/tables/preview', { valid: true, targetTableName: 'orders', planFingerprint: 'fixture',
    warnings: ['转换提醒验收，继续前必须确认。'], targetContract: { tableModel: 'DUPLICATE', columns: [] } });
  await page.goto('/lake/resources/table/create?sourceDataSourceId=60&odsDatabaseBindingId=61');
  await page.getByRole('combobox', { name: /来源表/ }).click();
  await page.locator('.ant-select-dropdown:visible').getByText('orders', { exact: true }).click();
  await expect(page.getByText(/只展示适用于当前数据源/)).toBeHidden();
  await page.getByRole('img', { name: '查看生命周期策略说明' }).focus();
  await expect(page.getByRole('tooltip')).toContainText('选定策略后自动开启时间分区');
  await page.getByRole('button', { name: '预览建表' }).click();
  await expect(page.getByText('转换提醒验收，继续前必须确认。')).toBeVisible();
  const create = page.getByRole('button', { name: '创建并配置全量任务' });
  await expect(create).toBeDisabled();
  await page.getByRole('checkbox', { name: '我已了解转换提醒' }).check();
  await expect(create).toBeEnabled();
});

test('逻辑挂载范围帮助按需显示，全部范围仍明确包含后续新增', async ({ page }) => {
  await mock(page, 'lake/physical/datasources/page', { bizData: [source], pagination: { total: 1 } });
  await mock(page, 'data-source/all', []);
  await mock(page, 'lake/logical/catalogs/page', { bizData: [], pagination: { total: 0 } });
  await mock(page, 'lake/logical/datasources/60/capability?*', { logicalSupported: true });
  await mock(page, 'data-source/catalog/databases/60', []);
  await page.goto('/lake/logical-access');
  await page.getByRole('button', { name: '创建逻辑挂载' }).click();
  const drawer = page.getByRole('dialog');
  await expect(page.getByText('数据保留在源端，可在数据湖目录查看和联合查询。')).toBeHidden();
  const overview = page.getByRole('tooltip').filter({ hasText: '数据保留在源端' });
  await drawer.getByRole('img', { name: '查看逻辑挂载说明' }).hover();
  await expect(overview).toBeVisible();
  await drawer.getByRole('combobox', { name: /数据源/ }).click();
  await page.locator('.ant-select-dropdown:visible').getByText(/验收业务数据源/).first().click();
  const all = drawer.getByRole('radio', { name: '全部库表（含后续新增）' });
  await all.check();
  await expect(all).toBeChecked();
  await expect(overview).toBeHidden();
  await drawer.getByRole('img', { name: '查看挂载范围说明' }).focus();
  await expect(page.getByRole('tooltip').filter({ hasText: '后续新增对象也会包含在内' })).toBeVisible();
});

test('探查引擎的格式与版本收进帮助，凭据和范围异常仍直接可见', async ({ page }) => {
  await mock(page, 'metadata/server', { configured: true, tokenConfigured: true, domainListAvailable: false,
    baseUrl: 'https://metadata.example.test/api', expectedServerVersion: '2.0.4', expectedIngestionPatch: '2.0.4.0' });
  await page.goto('/operations/metadata-engine/config');
  await expect(page.getByText('Domain 列表读取失败，留空将不限制 Domain。')).toBeVisible();
  await expect(page.getByText(/期望版本固定/)).toBeHidden();
  const versionHint = page.getByRole('img', { name: '查看OpenMetadata 版本说明' });
  await versionHint.focus();
  await expect(page.getByRole('tooltip')).toContainText('Server 2.0.4 / Ingestion 2.0.4.0');
  const secret = page.getByPlaceholder('已配置，留空保留');
  await secret.fill('replacement-token-fixture');
  const warning = page.getByText(/更新 Token 时请勾选重建绑定/);
  await expect(warning).toBeVisible();
  await page.getByRole('checkbox', { name: /重建现有数据源绑定/ }).check();
  await expect(warning).toBeHidden();
});

test('动态插件说明可聚焦、悬停且不重复展示，必填校验保持可见', async ({ page }) => {
  await mock(page, 'data-source/page', { bizData: [], pagination: { pageNo: 1, pageSize: 12, total: 0 } });
  await mock(page, 'data-source-units/active', []);
  await mock(page, 'business-systems/active?*', []);
  const description = '填写数据库服务器地址，例如 db.internal。';
  await page.route('**/api/v1/data-source/plugin/config?*', (route) => route.fulfill({
    json: { code: 0, data: { formFields: [
      { key: 'host', label: '服务地址', description, type: 'INPUT',
        rules: [{ required: true, message: '请输入服务地址' }] },
    ] } },
  }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/data-source');
  await page.locator('.datasource-create-button').click();
  const dialog = page.getByRole('dialog', { name: /新增数据源/ });
  await dialog.getByRole('button', { name: /^MySQL/ }).click();

  const field = dialog.getByRole('textbox', { name: /服务地址/ });
  const hint = dialog.getByRole('img', { name: '查看服务地址说明' });
  await expect(field).toBeVisible();
  await expect(hint).toHaveCount(1);
  await expect(page.getByText(description, { exact: true })).toBeHidden();
  await field.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(hint).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveText(description);
  await expect(page.getByRole('tooltip')).toHaveCSS('font-size', '14px');
  await page.keyboard.press('Tab');
  await expect(field).toBeFocused();
  await expect(page.getByRole('tooltip')).toBeHidden();
  await hint.hover();
  await expect(page.getByRole('tooltip')).toHaveText(description);
  await dialog.getByRole('button', { name: /完\s*成/ }).click();
  await expect(dialog.getByText('请输入服务地址', { exact: true })).toBeVisible();

  await field.fill('db.internal');
  await expect(dialog.getByText('请输入服务地址', { exact: true })).toBeHidden();
  await page.keyboard.press('Shift+Tab');
  await expect(hint).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveText(description);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(field).toHaveValue('db.internal');
  await expect(hint).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(field).toBeFocused();
});
