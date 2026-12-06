import { expect, test, type Page, type Route } from '@playwright/test';

type Row = Record<string, unknown>;
type Mode = 'full' | 'one' | 'empty';
type MatrixCase = {
  key: string; path: string; density: 'single' | 'task' | 'card';
  select?: (page: Page) => Promise<void>;
  cardSelector?: string;
};

const timestamp = '2026-12-06 10:00:00';
const choose = (role: 'tab' | 'button', name: string) =>
  (page: Page) => page.getByRole(role, { name, exact: true }).click();
const lists: MatrixCase[] = [
  { key: 'datasource', path: '/data-source?view=list', density: 'single' },
  { key: 'batch', path: '/sync/batch-link-up', density: 'task' },
  { key: 'realtime', path: '/sync/stream-link-up', density: 'task' },
  { key: 'file-sync', path: '/sync/file-transfer', density: 'task' },
  { key: 'file-ingest', path: '/sync/file-ingest', density: 'task' },
  { key: 'offline-import', path: '/sync/file-ingest?tab=offline-import', density: 'task' },
  { key: 'exploration', path: '/data-exploration/tasks', density: 'single' },
  { key: 'physical', path: '/lake/resources', density: 'single' },
  { key: 'logical', path: '/lake/logical-access', density: 'single' },
  { key: 'lifecycle', path: '/lake/lifecycle', density: 'single' },
  { key: 'files', path: '/lake/file-resources', density: 'single' },
  { key: 'edge-configs', path: '/sync/cloud-edge', density: 'single' },
  { key: 'edge-tasks', path: '/sync/cloud-edge?tab=tasks', density: 'single' },
  { key: 'protocols', path: '/operations/protocol?tab=docs', density: 'single' },
  { key: 'security', path: '/operations/security', density: 'single' },
  { key: 'identities', path: '/operations/unified-users', density: 'single' },
  { key: 'records', path: '/alarm', density: 'task' },
  { key: 'dictionary', path: '/knowledge-management', density: 'single' },
  { key: 'master-data', path: '/data-source/master-data', density: 'single' },
  { key: 'open-api', path: '/open-api', density: 'card', cardSelector: '.open-api-results button:has-text("查看详情")' },
];

function input(route: Route) {
  const request = route.request();
  return request.method() === 'POST' ? request.postDataJSON() || {}
    : Object.fromEntries(new URL(request.url()).searchParams);
}

