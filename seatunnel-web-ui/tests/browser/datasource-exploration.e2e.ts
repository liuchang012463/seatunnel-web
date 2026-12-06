import { expect, test, type Page } from '@playwright/test';

const sources = [
  { id: '11', name: '关系型样例', dbType: 'POSTGRE_SQL', metadataSyncStatus: 'READY', scanStatus: 'SUCCESS', profilerSupported: true, profileStatus: 'SUCCESS', sampleDataSupported: true, sampleAgentSupported: true, sampleStatus: 'SUCCESS' },
  { id: '12', name: '消息样例', dbType: 'KAFKA', metadataSyncStatus: 'READY', scanStatus: 'SUCCESS', sampleDataSupported: true, sampleAgentSupported: false },
  { id: '13', name: '目标库样例', dbType: 'ZEONEDB', metadataSyncStatus: 'READY', scanStatus: 'SUCCESS' },
];

async function fixtures(page: Page, extraSources: (typeof sources)[number][] = []) {
  let pageRequests = 0;
  let summaryRequests = 0;
  await page.route('**/api/v1/data-source/page', (route) => {
    pageRequests += 1;
    const { dbTypes, pageNo, pageSize } = route.request().postDataJSON();
    const bizData = [...sources, ...extraSources].filter((source) => !dbTypes || dbTypes.includes(source.dbType));
    return route.fulfill({ json: { code: 0, data: { bizData, pagination: { pageNo, pageSize, total: bizData.length } } } });
  });
  await page.route('**/api/v1/data-source/all', (route) => route.fulfill({ json: { code: 0, data: sources } }));
  await page.route(/\/api\/v1\/data-inventory\/summary(?:\?|$)/, (route) => {
    const id = new URL(route.request().url()).searchParams.get('dataSourceId');
    const tableCount = id === '12' ? 3 : id ? 10 : 23;
    if (!id) summaryRequests += 1;
    return route.fulfill({ json: { code: 0, data: { dataSourceCount: 3, tableCount, knownRowCount: tableCount * 10, knownSizeInByte: tableCount } } });
  });
  return { requests: () => [pageRequests, summaryRequests] };
}

