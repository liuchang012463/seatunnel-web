import { expect, test, type Page } from '@playwright/test';

const viewports = [{ width: 1440, height: 900 }, { width: 1280, height: 720 }];
const data = (rows: unknown[]) => ({ bizData: rows, pagination: { pageNo: 1, pageSize: 20, total: rows.length } });
const fulfill = (value: unknown) => ({ json: { code: 0, data: value } });

function listenForErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
}

const sourceName = '192.0.2.18_15432_test_生产数据源长名称测试_不覆盖箭头和入湖库';
const source = {
  sourceDataSourceId: 60, sourceDataSourceName: sourceName, dbType: 'POSTGRE_SQL',
  sourceEnabled: true, odsDatabaseBindingId: 61,
  odsDatabase: { id: 61, sourceDataSourceId: 60, displayName: '业务入湖库', databaseName: 'ods_fixture', resourceStatus: 'READY' },
};
const table = { mappingId: 62, targetTableName: 'orders_physical', managementLevel: 'MANAGED', resourceStatus: 'READY' };
const inventory = {
  odsDatabaseBindingId: 61, databaseName: 'ods_fixture', registeredTables: [table],
  tableRelations: [{ relationId: 1, tableMappingId: 62, jobId: 82, jobRuntimeType: 'BATCH', relationScope: 'TABLE', relationStatus: 'ACTIVE',
    schemaSaveModeSnapshot: 'CREATE_SCHEMA_WHEN_NOT_EXIST', sourceEndpointSnapshot: '{"dataSourceId":60}' }],
  namespaceRelations: [],
};

