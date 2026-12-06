import { expect, test } from '@playwright/test';

test.use({ actionTimeout: 7000 });

const reply = (data: unknown) => ({ json: { code: 0, data } });
const cases = [
  { route: 'batch-link-up', id: '907101', taskType: 'BATCH', mode: 'GUIDE_MULTI', title: '未运行的批量引接' },
  { route: 'file-transfer', id: '907102', taskType: 'FILE_TRANSFER', mode: 'FILE_SYNC', title: '未运行的文件传输' },
  { route: 'file-ingest', id: '907103', taskType: 'FILE_INGEST', mode: 'GUIDE_SINGLE', title: '未运行的文件导入' },
  { route: 'stream-link-up', id: '907104', taskType: 'BATCH', mode: 'GUIDE_MULTI', title: '未运行的实时引接' },
] as const;

for (const item of cases) {
  test(`${item.title}从查看详情读取只读配置与脱敏 HOCON`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const stream = item.route === 'stream-link-up';
    const prefix = `/api/v1/job/${stream ? 'streaming' : 'batch'}-definition`;
    const row = { id: item.id, jobName: item.title, mode: item.mode, clientId: '1', taskType: item.taskType,
      releaseState: 'ONLINE', sourceType: 'SFTP', sinkType: 'MYSQL', sourceDatasourceName: '验收来源库',
      sinkDatasourceName: '验收目标库', executionMode: 'AUTO', cronExpression: '0 17 2 * * ?' };
    await page.route(`**${prefix}/page`, (route) => route.fulfill(reply({
      bizData: [row], pagination: { total: 1, pageNo: 1, pageSize: 10 },
    })));
    let hasRuns = false;
    await page.route(`**/api/v1/job/${stream ? 'streaming' : 'batch'}-instance/page`, (route) => {
      const filters = route.request().postDataJSON();
      const runs = hasRuns && !filters.keyword ? [
        { id: '907194', jobName: '验收运行甲', jobStatus: 'FINISHED', definitionMode: 'SCRIPT', engineJobId: '7014' },
        { id: '907195', jobName: '验收运行乙', jobStatus: 'FINISHED', definitionMode: 'SCRIPT', engineJobId: '7015' },
      ] : [];
      return route.fulfill(reply({ bizData: runs, pagination: { total: runs.length } }));
    });
    await page.route(`**${prefix}/${row.id}`, (route) => route.fulfill(reply(row)));
    let scripts = 0;
    await page.route(new RegExp(`${prefix}/${row.id}/configuration(?:[?].*)?$`), (route) => {
      const includeHocon = new URL(route.request().url()).searchParams.get('includeHocon') === 'true';
      if (includeHocon) scripts++;
      return route.fulfill(reply({
        tables: [{ source: 'source_orders', target: 'sink_orders' }],
        ...(includeHocon ? { hocon: 'source { Jdbc { password = "******" } }' } : {}),
      }));
    });
    await page.goto('/sync/' + item.route);
    const task = page.getByRole('row', { name: new RegExp(item.title) });
    await task.getByRole('button', { name: /更多(?:实时)?任务操作/ }).click();
    await expect(page.getByRole('menuitem', { name: /查看配置$/ })).toHaveCount(0);
    await page.getByRole('menuitem', { name: /查看详情$/ }).click();
    const dialog = page.getByRole('dialog', { name: '任务详情 · ' + item.title });
    const config = dialog.getByRole('region', { name: '配置与信息' });
    await expect(config.getByText('验收来源库')).toBeVisible();
    await expect(config.getByText('验收目标库')).toBeVisible();
    await expect(config.getByRole('row', { name: /source_orders/ })).toContainText('sink_orders');
    await expect(config.getByText(stream ? '持续运行' : '0 17 2 * * ?', { exact: true })).toBeVisible();
    expect(scripts).toBe(0);
    await config.getByRole('button', { name: 'HOCON 预览' }).click();
    await expect(config.getByText(/password = "\*\*\*\*\*\*"/)).toBeVisible();
    expect(scripts).toBe(1);
    await expect(dialog.getByRole('button', { name: '保存配置', exact: true })).toHaveCount(0);
    if (stream) {
      hasRuns = true;
      await dialog.getByRole('button', { name: /刷新/ }).first().click();
      await dialog.getByText('验收运行甲', { exact: true }).first().click();
      await expect(dialog.getByRole('tab', { name: '智能排错' })).toBeVisible();
      await dialog.getByText('验收运行乙', { exact: true }).first().click();
      await dialog.getByRole('tab', { name: '配置与信息' }).click();
      await expect(dialog.getByText('7015', { exact: true }).first()).toBeVisible();
      await dialog.locator('input.history-filter-input, .history-filter-input input').fill('没有匹配');
      await expect(config.getByText('验收来源库')).toBeVisible();
      await expect(dialog.getByRole('tab', { name: '智能排错' })).toHaveCount(0);
    }
  });
}

test('离线 SQL 任务的运行记录不可用时仍可查看只读配置', async ({ page }) => {
  const item = { id: '907105', name: '未运行的离线导入', releaseState: 'ONLINE', status: 'PENDING',
    importType: 'KINGBASE_SQL', fileName: 'initial.sql', targetDatasourceId: '98',
    targetDatasourceName: '离线目标库', targetDatabase: 'archive', targetSchema: 'sales',
    scheduleConfig: { executionMode: 'AUTO', cronExpression: '0 33 4 * * ?' } };
  await page.route('**/api/v1/offline-import-tasks/page?*', (route) =>
    route.fulfill(reply({ bizData: [item], pagination: { total: 1 } })));
  await page.route('**/api/v1/offline-import-tasks/907105', (route) => route.fulfill(reply(item)));
  await page.route('**/api/v1/offline-import-tasks/907105/history', (route) =>
    route.fulfill({ json: { code: 9999, msg: 'run source unavailable' } }));
  await page.goto('/sync/file-ingest?tab=offline-import');
  await page.getByRole('row', { name: /未运行的离线导入/ }).getByRole('button', { name: /更多任务操作/ }).click();
  await expect(page.getByRole('menuitem', { name: /查看配置$/ })).toHaveCount(0);
  await page.getByRole('menuitem', { name: /查看详情$/ }).click();
  const detail = page.getByRole('dialog', { name: '任务详情 · 未运行的离线导入' });
  const config = detail.getByRole('region', { name: '配置与信息' });
  await expect(detail.getByText('无法载入任务运行记录，请重试。')).toBeVisible();
  await expect(config.getByText('initial.sql')).toBeVisible();
  await expect(config.getByText('离线目标库 / archive / sales')).toBeVisible();
  await expect(config.getByText('0 33 4 * * ?')).toBeVisible();
});