test('目标端页签和新建类型使用同一个默认范围', async ({ page }) => {
  await fixtures(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/data-source/source-connection');
  await expect(page.getByText('关系型样例', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /目标端连接/ }).click();
  await expect(page).toHaveURL(/\/data-source\/target-connection$/);
  await expect(page.getByRole('link', { name: /数据源管理/ })).toHaveAttribute('aria-current', 'location');
  await expect(page.getByText('目标库样例', { exact: true })).toBeVisible();
  await expect(page.getByText('关系型样例', { exact: true })).toHaveCount(0);
  const filters = await page.locator('.datasource-search-filter-row > *').evaluateAll((nodes) =>
    nodes.map((node) => Math.round(node.getBoundingClientRect().top)),
  );
  expect(new Set(filters).size).toBe(1);
  await page.getByRole('button', { name: '新建数据源' }).click();
  const picker = page.getByRole('dialog', { name: /新增数据源/ });
  await expect(picker.getByRole('button', { name: /^ZeoneDB-D/ })).toBeVisible();
  await expect(picker.getByRole('button', { name: /^海量/ })).toBeVisible();
  await expect(picker.getByRole('button', { name: /^PostgreSQL/i })).toHaveCount(0);
});

test('维护抽屉中新建的单位立即出现在已打开的数据源表单', async ({ page }) => {
  await fixtures(page);
  const units: { id: number; unitName: string }[] = [];
  await page.route('**/api/v1/data-source-units/active', (route) => route.fulfill({ json: { code: 0, data: units } }));
  await page.route('**/api/v1/data-source-units', async (route) => {
    const name = route.request().postDataJSON()?.unitName;
    units.push({ id: 20, unitName: name });
    return route.fulfill({ json: { code: 0, data: 20 } });
  });
  await page.route('**/api/v1/data-source/plugin/config?*', (route) => route.fulfill({ json: { code: 0, data: { formFields: [] } } }));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/data-source');
  await page.getByRole('button', { name: '单位与业务系统', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: '单位与业务系统维护' });
  await expect(drawer).toBeVisible();
  await drawer.locator('.ant-drawer-close').click();
  await page.getByRole('button', { name: '新建数据源' }).click();
  const sourceForm = page.getByRole('dialog', { name: /新增数据源/ });
  await sourceForm.getByRole('button', { name: /^MySQL/ }).click();
  await sourceForm.getByRole('button', { name: /维护单位与业务系统/ }).click();
  await drawer.getByRole('button', { name: /新增单位/ }).click();
  const unitForm = page.getByRole('dialog', { name: '新增单位' });
  await unitForm.getByRole('textbox', { name: '单位名称', exact: true }).fill('刚新增的单位');
  await unitForm.getByRole('button', { name: /保\s*存/ }).click();
  await expect(unitForm).toBeHidden();
  await drawer.locator('.ant-drawer-close').click();
  const field = sourceForm.getByRole('combobox', { name: /数据源单位/ });
  await field.click();
  await page.getByText('刚新增的单位', { exact: true }).last().click();
  await expect(sourceForm.getByTitle('刚新增的单位', { exact: true })).toBeVisible();
});

test('探查任务默认筛选关系型数据库，只展示已确认的执行状态', async ({ page }) => {
  const { requests } = await fixtures(page, [{
    id: '14', name: '运行状态样例', dbType: 'MYSQL',
    metadataSyncStatus: 'READY', scanStatus: 'FAILED', profilerSupported: true, profileStatus: 'RUNNING',
    sampleDataSupported: true, sampleAgentSupported: true, sampleStatus: 'UNKNOWN',
  }]);
  await page.route('**/api/v1/data-source/11/metadata-agents?*', (route) =>
    route.fulfill({ json: { code: 0, data: [{
      agentType: 'PROFILER', label: '指标统计', runs: [{ runId: 'fixture-exploration-run', status: 'SUCCESS' }],
    }] } }));
  await page.route('**/api/v1/data-source/11/metadata-agents/PROFILER/logs?*', (route) =>
    route.fulfill({ json: { code: 0, data: { logs: 'fixture log' } } }));
  for (const size of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
    await page.setViewportSize(size);
    await page.goto('/data-exploration/tasks?from=legacy');
    await expect(page).toHaveURL(/\/data-exploration\/overview\?from=legacy$/);
    const filters = page.locator('.exploration-overview-filters');
    const relationalRow = page.getByRole('row', { name: /关系型样例/ });
    const messageRow = page.getByRole('row', { name: /消息样例/ });
    await expect(filters.getByTitle('关系型数据库', { exact: true })).toBeVisible();
    await expect(relationalRow.getByText('PostgreSQL', { exact: true })).toBeVisible();
    await expect(messageRow).toHaveCount(0);
    await expect(relationalRow.locator('.st-status-chip')).toHaveText(['已就绪', '已完成', '已就绪']);
    const columnIndex = (name: string) => page.getByRole('columnheader', { name, exact: true })
      .evaluate((cell) => (cell as HTMLTableCellElement).cellIndex);
    const sampleColumn = await columnIndex('样例状态');
    const profileColumn = await columnIndex('指标统计');
    const activeRow = page.getByRole('row', { name: /运行状态样例/ });
    await expect(activeRow.locator('.st-status-chip')).toHaveText(['失败', '运行中']);
    await expect(activeRow.getByRole('cell').nth(sampleColumn)).toBeEmpty();
    await filters.getByTitle('关系型数据库', { exact: true }).click();
    await page.locator('.ant-select-dropdown:visible').getByText('全部类型', { exact: true }).click();
    await expect(messageRow.locator('.st-status-chip')).toHaveText(['已就绪']);
    await expect(messageRow.getByRole('cell').nth(profileColumn)).toBeEmpty();
    await expect(messageRow.getByRole('cell').nth(sampleColumn)).toBeEmpty();
    await filters.getByTitle('全部类型', { exact: true }).click();
    await page.locator('.ant-select-dropdown:visible').getByText('关系型数据库', { exact: true }).click();
    await expect(messageRow).toHaveCount(0);
    const metrics = page.locator('.overview-assets-panel');
    await expect(metrics.getByText('源数据规模', { exact: true })).toBeVisible();
    await expect(metrics.getByText('23', { exact: true })).toBeVisible();
    const [pages, summaries] = requests();
    await page.getByRole('button', { name: '刷新', exact: true }).click();
    await expect.poll(() => requests()).toEqual([pages + 1, summaries + 1]);

    const more = page.getByRole('button', { name: '更多探查操作 关系型样例' });
    await expect(more).toBeInViewport({ ratio: 1 });
    await more.click();
    for (const name of ['重新扫描', '样例采集', '指标统计', '查看详情']) {
      await expect(page.getByRole('menuitem', { name })).toBeVisible();
    }
    await page.getByRole('menuitem', { name: /查看详情$/ }).click();
    const details = page.getByRole('dialog', { name: '任务详情 · 关系型样例' });
    await expect(details.getByText('fixture-exploration-run', { exact: true })).toBeVisible();
    await expect(details.getByText(/运行记录/).first()).toBeVisible();
    await details.getByRole('button', { name: /^(Close|关闭)$/ }).click();
    await expect(details).toBeHidden();

    await page.goto('/data-exploration/results');
    const stats = page.locator('.results-inspector__stats');
    await expect(stats.getByText('23', { exact: true })).toBeVisible();
    await page.locator('.results-catalog').getByRole('button', { name: /消息队列/ }).click();
    await expect(page.locator('.results-source-row')).toHaveCount(1);
    await expect(stats.getByText('1', { exact: true })).toBeVisible();
    await expect(stats.getByText('3', { exact: true })).toBeVisible();
    await expect(stats.getByText('30', { exact: true })).toBeVisible();
  }
  await page.goto('/data-exploration/overview?keyword=消息样例&category=MESSAGE_QUEUE');
  await expect(page.getByRole('row', { name: /消息样例/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /关系型样例/ })).toHaveCount(0);
  await page.goto('/iframe/resources/data-discovery?from=legacy');
  await expect(page).toHaveURL(/\/iframe\/data-exploration\/overview\?from=legacy$/);
  await expect(page.getByRole('navigation', { name: '主导航' })).toHaveCount(0);
});

test('单击表名打开详情，表关系并列，补全可转入后台且继续查询原表', async ({ page }) => {
  await fixtures(page);
  const reply = (data: unknown) => ({ json: { code: 0, data } });
  await page.route('**/api/v1/data-exploration/databases?*', (route) =>
    route.fulfill(reply([{ name: 'db', fullyQualifiedName: 'source.db' }])));
  await page.route('**/api/v1/data-exploration/schemas?*', (route) =>
    route.fulfill(reply([{ name: 'public', fullyQualifiedName: 'source.db.public' }])));
  const entries = ['orders', 'customers'].map((name) => ({
    id: name, name, fullyQualifiedName: `source.db.public.${name}`, columnCount: 1,
  }));
  await page.route('**/api/v1/data-exploration/tables?*', (route) =>
    route.fulfill(reply({ records: entries, total: 2, pageNo: 1, pageSize: 20 })));
  await page.route(/\/api\/v1\/data-exploration\/tables\/(orders|customers)\?/, (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    return route.fulfill(reply({ ...entries.find((entry) => entry.id === name), columns: [{ name: 'order_id', dataTypeDisplay: 'BIGINT' }] }));
  });
  await page.route('**/api/v1/data-exploration/tables/*/profile?*', (route) => route.fulfill(reply({})));
  await page.route('**/api/v1/data-exploration/er-diagram?*', (route) => route.fulfill(reply({ nodes: [], edges: [] })));
  await page.route('**/api/v1/data-exploration/tables/orders/metadata-completion?*', (route) =>
    route.fulfill(reply({ jobId: 'completion-fixture', status: 'running' })));
  await page.route('**/api/v1/data-exploration/tables/*/metadata-completion/jobs/completion-fixture?*', (route) =>
    route.fulfill(reply({ jobId: 'completion-fixture', status: 'running' })));

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/data-exploration/results?dataSourceId=11&dbType=POSTGRE_SQL');
  const workspace = page.locator('.exploration-drawer--inline');
  await expect(workspace.locator('.exploration-drawer__er-link')).toHaveClass(/is-active/);
  await expect(workspace.getByRole('tab', { name: '表关系（ER 图）' })).toHaveCount(0);
  await workspace.getByRole('button', { name: /orders/ }).click();
  await expect(workspace.getByRole('tab', { name: '字段结构' })).toHaveAttribute('aria-selected', 'true');
  await expect(workspace.getByRole('tab', { name: '数据样本' })).toBeVisible();
  await expect(workspace.getByRole('tab', { name: '探查指标' })).toBeVisible();
  await workspace.locator('.exploration-drawer__er-link').click();
  await expect(workspace.locator('.exploration-drawer__er-link')).toHaveClass(/is-active/);
  await workspace.getByRole('button', { name: /orders/ }).click();
  const polling = page.waitForRequest('**/api/v1/data-exploration/tables/orders/metadata-completion/jobs/completion-fixture?*');
  await workspace.getByRole('button', { name: /补全元数据/ }).click();
  const dialog = page.getByRole('dialog', { name: '元数据补全' });
  await dialog.getByRole('button', { name: '后台继续' }).click();
  await expect(dialog).toBeHidden();
  await workspace.getByRole('button', { name: /customers/ }).click();
  await expect(workspace.getByRole('heading', { name: 'customers' })).toBeVisible();
  await polling;
});

test('刷新首次扫描结果后，自动打开有表的 Schema 并就地显示表列表错误', async ({ page }) => {
  await fixtures(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const reply = (data: unknown) => ({ json: { code: 0, data } });
  let scanned = false;
  let tablesAvailable = false;
  const tableScopes: string[] = [];
  await page.route('**/api/v1/data-exploration/databases?*', (route) => scanned
    ? route.fulfill(reply([{ name: 'orders', fullyQualifiedName: 'source.orders' }]))
    : route.fulfill({ json: { code: 500, msg: '数据源尚未完成首次元数据扫描，请先发起扫描，完成后刷新。' } }));
  await page.route('**/api/v1/data-exploration/schemas?*', (route) => route.fulfill(reply([
    { name: 'public', fullyQualifiedName: 'source.orders.public' },
    { name: 'sales', fullyQualifiedName: 'source.orders.sales', hasTables: true },
  ])));
  await page.route('**/api/v1/data-exploration/tables?*', (route) => {
    tableScopes.push(new URL(route.request().url()).searchParams.get('schemaFqn') || '');
    if (!tablesAvailable) return route.fulfill({ json: { code: 502, msg: '表列表暂不可用，请重试。' } });
    return route.fulfill(reply({
      records: [{ id: 'orders-table', name: 'sales_orders', fullyQualifiedName: 'source.orders.sales.sales_orders' }],
      total: 1, pageNo: 1, pageSize: 20,
    }));
  });
  await page.route('**/api/v1/data-exploration/er-diagram?*', (route) => route.fulfill(reply({ nodes: [], edges: [] })));
  await page.goto('/data-exploration/results?dataSourceId=11&dbType=POSTGRE_SQL');
  const workspace = page.locator('.exploration-drawer--inline');
  await expect(workspace.getByRole('alert')).toContainText('尚未完成首次元数据扫描');
  scanned = true;
  await workspace.getByRole('button', { name: /刷新探查结果/ }).click();
  await expect(workspace.getByRole('alert')).toContainText('表列表暂不可用');
  expect(tableScopes).toEqual(['source.orders.sales']);
  tablesAvailable = true;
  await workspace.getByRole('button', { name: '刷新表列表' }).click();
  await expect(workspace.getByRole('button', { name: /sales_orders/ })).toBeVisible();
  expect(tableScopes).toEqual(['source.orders.sales', 'source.orders.sales']);
});

for (const format of ['MARKDOWN', 'XLSX'] as const) {
  test(`从探查任务更多菜单导出 ${format}、查看进度并下载`, async ({ page }) => {
    const markdown = format === 'MARKDOWN';
    await fixtures(page, markdown ? [{
      id: '14', name: '等待扫描样例', dbType: 'MYSQL', metadataSyncStatus: 'READY', scanStatus: 'NEVER',
    }] : []);
    const label = markdown ? '导出 Markdown' : '导出 XLSX 清查';
    const downloadLabel = markdown ? '下载 ZIP' : '下载 XLSX';
    const fileSuffix = markdown ? 'zip' : 'xlsx';
    const reply = (data: unknown) => ({ json: { code: 0, data } });
    const base = '**/api/v1/data-exploration/export-jobs';
    const job = { jobId: 'export-fixture', completedSchemas: 0, totalSchemas: 0, exportedTables: 0 };
    let submissions = 0;
    let finish = false;
    let complete = false;
    const fixtureFile = Buffer.from('504b0506000000000000000000000000000000000000', 'hex');
    await page.route(`${base}/sources/11?format=${format}`, (route) => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().postData()).toBeNull();
      submissions += 1;
      return route.fulfill({ ...reply({ ...job, state: 'QUEUED' }), status: 202 });
    });
    await page.route(`${base}/export-fixture`, (route) => route.fulfill(reply({
      ...job, state: complete ? 'SUCCEEDED' : finish ? 'PACKAGING' : 'EXPORTING',
      completedSchemas: finish ? 2 : 1, totalSchemas: 2, exportedTables: finish ? 5 : 3,
    })));
    await page.route(`${base}/export-fixture/download`, (route) => route.fulfill({
      contentType: markdown ? 'application/zip' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      headers: { 'Content-Disposition': `attachment; filename*=UTF-8''%E5%85%B3%E7%B3%BB%E5%9E%8B.${fileSuffix}` },
      body: fixtureFile,
    }));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/data-exploration/overview');
    await page.locator('.exploration-overview-filters').getByTitle('关系型数据库', { exact: true }).click();
    await page.locator('.ant-select-dropdown:visible').getByText('全部类型', { exact: true }).click();
    const menu = page.getByRole('button', { name: '更多探查操作 关系型样例' });
    await page.getByRole('button', { name: '更多探查操作 消息样例' }).click();
    await expect(page.getByRole('menuitem', { name: /导出/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    if (markdown) {
      await expect(page.getByRole('row', { name: /等待扫描样例/ })).toContainText('待扫描');
      await page.getByRole('button', { name: '更多探查操作 等待扫描样例' }).click();
      await expect(page.getByRole('menuitem', { name: '导出 Markdown' })).toHaveAttribute('aria-disabled', 'true');
      await expect(page.getByRole('menuitem', { name: '导出 XLSX 清查' })).toHaveAttribute('aria-disabled', 'true');
      await page.getByRole('heading', { name: '源数据规模' }).click();
      await expect(page.getByRole('menuitem', { name: label })).toHaveCount(0);
    }
    await menu.click();
    await page.getByRole('menuitem', { name: label }).click();
    const dialog = page.getByRole('dialog', { name: label });
    await expect(dialog.getByRole('status')).toHaveText('正在写入导出文档');
    await expect(dialog.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
    await expect(dialog.getByText('已完成 1 / 2 个 Schema，已导出 3 张表')).toBeVisible();
    await expect(dialog.getByRole('button', { name: downloadLabel })).toHaveCount(0);
    await dialog.getByRole('button', { name: '后台继续' }).click();
    await menu.click();
    await page.getByRole('menuitem', { name: label }).click();
    expect(submissions).toBe(1);

    finish = true;
    await expect(dialog.getByRole('status')).toHaveText('正在生成下载文件');
    await expect(dialog.getByRole('button', { name: downloadLabel })).toHaveCount(0);
    complete = true;
    await expect(dialog.getByRole('status')).toHaveText('导出完成');
    await expect(dialog.getByText('已完成 2 / 2 个 Schema，已导出 5 张表')).toBeVisible();
    const downloadEvent = page.waitForEvent('download');
    await dialog.getByRole('button', { name: downloadLabel }).click();
    expect((await downloadEvent).suggestedFilename()).toBe(`关系型.${fileSuffix}`);
  });
}

test('文件同步和达梦导入内联新建去向后按目标端重新选中', async ({ page }) => {
  const saved: { dbType: string; name: string; sinkEnabled: boolean; sourceEnabled: boolean }[] = [];
  await page.route('**/api/v1/data-source/plugin/config?*', (route) =>
    route.fulfill({ json: { code: 0, data: { formFields: [] } } }));
  await page.route('**/api/v1/data-source-units/active', (route) =>
    route.fulfill({ json: { code: 0, data: [{ id: 21, unitName: '验收单位' }] } }));
  await page.route('**/api/v1/business-systems/active?*', (route) =>
    route.fulfill({ json: { code: 0, data: [{ id: 31, systemName: '验收系统', unitId: 21 }] } }));
  await page.route('**/api/v1/data-source', (route) => {
    expect(route.request().method()).toBe('POST');
    saved.push(route.request().postDataJSON());
    return route.fulfill({ json: { code: 0, data: true } });
  });
  await page.route('**/api/v1/data-source/option?*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    const data = saved.filter((entry) => entry.sinkEnabled && query.get('usage') === 'SINK'
      && entry.dbType === query.get('dbType')).map((entry) => ({ value: '42', label: entry.name }));
    return route.fulfill({ json: { code: 0, data } });
  });
  const flows = [
    { path: '/sync/file-transfer/940001/detail', dbType: 'MINIO', create: '新建去向数据源', width: 1440, height: 900 },
    { path: '/sync/file-ingest/import/create?type=DMP&importType=DAMENG_DMP', dbType: 'DAMENG', create: '新建目标数据源', width: 1280, height: 720 },
  ];
  for (const flow of flows) {
    await page.setViewportSize({ width: flow.width, height: flow.height });
    await page.goto(flow.path);
    await page.getByRole('textbox', { name: '任务名称' }).fill('内联创建验收');
    await page.getByRole('button', { name: /^下一步.*(?:引擎|文件与去向)/ }).click();
    await page.getByRole('combobox', { name: /数据源名称/ }).click();
    await page.getByRole('button', { name: flow.create }).click();
    const dialog = page.getByRole('dialog', { name: /新增数据源/ });
    const name = `内联去向-${flow.dbType}`;
    await dialog.getByRole('checkbox', { name: '目标端' }).waitFor();
    await expect(dialog.getByRole('checkbox', { name: '目标端' })).toBeChecked();
    await dialog.getByRole('textbox', { name: '数据源名称' }).fill(name);
    await dialog.getByRole('combobox', { name: /数据源单位/ }).click();
    await page.getByText('验收单位', { exact: true }).last().click();
    await dialog.getByRole('combobox', { name: /业务系统/ }).click();
    await page.getByText('验收系统', { exact: true }).last().click();
    await dialog.getByRole('button', { name: /完\s*成/ }).click();
    await expect(dialog).toBeHidden();
    expect(saved.at(-1)).toMatchObject({ dbType: flow.dbType, name, sinkEnabled: true, sourceEnabled: false });
    await expect(page.locator('.ant-select-selection-item').getByText(name, { exact: true })).toBeVisible();
  }
});

test('历史数据包保留 PostgreSQL 去向并可查询和切换 Schema', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const catalogRequests: string[] = [];
  await page.route('**/api/v1/offline-import-tasks/940002', (route) => route.fulfill({ json: { code: 0, data: {
    id: 940002, name: '历史数据包验收', importType: 'DATAPACK', releaseState: 'OFFLINE', status: 'SUCCESS',
    fileResourceId: '8', fileName: '历史数据包.datapack', targetDatasourceId: '941',
    targetDatabase: 'fixture_db', targetSchema: 'retained', datapackConfig: { targetTable: 'orders' },
  } } }));
  await page.route('**/api/v1/data-source/option?*', (route) =>
    route.fulfill({ json: { code: 0, data: [] } }));
  await page.route('**/api/v1/data-source/941', (route) => route.fulfill({
    json: { code: 0, data: { id: '941', name: '历史 PG 去向', dbType: 'POSTGRE_SQL' } },
  }));
  await page.route('**/api/v1/data-source/catalog/databases/941', (route) =>
    route.fulfill({ json: { code: 0, data: [{ value: 'fixture_db', label: 'fixture_db' }] } }));
  await page.route('**/api/v1/data-source/catalog/schemas/941?*', (route) => {
    catalogRequests.push(new URL(route.request().url()).searchParams.get('database') || '');
    return route.fulfill({ json: { code: 0, data: [
      { value: 'retained', label: 'retained' }, { value: 'reporting', label: 'reporting' },
    ] } });
  });
  await page.route('**/api/v1/data-source/catalog/tables/941?*', (route) =>
    route.fulfill({ json: { code: 0, data: [{ value: 'orders', label: 'orders' }] } }));
  await page.goto('/sync/file-ingest/import/config/940002');
  await page.locator('.react-flow__node[data-id="sink"]').click();
  const schema = page.getByRole('combobox', { name: /^Schema/ });
  await expect(schema).toBeEnabled();
  await expect(page.locator('.ant-select-selection-item').getByText('历史 PG 去向', { exact: true })).toBeVisible();
  await expect(page.locator('.ant-select-selection-item').getByText('retained', { exact: true })).toBeVisible();
  await schema.press('ArrowDown');
  await page.getByText('reporting', { exact: true }).last().click();
  await expect(page.locator('.ant-select-selection-item').getByText('reporting', { exact: true })).toBeVisible();
  expect(catalogRequests).toContain('fixture_db');
});

test('非结构化数据源首次扫描前可从空态打开探查设置', async ({ page }) => {
  await fixtures(page);
  await page.route('**/api/v1/data-source/12/metadata-status', (route) =>
    route.fulfill({ json: { code: 0, data: { syncStatus: 'PENDING' } } }));
  await page.route('**/api/v1/data-exploration/assets?*', (route) =>
    route.fulfill({ json: { code: 0, data: { records: [], total: 0, pageNo: 1, pageSize: 50 } } }));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/data-exploration/results?dataSourceId=12&dbType=KAFKA');
  const inspector = page.getByRole('complementary', { name: '元数据检查器' });
  await expect(page.getByText(/元数据尚未同步/)).toBeVisible();
  await inspector.getByRole('button', { name: '探查设置', exact: true }).click();
  await expect(page.getByRole('dialog', { name: /探查设置/ })).toBeVisible();
});

test('历史批量任务的去向在基础和连接两步均显示数据库名称', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/job/batch-definition/940003', (route) => route.fulfill({
    json: { code: 0, data: {
      id: 940003, jobName: '历史同步验收', mode: 'GUIDE_SINGLE',
      sourceType: 'DAMENG', sinkType: 'POSTGRE_SQL', sourceDatasourceId: '1', sinkDatasourceId: '2',
    } },
  }));
  await page.route('**/api/v1/data-source/option?*', (route) => {
    const target = new URL(route.request().url()).searchParams.get('usage') === 'SINK';
    return route.fulfill({ json: { code: 0, data: target ? [{ value: '2', label: '既有去向' }] : [{ value: '1', label: '既有来源' }] } });
  });
  const configuredType = page.locator('.ant-select-selection-item').getByText('PostgreSQL', { exact: true });
  await page.goto('/sync/batch-link-up/940003/detail');
  await expect(configuredType).toBeVisible();
  await page.getByRole('button', { name: /^下一步/ }).click();
  await expect(page.locator('.ant-select-selection-item').getByText('既有去向', { exact: true })).toBeVisible();
  await expect(configuredType).toBeVisible();
});