async function installFixtures(page: Page, getMode: () => Mode) {
  const build = (fn: (index: number) => Row) => Array.from({ length: getMode() === 'full' ? 21 : getMode() === 'one' ? 1 : 0 },
    (_, index) => fn(index + 1));
  const reply = (route: Route, data: unknown) => route.fulfill({ json: { code: 0, data } });
  const fixed = (path: string, data: unknown) => page.route('**/api/v1' + path, (route) => reply(route, data));
  const collection = (path: string, create: (index: number) => Row) =>
    page.route('**/api/v1' + path, (route) => reply(route, build(create)));
  const paged = (path: string, create: (index: number) => Row, format: 'default' | 'list' | 'records' = 'default') =>
    page.route('**/api/v1' + path, (route) => {
      const params = input(route);
      const pageNo = Number(params.pageNo || 1);
      const pageSize = Number(params.pageSize || 15);
      const all = build(create);
      const rows = all.slice((pageNo - 1) * pageSize, pageNo * pageSize);
      const total = all.length;
      return reply(route, format === 'default' ? { bizData: rows, pagination: { pageNo, pageSize, total } }
        : { [format]: rows, total });
    });
  const ds = (id: number) => ({ id, name: '数据库 ' + id, dbType: 'MYSQL', jdbcUrl: 'jdbc:mysql:example',
    sourceEnabled: true, sinkEnabled: true, status: 'ENABLED', unitName: '验收单位', systemName: '验收系统' });
  const task = (id: number) => ({ id, jobName: '任务 ' + id, name: '任务 ' + id, createTime: timestamp, updateTime: timestamp,
    status: 'OFFLINE', lastJobStatus: 'FINISHED', mode: 'GUIDE_SINGLE', sourceType: 'MYSQL', sinkType: 'MYSQL',
    executionMode: id % 2 ? 'AUTO' : 'MANUAL', cronExpression: id % 2 ? '0 30 10 * * ?' : undefined,
    lastScheduleTime: timestamp, nextScheduleTime: timestamp });
  await fixed('/users/currentUser', { id: 1, userid: '1', userName: '验收管理员', access: 'admin' });
  await fixed('/data-source-units/active', [{ id: 1, unitName: '验收单位' }]);
  await fixed('/data-inventory/summary*', {});
  await fixed('/data-source/all', [ds(1)]);
  await paged('/data-source/page', ds);
  await paged('/job/batch-definition/page', task);
  await paged('/job/streaming-definition/page', task);
  await paged('/offline-import-tasks/page?*', (id) => ({ ...task(id), importType: 'KINGBASE_SQL', targetDatasourceId: '1' }));
  await paged('/lake/physical/datasources/page', (id) => ({
    sourceDataSourceId: id, sourceName: '物理入湖 ' + id, connectorType: 'MYSQL', resourceStatus: 'READY',
  }));
  await paged('/lake/logical/catalogs/page', (id) => ({
    id, sourceDataSourceId: id, targetCatalogName: 'catalog_' + id, adapter: 'MYSQL', scope: 'ALL',
    sourceName: '逻辑入湖 ' + id, resourceStatus: 'READY', validationStatus: 'VALID',
  }));
  await paged('/lake/lifecycle/policies/page', (id) => ({
    id, policyName: '日分区保留策略 ' + id, status: 'ACTIVE', granularity: 'DAY', retentionCount: 7,
  }));
  await fixed('/lake/warehouse', { configured: true, catalogReady: true });
  await collection('/file-resources?*', (id) => ({
    id, name: 'file-' + id + '.csv', path: '/file-' + id + '.csv', status: 'READY', resourceType: 'FILE',
  }));
  await paged('/file-resources/upload-records?*', (id) => ({ id, fileName: 'upload-' + id + '.csv', status: 'SUCCESS' }));
  await fixed('/edge-access/package', null);
  await collection('/edge-access/configs', (id) => ({
    id, name: '边缘配置 ' + id, endpoint: 'edge.example:9999', inputPathsJson: '["/tmp/fixture"]',
  }));
  await collection('/cloud-edge/tasks', (id) => ({
    id, name: '云边任务 ' + id, endpoint: 'edge.example:9999', status: 'FINISHED',
    sinkConfigJson: '{"targetTableName":"orders"}', sinkType: 'MYSQL',
  }));
  await page.route('**/api/v1/protocols/options?summary=true', (route) => reply(route, {
    protocols: build((id) => ({ id, name: '验收协议 ' + id, code: 'FIXTURE' + id, category: 'RELATIONAL',
      dataSourceTypes: ['MYSQL'], supportSource: true, supportSink: true })),
    components: [],
  }));
  await fixed('/security/overview', { cryptoSelfCheckStatus: 'READY', staticEncryptionEnabled: true });
  await paged('/security/keys?*', (id) => ({
    id, name: '验收密钥 ' + id, keyCode: 'fixture-' + id, version: 1, referencedJobCount: 0, algorithm: 'AES-256-GCM', usageScene: 'TRANSPORT', status: 'ENABLED',
  }), 'records');
  await paged('/security/client-auth?*', (id) => ({
    id, name: '验收凭证 ' + id, maskedToken: '••••a1b2', status: 'AUTHORIZED',
  }), 'records');
  await fixed('/unified-auth/config', { enabled: false });
  await fixed('/unified-auth/local-users', []);
  await collection('/unified-auth/mappings', (id) => ({
    identityId: id, issuer: 'https://identity.example', subject: 'account-' + id, displayName: '外部身份 ' + id,
  }));
  await fixed('/alarm/channels', [{ id: 1, enabled: 1, channelType: 'WEBHOOK' }]);
  await fixed('/alarm/rules', [{ id: 1, enabled: 1 }]);
  await paged('/alarm/records?*', (id) => ({
    id, jobName: '告警任务 ' + id, newStatus: 'FAILED', severity: 'WARN', channelType: 'WEBHOOK',
    success: 1, content: '告警内容', sentTime: timestamp,
  }), 'list');
  await paged('/connector-param-meta/page', (id) => ({
    id, connectorName: 'JDBC', paramName: 'param_' + id, paramType: 'string', requiredFlag: 1, connectorType: 'Source',
  }));
  await paged('/time-variable/page', (id) => ({ id, paramName: 'time_' + id, valueType: 'DYNAMIC', variableSource: 'CUSTOM' }), 'records');
  await paged('/data-source-units/page', (id) => ({ id, unitName: '验收单位 ' + id, enabled: 1 }));
  await paged('/business-systems/page', (id) => ({ id, systemName: '验收系统 ' + id, enabled: 1 }));
  await page.route('**/v3/api-docs', (route) => route.fulfill({ json: {
    openapi: '3.0.3',
    paths: Object.fromEntries(build((id) => ({ id })).map(({ id }) => [
      '/api/fixture/' + id, { get: { summary: '验收接口 ' + id, tags: ['fixture-controller'] } },
    ])),
  } }));
}

