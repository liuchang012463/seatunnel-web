import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('history fills the split panel and searches, pages and downloads the archive', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const title = '共享日志验收';
  const instanceId = '901042';
  const history = { id: instanceId, jobName: title, jobStatus: 'FAILED', startTime: '2026-12-01 10:00:00' };
  const content = Array.from({ length: 2000 }, (_, i) => `[INFO] 共享日志第 ${i + 1} 行\n`).join('');
  const json = (data: unknown) => ({ json: { code: 0, data } });
  const log = `**/api/v1/job-log/BATCH/${instanceId}`;

  await page.route('**/api/v1/job/batch-definition/page', (route) => route.fulfill(json({
    bizData: [{ id: '900042', jobName: title, mode: 'SCRIPT', taskType: 'BATCH', releaseState: 'OFFLINE' }],
    pagination: { total: 1, pageNo: 1, pageSize: 10 },
  })));
  await page.route('**/api/v1/job/batch-instance/page', (route) => route.fulfill(json({
    bizData: [history], pagination: { total: 1 },
  })));
  await page.route(`${log}/tail`, (route) => route.fulfill(json({
    instanceId, jobMode: 'BATCH', availability: 'RETAINED', content, startCursor: 0,
    endCursor: Buffer.byteLength(content), hasOlder: false, hasNewer: false,
  })));
  let errorRequests = 0;
  await page.route(`${log}/errors?*`, (route) => {
    if (++errorRequests === 1) return route.fulfill(json({
      total: 1, page: 1, pageSize: 10, hasMore: false, pending: true,
      events: [{ lineNumber: 0, summary: 'L0 [INSTANCE] 执行失败', lines: ['等待归档更新'] }],
    }));
    return route.fulfill(json({
      total: 1, page: 1, pageSize: 10, hasMore: false,
      events: [{ lineNumber: 3, summary: 'L3 [ENGINE] ERROR early failure',
        lines: ['L2 [ENGINE] before', 'L3 [ENGINE] ERROR early failure',
          'L4 [ENGINE] Caused by: java.sql.SQLException', 'L5 [ENGINE]    at example.Writer.write(Writer.java:9)'] }],
    }));
  });
  await page.route(`${log}/search?*`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    const index = Number(params.get('page'));
    return route.fulfill(json({
      total: 2, page: index, pageSize: 1, hasMore: index === 1,
      entries: [{ sequence: index, lineNumber: index, source: 'ENGINE', level: params.get('level') || 'INFO', raw: `搜索命中 ${index} ${params.get('level') || ''}`.trim() }],
    }));
  });
  await page.route(`${log}/download`, (route) => route.fulfill({
    contentType: 'text/plain; charset=UTF-8', body: content,
    headers: { 'content-disposition': 'attachment; filename="job-901042.log"' },
  }));

  await page.goto('/sync/batch-link-up');
  await page.getByRole('button', { name: `更多任务操作 ${title}` }).click();
  await page.getByRole('menuitem', { name: '查看详情' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('tab', { name: '报错日志' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByText('正在收集归档', { exact: false })).toBeVisible();
  await expect(dialog.getByText('报错日志 · 1 段')).toBeVisible();
  await expect(dialog.getByText(/Caused by: java.sql.SQLException/)).toBeVisible();
  await expect(dialog.getByText(/at example.Writer.write/)).toBeVisible();
  await dialog.getByRole('tab', { name: '运行日志' }).click();
  const pane = dialog.locator('.st-task-history-log-tab');
  const logs = pane.locator('.overflow-auto');
  await expect(pane.getByText('已读取运行日志', { exact: false })).toBeVisible();
  expect(await logs.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0);
  expect(await pane.evaluate((node) => {
    const frame = node.querySelector('section')!;
    return Math.abs(node.getBoundingClientRect().bottom - frame.getBoundingClientRect().bottom);
  })).toBeLessThan(2);
  await logs.evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await expect.poll(() => logs.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect(logs.getByText('[INFO] 共享日志第 2000 行', { exact: true })).toBeVisible();
  expect(await logs.locator('[data-log-line]').count()).toBeLessThan(100);

  await pane.getByPlaceholder(/检索完整日志/).fill('命中');
  await expect(pane.getByText('命中 2 行')).toBeVisible();
  await pane.getByRole('button', { name: '下一页' }).click();
  await expect(pane.locator('[data-log-line]').filter({ hasText: /^搜索命中 2$/ })).toBeVisible();
  await pane.getByRole('combobox', { name: '日志级别' }).press('ArrowDown');
  const levelRequest = page.waitForRequest((request) => request.url().includes('level=ERROR'));
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option').getByText('ERROR', { exact: true }).click();
  expect((await levelRequest).url()).toContain('level=ERROR');
  await expect(pane.locator('[data-log-line]').filter({ hasText: /^搜索命中 1 ERROR$/ })).toBeVisible();
  await pane.getByRole('button', { name: '跳到最新' }).click();
  await expect(pane.getByText('已读取运行日志', { exact: false })).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await pane.getByRole('link', { name: '下载完整日志' }).click();
  expect(await readFile(await (await downloaded).path(), 'utf8')).toBe(content);
});


test('offline history requests the selected run log on demand and filters errors', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = '921';
  const runId = '922';
  const now = new Date().toISOString();
  const data = { id, name: '离线日志验收', importType: 'ORACLE_SQL', releaseState: 'OFFLINE',
    status: 'FAILED', fileName: 'test.sql', createTime: now };
  const path = '**/api/v1/offline-import-tasks';
  const json = (data: unknown) => ({ json: { code: 0, data } });
  await page.route(`${path}/page?*`, (route) => route.fulfill(json({
    bizData: [data], pagination: { total: 1, pageNo: 1, pageSize: 10 },
  })));
  await page.route(`${path}/${id}`, (route) => route.fulfill(json(data)));
  let rawRequests = 0;
  await page.route(`${path}/${id}/history`, (route) => route.fulfill(json([
    { id: runId, taskName: data.name, status: 'FAILED', startTime: now },
  ])));
  await page.route(`${path}/${id}/history/${runId}/log`, (route) => {
    rawRequests++;
    return route.fulfill(json('读取语句成功\n任务执行失败：目标表不存在'));
  });
  await page.route(`${path}/${id}/history/${runId}/errors?*`, (route) => route.fulfill(json({
    total: 1, page: 1, pageSize: 10, hasMore: false,
    events: [{ lineNumber: 2, summary: 'L2 目标表不存在', lines: ['任务执行失败：目标表不存在'] }],
  })));
  await page.goto('/sync/file-ingest?tab=offline-import');
  await page.getByRole('button', { name: '更多任务操作 离线日志验收' }).click();
  await page.getByRole('menuitem', { name: '查看详情' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('tab', { name: '报错日志' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByText('任务执行失败：目标表不存在', { exact: true })).toBeVisible();
  expect(rawRequests).toBe(0);
  await dialog.getByRole('tab', { name: '配置与信息' }).click();
  await expect(dialog.getByRole('region', { name: '配置与信息' }).getByText(data.fileName)).toBeVisible();
  expect(rawRequests).toBe(0);
  await dialog.getByRole('tab', { name: '运行日志' }).click();
  const logs = dialog.getByLabel('离线导入运行日志');
  await expect(logs.locator('[data-log-line]').filter({ hasText: '读取语句成功' })).toBeVisible();
  expect(rawRequests).toBe(1);
});

test('cloud edge switches between error pages and cursor-bounded raw logs', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const task = { id: '923', name: '云边日志验收', status: 'FAILED', sinkType: 'MYSQL',
    endpoint: 'edge.example:9999', sinkConfigJson: '{"targetTableName":"events"}' };
  const path = '**/api/v1/cloud-edge/tasks';
  const json = (data: unknown) => ({ json: { code: 0, data } });
  await page.route(path, (route) => route.fulfill(json([task])));
  await page.route('**/api/v1/edge-access/configs', (route) => route.fulfill(json([])));
  await page.route(`${path}/${task.id}/hocon`, (route) => route.fulfill(json('source { EdgeSocket {} }')));
  await page.route(`${path}/${task.id}/logs/tail*`, (route) => {
    const older = new URL(route.request().url()).searchParams.has('beforeCursor');
    return route.fulfill(json({
      content: older ? '早期日志已读' : '最新日志已读', startCursor: older ? 0 : 100,
      endCursor: older ? 100 : 200, hasOlder: !older, hasNewer: older,
    }));
  });
  let reject = true;
  await page.route(`${path}/${task.id}/logs/errors?*`, (route) => {
    if (reject) return route.fulfill({ status: 502, body: 'Bad Gateway' });
    return route.fulfill(json({
      total: 1, page: 1, pageSize: 10, hasMore: false,
      events: [{ lineNumber: 1, summary: 'L1 配置失败', lines: ['Caused by: CloudEdgeException'] }],
    }));
  });
  await page.goto('/sync/cloud-edge');
  await page.getByRole('tab', { name: '云边协同任务' }).click();
  await page.getByRole('button', { name: '查看详情' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('tab', { name: '报错日志' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByText('读取云边日志失败')).toBeVisible();
  reject = false;
  await dialog.getByRole('button', { name: '刷新报错日志', exact: true }).click();
  await expect(dialog.getByText('Caused by: CloudEdgeException')).toBeVisible();
  await dialog.getByRole('tab', { name: '运行日志' }).click();
  const logs = dialog.getByLabel('云边运行日志').locator('[data-log-line]');
  await expect(logs).toHaveText('最新日志已读');
  await dialog.getByRole('button', { name: '加载更早日志' }).click();
  await expect(logs).toHaveText('早期日志已读');
  await dialog.getByRole('button', { name: '加载更新日志' }).click();
  await expect(logs).toHaveText('最新日志已读');
  await dialog.getByRole('tab', { name: '配置与信息' }).click();
  await expect(dialog.getByText('MySQL · events', { exact: true })).toBeVisible();
  await dialog.getByRole('tab', { name: 'HOCON', exact: true }).click();
  await expect(dialog.getByText('source { EdgeSocket {} }')).toBeVisible();
});
