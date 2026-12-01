import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('history fills the split panel and searches, pages and downloads the archive', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const title = '共享日志验收';
  const instanceId = '901042';
  const history = { id: instanceId, jobName: title, jobStatus: 'FINISHED', startTime: '2026-12-01 10:00:00' };
  const content = Array.from({ length: 120 }, (_, i) => `[INFO] 共享日志第 ${i + 1} 行\n`).join('');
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
  await page.route(`${log}/search?*`, (route) => {
    const index = Number(new URL(route.request().url()).searchParams.get('page'));
    return route.fulfill(json({
      total: 2, page: index, pageSize: 1, hasMore: index === 1,
      entries: [{ sequence: index, lineNumber: index, source: 'ENGINE', level: 'INFO', raw: `搜索命中 ${index}` }],
    }));
  });
  await page.route(`${log}/download`, (route) => route.fulfill({
    contentType: 'text/plain; charset=UTF-8', body: content,
  }));

  await page.goto('/sync/batch-link-up');
  await page.getByRole('button', { name: `更多任务操作 ${title}` }).click();
  await page.getByRole('menuitem', { name: '运行历史' }).click();
  const dialog = page.getByRole('dialog');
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

  await pane.getByPlaceholder(/检索完整日志/).fill('命中');
  await expect(pane.getByText('命中 2 行')).toBeVisible();
  await pane.getByRole('button', { name: '加载更多匹配项' }).click();
  await expect(pane.getByText('搜索命中 2', { exact: true })).toBeVisible();
  await pane.getByRole('button', { name: '跳到最新' }).click();
  await expect(pane.getByText('已读取运行日志', { exact: false })).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await pane.getByRole('button', { name: '下载完整日志' }).click();
  expect(await readFile(await (await downloaded).path(), 'utf8')).toBe(content);
});
