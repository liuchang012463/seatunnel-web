import { expect, test } from '@playwright/test';

const viewports = [{ width: 1440, height: 900 }, { width: 1280, height: 720 }];

test('groups run history without hiding audit capabilities', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.route('**/api/v1/job/batch-instance/page', (route) => route.fulfill({
    json: { code: 0, data: { bizData: [{
      id: 56789, jobName: '一次成功运行', jobStatus: 'FINISHED',
      definitionMode: 'SCRIPT', engineJobId: '774411000', runtimeConfig: 'env { job.mode = "BATCH" }',
    }] } },
  }));
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/sync/online-ingestion');
    await expect(page.getByRole('columnheader', { name: '任务名称' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: '运行状态' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: '调度计划' })).toBeVisible();
    await expect(page.getByRole('row', { name: /Review Alpha/ })).not.toContainText('引擎任务 ID');
    await page.getByRole('button', { name: '更多任务操作 Review Alpha' }).click();
    await page.getByRole('menuitem', { name: '运行历史' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('一次成功运行').click();
    const mainTabs = dialog.getByRole('tablist').first();
    await expect(mainTabs.getByRole('tab')).toHaveText([
      '运行日志', '监控指标', '智能排错', '过程审计与回放', '配置与信息',
    ]);
    await mainTabs.getByRole('tab', { name: '过程审计与回放' }).click();
    const auditTabs = dialog.getByRole('tablist').nth(1);
    for (const name of ['执行流程日志', '操作行为记录', '数据读取快照', '操作时序记录', '操作可视化回放']) {
      const tab = auditTabs.getByRole('tab', { name });
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
    }
    await mainTabs.getByRole('tab', { name: '配置与信息' }).click();
    await expect(dialog.getByText('774411000', { exact: true }).first()).toBeVisible();
    const preview = dialog.getByRole('button', { name: '脚本预览（高级）' });
    await expect(preview).toHaveAttribute('aria-expanded', 'false');
    await preview.click();
    await expect(dialog.getByText(/env \{\s*job.mode/)).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('OIDC and Ticket settings can each be collapsed without losing input', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.route('**/api/v1/users/currentUser', (route) => route.fulfill({
    json: { code: 0, data: { id: 1, userName: '桌面验收', access: 'admin' } },
  }));
  await page.route('**/api/v1/unified-auth/config', (route) => route.fulfill({
    json: { code: 0, data: { enabled: false, ticketEnabled: false, clientId: 'fixture-client' } },
  }));
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/operations/unified-users');
    const oidc = page.getByRole('region', { name: 'OIDC 单点登录配置' });
    const ticket = page.getByRole('region', { name: '外部单次 Ticket 配置' });
    const appId = oidc.getByLabel('应用标识');
    const ticketUrl = ticket.getByPlaceholder('https://identity.example.com/api/ticket/validate');
    const oidcSwitch = oidc.getByRole('switch').first();
    const ticketSwitch = ticket.getByRole('switch');
    await expect(appId).toBeHidden();
    await expect(ticketUrl).toBeHidden();
    await oidcSwitch.click();
    await expect(appId).toHaveValue('fixture-client');
    await appId.fill('unsaved-client');
    await ticketSwitch.click();
    await expect(ticketUrl).toBeVisible();
    await ticketUrl.fill('https://example.test/ticket');
    await oidcSwitch.click();
    await expect(appId).toBeHidden();
    await expect(ticketUrl).toBeVisible();
    await ticketSwitch.click();
    await expect(ticketUrl).toBeHidden();
    await oidcSwitch.click();
    await expect(appId).toHaveValue('unsaved-client');
    await ticketSwitch.click();
    await expect(ticketUrl).toHaveValue('https://example.test/ticket');
  }
  expect(errors).toEqual([]);
});