const screenSizes = [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }];
const pageSizes = { single: 15, task: 10, card: 12 };
test.use({ actionTimeout: 7000 });

// Secondary tabs share their parent page's density, but each has independent list state.
const cases: MatrixCase[] = [
  ...lists,
  { key: 'upload-history', path: '/lake/file-resources', density: 'single', select: choose('tab', '上传记录') },
  { key: 'client-auth', path: '/operations/security', density: 'single', select: choose('tab', '采集端身份鉴权（EdgeSocket Token）') },
  { key: 'time-variables', path: '/knowledge-management', density: 'single', select: (p) => p.getByRole('button', { name: /时间变量/ }).first().click() },
  { key: 'business-systems', path: '/data-source/master-data', density: 'single', select: choose('tab', '业务系统管理') },
];

for (const screen of screenSizes) {
  for (const item of cases) {
    test(`桌面列表密度 ${screen.width}×${screen.height} ${item.key}`, async ({ page }, testInfo) => {
      await page.setViewportSize(screen);
      let mode: Mode = 'full';
      await installFixtures(page, () => mode);
      let footerTop = 0;
      for (const volume of ['full', 'one', 'empty'] as const) {
        mode = volume;
        await page.goto(item.path);
        await item.select?.(page);
        if (item.key === 'records') await expect(page.locator('.alarm-page__views')).toHaveCSS('transform', 'none');
        const pager = page.locator('.st-list-pagination:visible');
        const size = pageSizes[item.density];
        const expected = volume === 'full' ? size : volume === 'one' ? 1 : 0;
        const rows = page.locator(item.cardSelector ?? '.st-list-table:visible .ant-table-body tr[data-row-key], .st-list-pro:visible .ant-table-body tr[data-row-key]');
        await expect(rows).toHaveCount(expected);
        await expect(pager.locator('.ant-select-selection-item')).toHaveText(size + ' 条/页');
        await expect(pager).toBeInViewport({ ratio: 1 });
        await expect(pager).toHaveCSS('height', '52px');
        if (volume === 'full') footerTop = (await pager.boundingBox())!.y;
        else expect(Math.abs((await pager.boundingBox())!.y - footerTop)).toBeLessThan(2);
        const pageScroll = await page.locator('.ant-pro-layout-content').first().evaluate((el) => el.scrollHeight - el.clientHeight);
        expect(pageScroll).toBeLessThanOrEqual(1);
        if (volume === 'empty') await expect(pager.locator('.ant-pagination-next button')).toBeDisabled();
        if (volume !== 'full') continue;
        if (item.density !== 'card') {
          const header = page.locator('.st-list-table:visible .ant-table-header, .st-list-pro:visible .ant-table-header');
          const body = page.locator('.st-list-table:visible .ant-table-body, .st-list-pro:visible .ant-table-body');
          const y = (await header.boundingBox())!.y;
          const headingHeight = (await header.locator('th').first().boundingBox())!.height;
          expect(headingHeight).toBeGreaterThanOrEqual(40);
          expect(headingHeight).toBeLessThanOrEqual(item.density === 'task' ? 44 : 40);
          await expect(rows.first().locator('td').first()).toHaveCSS('font-size', '14px');
          const height = (await rows.first().boundingBox())!.height;
          expect(height).toBeGreaterThanOrEqual(item.density === 'task' ? 68 : 44);
          const cellHeight = await rows.first().locator('td').evaluateAll((cells) => cells.map((cell) => ({
            text: cell.textContent?.slice(0, 30),
            widgets: Array.from(cell.children, (child) => [child.className, child.getBoundingClientRect().height]),
          })));
          expect(height, JSON.stringify(cellHeight)).toBeLessThanOrEqual(item.density === 'task' ? 74 : 46);
          if (item.key === 'batch') {
            const time = rows.first().locator('.task-metric__value[tabindex="0"]').first();
            await time.focus();
            await expect(page.getByRole('tooltip')).toHaveText(timestamp);
            await page.getByRole('main').locator('input').first().focus();
          }
          await body.evaluate((el) => { el.scrollTop = el.scrollHeight; });
          expect((await header.boundingBox())!.y).toBeCloseTo(y, 0);
          expect((await pager.boundingBox())!.y).toBeCloseTo(footerTop, 0);
        }
        if (process.env.LIST_DENSITY_SCREENSHOTS === '1') {
          await page.screenshot({ path: testInfo.outputPath(`${screen.width}-${item.key}.png`) });
        }
        await pager.locator('.ant-pagination-next button').click();
        await expect(rows).toHaveCount(21 - size > size ? size : 21 - size);
        expect((await pager.boundingBox())!.y).toBeCloseTo(footerTop, 0);
      }
    });
  }
}