for (const viewport of viewports) {
  test.describe(`入湖桌面验收 ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, actionTimeout: 6500 });

    test('资源库时间不截断，失败原因可按需展开，重试上传成功', async ({ page }) => {
      const errors = listenForErrors(page);
      let shouldFail = true;
      let uploaded = false;
      let aborted = false;
      const original = { id: 1, name: '原有文档.pdf', resourceType: 'FILE', updateTime: '', modifiedTime: '2026/10/09 16:53:10' };
      const newFile = { id: 2, name: 'new-data.csv', resourceType: 'FILE', updateTime: '2026-10-09T16:53:10' };
      await page.route('**/api/v1/file-resources?*', (route) => route.fulfill(fulfill(data(uploaded ? [original, newFile] : [original]))));
      await page.route('**/api/v1/file-resources/upload-records?*', (route) => route.fulfill(fulfill(data([
        { id: 10, fileName: 'cancelled.csv', status: 'FAILED', errorMessage: '用户取消了上传',
          startedAt: '2026/10/09 16:53:10', finishedAt: '2026/10/09 16:54:10' },
      ]))));
      await page.route('**/api/v1/file-resources/multipart-uploads', (route) =>
        route.fulfill(fulfill({ uploadRecordId: 'fixture', partSizeBytes: 1024, totalParts: 1 })));
      await page.route('**/api/v1/file-resources/multipart-uploads/fixture/parts', (route) =>
        route.fulfill(fulfill([{ partNumber: 1, url: new URL('/fixture-storage', route.request().url()).href }])));
      await page.route('**/fixture-storage', (route) =>
        route.fulfill({ status: 200, headers: shouldFail ? {} : { ETag: '"fixture"' } }));
      await page.route('**/api/v1/file-resources/multipart-uploads/fixture', (route) => {
        aborted = route.request().method() === 'DELETE';
        return route.fulfill(fulfill({}));
      });
      await page.route('**/api/v1/file-resources/multipart-uploads/fixture/complete', (route) => {
        uploaded = true;
        return route.fulfill(fulfill(newFile));
      });
      await page.goto('/lake/file-resources');
      const row = page.getByRole('row', { name: /原有文档/ });
      const date = row.getByText('2026-10-09 16:53:10', { exact: true });
      await expect(date).toBeInViewport({ ratio: 1 });
      const dateBox = (await date.boundingBox())!;
      const operation = (await row.locator('td').last().boundingBox())!;
      expect(dateBox.x + dateBox.width).toBeLessThan(operation.x);

      await page.getByRole('tab', { name: '上传记录' }).click();
      const history = page.getByRole('tabpanel', { name: '上传记录' });
      await expect(history.locator('.ant-pagination')).toBeInViewport({ ratio: 1 });
      await expect(history.locator('.ant-pagination-next button')).toBeDisabled();
      const cancelled = history.getByRole('row', { name: /cancelled.csv/ });
      await expect(cancelled.getByText('已取消', { exact: true })).toBeVisible();
      await expect(cancelled.getByText('用户取消了上传')).toHaveClass(/ant-typography-secondary/);
      await expect(cancelled.getByText('2026-10-09 16:53:10')).toHaveClass('file-resource-browser__timestamp');
      await expect(cancelled.getByText('2026-10-09 16:54:10')).toHaveClass('file-resource-browser__timestamp');
      await page.getByRole('tab', { name: '文件浏览' }).click();

      const input = page.locator('input[type=file]').first();
      await input.setInputFiles({ name: newFile.name, mimeType: 'text/csv', buffer: Buffer.from('id,name') });
      await expect(page.getByText(/文件服务上传失败/)).toBeVisible();
      expect(aborted).toBe(true);
      const detail = page.getByText(/MinIO 未返回 ETag/);
      await expect(detail).toBeHidden();
      await page.getByText('查看失败详情', { exact: true }).click();
      await expect(detail).toBeVisible();
      await page.getByRole('button', { name: '关闭提示' }).click();
      shouldFail = false;
      await input.setInputFiles({ name: newFile.name, mimeType: 'text/csv', buffer: Buffer.from('id,name') });
      await expect(page.getByRole('row', { name: /new-data.csv/ })).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('导入文件选择器的失败摘要和诊断跨满上传行', async ({ page }) => {
      const errors = listenForErrors(page);
      let shouldFail = true;
      const file = { id: 3, name: 'picker-data.dmp', resourceType: 'FILE', updateTime: '2026/10/09 16:53:10' };
      await page.route('**/api/v1/devops/client/option', (route) =>
        route.fulfill(fulfill([{ value: '705', label: '验收引擎' }])));
      await page.route('**/api/v1/devops/client/705/verify-datasource', (route) =>
        route.fulfill(fulfill({ success: true, items: [] })));
      await page.route('**/api/v1/data-source/option?*', (route) =>
        route.fulfill(fulfill([{ value: '701', label: '验收目标库' }])));
      await page.route('**/api/v1/file-resources?*', (route) => route.fulfill(fulfill(data([file]))));
      await page.route('**/api/v1/file-resources/multipart-uploads', (route) =>
        route.fulfill(fulfill({ uploadRecordId: 'picker-fixture', partSizeBytes: 1024, totalParts: 1 })));
      await page.route('**/api/v1/file-resources/multipart-uploads/picker-fixture/parts', (route) =>
        route.fulfill(fulfill([{ partNumber: 1, url: new URL('/fixture-picker-storage', route.request().url()).href }])));
      await page.route('**/fixture-picker-storage', (route) =>
        route.fulfill({ status: 200, headers: shouldFail ? {} : { ETag: '"picker-fixture"' } }));
      await page.route('**/api/v1/file-resources/multipart-uploads/picker-fixture', (route) => route.fulfill(fulfill({})));
      await page.route('**/api/v1/file-resources/multipart-uploads/picker-fixture/complete', (route) =>
        route.fulfill(fulfill(file)));
      await page.goto('/sync/file-ingest/import/create?type=DMP&importType=DAMENG_DMP');
      await page.getByRole('textbox', { name: '任务名称' }).fill('文件选择器验收');
      await page.getByRole('button', { name: /下一步：连接与引擎/ }).click();
      await expect(page.locator('.ant-select-selection-item', { hasText: '验收目标库' })).toBeVisible();
      await page.getByRole('button', { name: '下一步：导入配置' }).click();
      await page.locator('.react-flow__node[data-id="source"]').click();
      await page.getByRole('button', { name: '从平台文件库选择' }).click();
      const picker = page.getByRole('dialog', { name: '选择 .dmp 文件' });
      await expect(picker).toBeVisible();
      const input = picker.locator('input[type=file]').first();
      const upload = { name: file.name, mimeType: 'application/octet-stream', buffer: Buffer.from('fixture') };
      await input.setInputFiles(upload);
      const row = picker.locator('.file-resource-picker__upload-task');
      const failure = row.locator('.file-resource-upload-failure');
      await expect(failure.getByText(/文件服务上传失败/)).toBeVisible();
      // Compare both bounds in the same frame while the modal opening animation scales them.
      const bounds = await failure.evaluate((panel) => {
        const rowRect = panel.parentElement!.getBoundingClientRect();
        const panelRect = panel.getBoundingClientRect();
        return { left: Math.abs(panelRect.left - rowRect.left), width: Math.abs(panelRect.width - rowRect.width) };
      });
      expect(bounds.left).toBeLessThan(1);
      expect(bounds.width).toBeLessThan(1);
      const diagnostic = failure.getByText(/MinIO 未返回 ETag/);
      await expect(diagnostic).toBeHidden();
      await failure.getByText('查看失败详情').click();
      await expect(diagnostic).toBeVisible();
      await failure.getByRole('button', { name: '关闭提示' }).click();
      await expect(failure).toBeHidden();
      shouldFail = false;
      await input.setInputFiles(upload);
      const select = picker.getByRole('button', { name: '使用此文件' });
      await expect(select).toBeEnabled();
      await select.click();
      await expect(picker).toBeHidden();
      await expect(page.getByText(file.name, { exact: true }).first()).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('物理入湖按原支持类型筛选，技术标识不进入主视图', async ({ page }) => {
      const errors = listenForErrors(page);
      let lastTypes: string[] = [];
      const zeone = { ...source, sourceDataSourceId: 63, sourceDataSourceName: '验收 ZeoneDB-D', dbType: 'ZEONEDB', odsDatabase: undefined };
      await page.route('**/api/v1/lake/physical/datasources/page', (route) => {
        lastTypes = route.request().postDataJSON().dbTypes || [];
        return route.fulfill(fulfill(data([source, zeone].filter((row) => lastTypes.includes(row.dbType)))));
      });
      await page.route('**/api/v1/lake/physical/datasources/60', (route) => route.fulfill(fulfill(source)));
      await page.route('**/api/v1/lake/physical/databases/61/inventory', (route) => route.fulfill(fulfill(inventory)));
      await page.route('**/api/v1/lake/physical/tables/62', (route) => route.fulfill(fulfill({
        ...table, id: 62, sourceDataSourceId: 60, odsDatabaseBindingId: 61, actualTableExists: true,
        generation: 2, lockVersion: 3, omFqn: 'internal.long.catalog.orders', sourceTableName: 'orders',
      })));
      await page.route('**/api/v1/lake/lifecycle/tables/62', (route) => route.fulfill(fulfill({
        existingBinding: { id: 91, granularity: 'DAY' },
        valid: false, reasons: ['LAKE_LIFECYCLE_STRUCTURAL_DRIFT'],
      })));
      await page.goto('/lake/resources');
      const categories = page.getByRole('group', { name: '数据源分类' });
      await expect(categories.getByRole('button')).toHaveCount(3);
      await expect(categories.getByRole('button', { name: '全部类型' })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('button', { name: zeone.sourceDataSourceName, exact: true })).toBeVisible();
      expect(lastTypes).toContain('ZEONEDB');
      await categories.getByRole('button', { name: 'OLAP 数据库' }).click();
      await expect.poll(() => lastTypes).toEqual(['DORIS']);
      await categories.getByRole('button', { name: '全部类型' }).click();
      const nameButton = page.getByRole('button', { name: sourceName, exact: true });
      await expect(nameButton).toBeInViewport({ ratio: 1 });
      const cell = nameButton.locator('xpath=ancestor::td');
      const sourceBounds = (await cell.boundingBox())!;
      const linkBounds = (await nameButton.boundingBox())!;
      expect(linkBounds.x + linkBounds.width).toBeLessThanOrEqual(sourceBounds.x + sourceBounds.width);
      const arrow = await nameButton.locator('.anticon-right').boundingBox();
      expect(arrow!.x + arrow!.width).toBeLessThanOrEqual(linkBounds.x + linkBounds.width);
      await nameButton.click();
      await expect(page.getByText('业务入湖库', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: '诊断详情' }).click();
      await page.getByRole('tab', { name: '关联引接' }).click();
      await expect(page.getByRole('columnheader', { name: '目标结构处理方式' }).first()).toBeVisible();
      await expect(page.getByText('不存在则创建', { exact: true })).toBeVisible();
      await expect(page.getByText('批量', { exact: true })).toBeVisible();
      await expect(page.getByText('单表', { exact: true })).toBeVisible();
      await expect(page.getByText('POSTGRE_SQL', { exact: true })).toBeHidden();
      await page.getByRole('button', { name: /orders_physical/ }).first().click();
      await expect(page.getByText('internal.long.catalog.orders', { exact: true })).toBeHidden();
      await page.getByRole('button', { name: '技术详情' }).click();
      await expect(page.getByText('表映射 ID')).toBeVisible();
      await expect(page.getByText('internal.long.catalog.orders', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: '诊断详情' }).click();
      await page.getByRole('tab', { name: '分区与保留' }).click();
      const retention = page.getByRole('tabpanel', { name: '分区与保留' });
      await expect(retention.getByText('目标表结构已变化', { exact: true })).toBeVisible();
      await expect(retention.getByText('日', { exact: true })).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('逻辑挂载进入目录和联合查询时使用业务数据源名', async ({ page }) => {
      const errors = listenForErrors(page);
      const logical = { id: 71, sourceDataSourceId: 60, targetCatalogName: 'ext_ds_60',
        adapter: 'MYSQL', scope: 'ALL', resourceStatus: 'READY', validationStatus: 'VALID' };
      await page.route('**/api/v1/lake/physical/datasources/page', (route) => route.fulfill(fulfill(data([source]))));
      await page.route('**/api/v1/lake/physical/datasources/60', (route) => route.fulfill(fulfill(source)));
      await page.route('**/api/v1/lake/logical/catalogs/page', (route) => route.fulfill(fulfill(data([logical]))));
      await page.route('**/api/v1/lake/logical/catalogs/71', (route) => route.fulfill(fulfill(logical)));
      await page.route('**/api/v1/lake/warehouse', (route) => route.fulfill(fulfill({ configured: true, catalogReady: true })));
      await page.route('**/api/v1/lake/warehouse/catalog/databases', (route) => route.fulfill(fulfill([])));
      let sourceListFailed = false;
      const sourceListError = '测试场景：业务名称查询失败';
      await page.route('**/api/v1/data-source/all', (route) => route.fulfill(sourceListFailed
        ? { json: { code: 123, msg: sourceListError } }
        : fulfill([{ id: '60', name: '财务数据源' }])));
      await page.route('**/api/v1/lake/logical/query/catalogs/71/databases', (route) => route.fulfill(fulfill(['finance'])));
      await page.route('**/api/v1/lake/logical/query/catalogs/71/tables?*', (route) => route.fulfill(fulfill(['ledger'])));
      await page.route('**/api/v1/lake/logical/query/catalogs/71/columns?*', (route) =>
        route.fulfill(fulfill([{ name: 'amount', type: 'INT', nullable: false }])));
      await page.route('**/api/v1/lake/warehouse/catalog/query-columns', (route) => route.fulfill(fulfill([])));
      await page.goto('/lake/logical-access');
      await expect(page.getByRole('button', { name: '创建逻辑挂载' })).toBeEnabled();
      const row = page.getByRole('row', { name: new RegExp(sourceName) });
      const viewData = row.getByRole('button', { name: '查看数据与联合查询' });
      await expect(viewData).toBeInViewport({ ratio: 1 });
      const cell = (await viewData.locator('xpath=ancestor::td').boundingBox())!;
      const button = (await viewData.boundingBox())!;
      expect(button.x).toBeGreaterThanOrEqual(cell.x);
      expect(button.x + button.width).toBeLessThanOrEqual(cell.x + cell.width);
      await viewData.click();
      await expect(page).toHaveURL(/\/lake\/catalog\?catalogId=71/);
      const businessName = page.getByText('财务数据源', { exact: true });
      await expect(businessName).toHaveAttribute('title', '财务数据源（ext_ds_60）');
      await expect(page.getByText('ext_ds_60', { exact: true })).toBeHidden();
      await expect(page.getByText('财务数据源.finance.ledger', { exact: true })).toBeVisible();
      await page.getByRole('tab', { name: '联合查询' }).click();
      await expect(page.getByRole('tabpanel', { name: '联合查询' })).toBeVisible();

      sourceListFailed = true;
      const nameLookup = page.waitForResponse((response) => response.url().endsWith('/api/v1/data-source/all'));
      await page.reload();
      await nameLookup;
      await expect(page.getByText('数据源 #60.finance.ledger', { exact: true })).toBeVisible();
      await expect(page.getByText(sourceListError, { exact: true })).toHaveCount(0);
      await expect(page.getByText('操作失败', { exact: true })).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test('物理目录展示中文聚合键及主键模型，来源不暴露内部标识', async ({ page }) => {
      const errors = listenForErrors(page);
      await page.route('**/api/v1/lake/warehouse', (route) => route.fulfill(fulfill({ configured: true, catalogReady: true })));
      await page.route('**/api/v1/lake/logical/catalogs/page', (route) => route.fulfill(fulfill(data([]))));
      await page.route('**/api/v1/lake/warehouse/catalog/databases', (route) =>
        route.fulfill(fulfill([{ label: '测试入湖库', value: 'ods_fixture' }])));
      await page.route('**/api/v1/lake/warehouse/catalog/tables?*', (route) =>
        route.fulfill(fulfill([{ value: 'orders_physical' }])));
      await page.route('**/api/v1/lake/warehouse/catalog/columns', (route) =>
        route.fulfill(fulfill([{ fieldName: 'units', fieldType: 'INT', fieldKey: 'AGG' }])));
      await page.route('**/api/v1/lake/physical/tables/by-target?*', (route) =>
        route.fulfill(fulfill({ managementLevel: 'UNMANAGED', tableModel: 'UNIQUE', sourceDataSourceId: 60,
          omFqn: 'fixture.internal.source.orders' })));
      await page.goto('/lake/catalog');
      await expect(page.getByText('聚合键', { exact: true })).toBeVisible();
      await expect(page.getByText('主键表', { exact: true })).toBeVisible();
      await expect(page.getByText('其他数据湖表', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: '查看来源数据源' })).toBeVisible();
      await expect(page.getByText('fixture.internal.source.orders')).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test('生命周期操作不换行并保留原有校验应用流程', async ({ page }) => {
      const errors = listenForErrors(page);
      const validation = { valid: true, partitionColumn: 'event_at', granularity: 'DAY' };
      let applied: unknown;
      await page.route('**/api/v1/lake/lifecycle/policies/page', (route) => route.fulfill(fulfill(data([
        { id: 81, version: 1, policyName: '日分区保留策略', status: 'ACTIVE', granularity: 'DAY', retentionCount: 7 },
      ]))));
      await page.route('**/api/v1/lake/physical/datasources/page', (route) => route.fulfill(fulfill(data([source]))));
      await page.route('**/api/v1/lake/physical/databases/61/inventory', (route) => route.fulfill(fulfill(inventory)));
      await page.route('**/api/v1/lake/lifecycle/validate', (route) => route.fulfill(fulfill(validation)));
      await page.route('**/api/v1/lake/lifecycle/apply', (route) => {
        applied = route.request().postDataJSON();
        return route.fulfill(fulfill(validation));
      });
      await page.goto('/lake/lifecycle');
      const row = page.getByRole('row', { name: /日分区保留策略/ });
      const actions = row.getByRole('button');
      await expect(actions).toHaveCount(3);
      const positions = await Promise.all((await actions.all()).map((button) => button.boundingBox()));
      expect(new Set(positions.map((box) => box!.y)).size).toBe(1);
      await row.getByRole('button', { name: /应\s*用/ }).click();
      const drawer = page.getByRole('dialog');
      await expect(drawer.getByText('策略预览', { exact: true })).toBeVisible();
      await expect(drawer.locator('.ant-pagination .ant-select-selection-item')).toHaveText('15 条/页');
      await expect(page.getByText(/仅已就绪并设置自动时间分区/)).toBeHidden();
      await drawer.getByRole('img', { name: '查看策略适用条件说明' }).focus();
      await expect(page.getByRole('tooltip')).toContainText('仅已就绪并设置自动时间分区');
      await expect(page.getByRole('tooltip')).toHaveCSS('font-size', '14px');
      await drawer.getByRole('row', { name: /orders_physical/ }).getByRole('radio').check();
      await drawer.getByRole('button', { name: '校验并应用' }).click();
      await expect(drawer).toBeHidden();
      expect(applied).toEqual({ mappingId: 62, policyId: 81 });
      expect(errors).toEqual([]);
    });
  });
}
