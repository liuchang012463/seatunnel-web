import { expect, test, type Page } from '@playwright/test';

const sources = [
  { id: '61', name: '验收 ZeoneDB-D 源', dbType: 'ZEONEDB' },
  { id: '62', name: '验收 Doris 源', dbType: 'DORIS' },
  { id: '63', name: '验收 Elasticsearch 源', dbType: 'ELASTICSEARCH' },
  { id: '64', name: '验收 Kafka 源', dbType: 'KAFKA' },
  { id: '65', name: '验收 HTTP 源', dbType: 'HTTP' },
].map((item) => ({ ...item, sourceEnabled: true, sinkEnabled: item.dbType !== 'HTTP', metadataSyncStatus: 'READY', status: 'ENABLED' }));

const api = '/api/v1';
const result = (data: unknown) => ({ json: { code: 0, data } });

async function fixtures(page: Page) {
  await page.route(`**${api}/users/currentUser`, (route) => route.fulfill(result({ id: 1, userid: '1', userName: '验收管理员', access: 'admin' })));
  await page.route(`**${api}/data-source/all`, (route) => route.fulfill(result(sources)));
  await page.route(`**${api}/data-source/page`, (route) => {
    const { dbTypes, pageNo, pageSize } = route.request().postDataJSON();
    const rows = sources.filter(({ dbType }) => !dbTypes || dbTypes.includes(dbType));
    return route.fulfill(result({ bizData: rows, pagination: { pageNo, pageSize, total: rows.length } }));
  });
  await page.route(`**${api}/data-source-units/active`, (route) => route.fulfill(result([])));
  await page.route(`**${api}/data-inventory/summary*`, (route) => route.fulfill(result({ dataSourceCount: sources.length })));
}

test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 7_000 });

test('数据源管理、探查任务和结果统一 OLAP 归属与类型名称', async ({ page }) => {
  await fixtures(page);
  await page.goto('/data-source');
  await page.getByRole('button', { name: 'OLAP 数据库', exact: true }).click();
  await expect(page.getByText('验收 Doris 源', { exact: true })).toBeVisible();
  await expect(page.getByText('验收 Elasticsearch 源', { exact: true })).toBeVisible();
  await expect(page.getByText('验收 ZeoneDB-D 源', { exact: true })).toHaveCount(0);

  await page.goto('/data-exploration/overview');
  await expect(page.getByRole('row', { name: /验收 ZeoneDB-D 源/ })).toBeVisible();
  const filters = page.locator('.exploration-overview-filters');
  await filters.getByTitle('关系型数据库', { exact: true }).click();
  await page.locator('.ant-select-dropdown:visible').getByText('OLAP 数据库', { exact: true }).click();
  await expect(page.getByRole('row', { name: /验收 Elasticsearch 源/ })).toContainText('Elasticsearch');
  await expect(page.getByRole('row', { name: /验收 ZeoneDB-D 源/ })).toHaveCount(0);

  await page.goto('/data-exploration/results');
  const catalog = page.locator('.results-catalog');
  await expect(catalog.locator('.results-type-entry strong')).toHaveText([
    '关系型数据库', 'OLAP 数据库', '消息队列', '文件与对象存储', 'API 服务', '其他',
  ]);
  await catalog.getByRole('button', { name: /OLAP 数据库/ }).click();
  const results = page.getByRole('main', { name: '探查结果列表' });
  await expect(results.locator('.results-source-row')).toHaveCount(2);
  await expect(results.getByText('Elasticsearch', { exact: true })).toBeVisible();
  await expect(results.getByText('搜索引擎', { exact: true })).toHaveCount(0);
});

