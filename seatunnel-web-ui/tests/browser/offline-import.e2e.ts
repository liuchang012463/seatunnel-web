import { expect, test } from '@playwright/test';

for (const entry of ['CSV 文件', '离线三级采报工具']) {
  test(`${entry} 创建任务默认使用 ZeoneDB-D，去向可切换至 Vastbase 并切回`, async ({ page }) => {
    await page.route('**/api/v1/users/currentUser', (route) => route.fulfill({
      json: { code: 0, data: { id: 1, userid: '1', userName: '验收管理员', access: 'admin' } },
    }));
    await page.route('**/api/v1/job/batch-definition/get-unique-id', (route) => route.fulfill({
      json: { code: 0, data: '94001' },
    }));
    await page.goto('/sync/file-ingest/select');
    await page.getByRole('button', { name: new RegExp(`进入.*${entry}$`) }).click();
    await expect(page).toHaveURL(/\/sync\/file-ingest\/94001\/detail\?/);

    const target = page.locator('.custom-ant-select-selector').filter({ hasText: '去向' });
    const dropdown = page.locator('.ant-select-dropdown:visible');
    await expect(target).toContainText('ZeoneDB-D');
    await target.getByRole('combobox').press('ArrowDown');
    await expect(dropdown.locator('.ant-select-item-option')).toHaveText(['ZeoneDB-D', '海量（Vastbase）']);
    await dropdown.getByText('海量（Vastbase）', { exact: true }).click();
    await expect(target).toContainText('海量（Vastbase）');
    await target.getByRole('combobox').press('ArrowDown');
    await dropdown.getByText('ZeoneDB-D', { exact: true }).click();
    await expect(target).toContainText('ZeoneDB-D');
  });
}