test('批量任务的来源筛选与云边任务去向选择复用分类，保留真实 ZEONEDB 参数', async ({ page }) => {
  await fixtures(page);
  const queryTypes: unknown[] = [];
  await page.route(`**${api}/job/batch-definition/page`, (route) => {
    queryTypes.push(route.request().postDataJSON().sourceType);
    return route.fulfill(result({ bizData: [], pagination: { total: 0 } }));
  });
  await page.goto('/sync/batch-link-up');
  await page.getByRole('button', { name: /展\s*开/ }).click();
  const sourceType = page.locator('#task-search-source-type');
  await sourceType.press('ArrowDown');
  let popup = page.locator('.ant-select-dropdown:visible');
  await expect(popup.getByText('关系型数据库', { exact: true })).toBeVisible();
  await sourceType.fill('POSTGRE_SQL');
  await expect(popup.getByText('PostgreSQL', { exact: true })).toBeVisible();
  await sourceType.fill('ZEONEDB');
  await popup.getByText('ZeoneDB-D', { exact: true }).click();
  await page.getByRole('button', { name: /^搜\s*索$/ }).click();
  await expect.poll(() => queryTypes.at(-1)).toBe('ZEONEDB');

  await page.goto('/sync/cloud-edge/create');
  await page.getByRole('combobox', { name: '去向类型' }).press('ArrowDown');
  popup = page.locator('.ant-select-dropdown:visible');
  await expect(popup.getByText('关系型数据库', { exact: true })).toBeVisible();
  await popup.getByText('ZeoneDB-D', { exact: true }).click();
  await expect(page.getByRole('textbox', { name: '任务名称' })).toHaveValue('边缘接入-至-ZeoneDB-D任务');
});

test('逻辑入湖将 PostgreSQL 适配器枚举显示为统一产品名', async ({ page }) => {
  await fixtures(page);
  const datasource = {
    sourceDataSourceId: 61, sourceDataSourceName: '验收 PostgreSQL 源', dbType: 'POSTGRE_SQL',
  };
  const logical = {
    id: 71, sourceDataSourceId: 61, adapter: 'POSTGRESQL', scope: 'ALL',
    resourceStatus: 'READY', validationStatus: 'VALID',
  };
  const listed = (bizData: unknown[]) => result({ bizData, pagination: { total: bizData.length } });
  await page.route(`**${api}/lake/physical/datasources/page`, (route) => route.fulfill(listed([datasource])));
  await page.route(`**${api}/lake/logical/catalogs/page`, (route) => route.fulfill(listed([logical])));
  await page.route(`**${api}/lake/warehouse`, (route) => route.fulfill(result({ configured: true, catalogReady: true })));
  await page.goto('/lake/logical-access');
  const row = page.getByRole('row', { name: /验收 PostgreSQL 源/ });
  await expect(row.getByText('PostgreSQL', { exact: true })).toBeVisible();
  await expect(row.getByText('POSTGRESQL', { exact: true })).toHaveCount(0);
});


test('协议列表仍可通过历史类型枚举搜索 CDC，但不展示内部枚举', async ({ page }) => {
  await fixtures(page);
  await page.route(`**${api}/protocols/options?summary=true`, (route) => route.fulfill(result({
    protocols: [
      { id: 8, code: 'POSTGRE_SQL', name: 'PostgreSQL JDBC', category: 'RELATIONAL', dataSourceTypes: ['POSTGRE_SQL'], supportSource: true },
      { id: 9, code: 'POSTGRESQL-CDC', name: 'PostgreSQL CDC', category: 'CDC', dataSourceTypes: ['POSTGRE_SQL'], supportSource: true },
      { id: 10, code: 'MYSQL', name: 'MySQL JDBC', category: 'RELATIONAL', dataSourceTypes: ['MYSQL'], supportSource: true },
    ],
    components: [],
  })));
  await page.goto('/operations/protocol?tab=docs');
  await page.getByRole('searchbox', { name: '搜索协议' }).fill('POSTGRE_SQL');
  const jdbc = page.getByRole('row', { name: /PostgreSQL JDBC/ });
  const cdc = page.getByRole('row', { name: /PostgreSQL CDC/ });
  await expect(jdbc).toBeVisible();
  await expect(cdc.getByText('PostgreSQL', { exact: true })).toBeVisible();
  await expect(cdc.getByText('POSTGRE_SQL', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('row', { name: /MySQL JDBC/ })).toHaveCount(0);
});
