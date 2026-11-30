import { expect, test } from '@playwright/test';

test('switches the three online ingestion tabs and keeps iframe navigation isolated', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Missing message')) errors.push(message.text());
  });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/bi');
    const nav = page.getByRole('navigation', { name: '主导航' });
    await expect(nav.getByRole('link', { name: '态势大屏' })).toHaveAttribute('aria-current', 'page');
    await nav.getByText('数据引接', { exact: true }).click();
    await nav.getByRole('link', { name: '在线数据引接' }).click();
    const tabs = page.getByRole('tablist');
    await expect(tabs.getByRole('tab', { name: '批量同步' })).toHaveAttribute('aria-selected', 'true');
    await tabs.getByRole('tab', { name: '实时同步' }).click();
    await expect(page).toHaveURL(/\/sync\/stream-link-up(?:\?|$)/);
    await expect(nav.getByRole('link', { name: '在线数据引接' })).toHaveAttribute('aria-current', 'location');
    await tabs.getByRole('tab', { name: '文件同步' }).click();
    await expect(page).toHaveURL(/\/sync\/file-transfer(?:\?|$)/);

    await page.goto('/sync/file-resources?from=legacy');
    await expect(page.getByText('当前目录资源', { exact: true })).toBeVisible();
    await expect(page).toHaveTitle('文件资源库 - 数据采集引接软件');
    await expect(nav.getByRole('link', { name: '文件资源库' })).toHaveAttribute('aria-current', 'page');
    await expect(page).toHaveURL(/\/sync\/file-resources\?from=legacy$/);

    await page.goto('/iframe/sync/online-ingestion');
    await expect(nav).toHaveCount(0);
    await page.getByRole('tab', { name: '实时同步' }).click();
    await expect(page).toHaveURL(/\/iframe\/sync\/stream-link-up(?:\?|$)/);
  }
  expect(errors).toEqual([]);
});

test('password login shows the account and successful logout returns to login', async ({ page }) => {
  let loggedIn = false;
  let logoutCount = 0;
  await page.route('**/api/v1/unified-auth/oidc/provider', (route) => route.fulfill({
    json: { code: 0, data: { authenticationMode: 'PASSWORD', enabled: false } },
  }));
  await page.route('**/api/v1/users/currentUser', (route) => route.fulfill({
    json: loggedIn
      ? { code: 0, data: { userid: '2', name: '普通验收账号', access: 'user' } }
      : { code: 1, msg: 'NOT_LOGIN' },
  }));
  await page.route('**/api/v1/login', (route) => {
    expect(route.request().method()).toBe('POST');
    loggedIn = true;
    return route.fulfill({ json: { code: 0 } });
  });
  await page.route('**/api/v1/signOut', (route) => {
    expect(route.request().method()).toBe('POST');
    loggedIn = false;
    logoutCount += 1;
    return route.fulfill({ json: { code: 0 } });
  });

  await page.goto('/login');
  const signIn = page.getByRole('button', { name: '使用本地账号登录' });
  await expect(page.getByRole('heading', { name: '登录数据采集引接软件' })).toBeVisible();
  await page.getByLabel('本地账号').fill('普通验收账号');
  await page.getByLabel('密码', { exact: true }).fill('test-fixture-password');
  await signIn.click();

  const account = page.getByRole('button', { name: '打开账号菜单' });
  await expect(account).toContainText('普通验收账号');
  await expect(account).toContainText('普通用户');
  const nav = page.getByRole('navigation', { name: '主导航' });
  await nav.getByText('系统管理', { exact: true }).click();
  await expect(nav.getByRole('link', { name: '参数与变量字典' })).toBeVisible();
  await expect(nav.getByRole('link', { name: '统一用户' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: '扩展能力规划' })).toHaveCount(0);
  await account.click();
  await page.getByRole('menuitem', { name: '退出登录' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(signIn).toBeVisible();
  expect(logoutCount).toBe(1);
});

test('development bypass identifies the account without offering logout', async ({ page }) => {
  await page.route('**/api/v1/unified-auth/oidc/provider', (route) => route.fulfill({
    json: { code: 0, data: { authenticationMode: 'DEV_BYPASS', enabled: false } },
  }));
  await page.route('**/api/v1/users/currentUser', (route) => route.fulfill({
    json: { code: 0, data: { userid: '1', name: '默认账号', access: 'admin' } },
  }));

  await page.goto('/bi');
  await expect(page.getByText('默认账号', { exact: true })).toBeVisible();
  await expect(page.getByText('管理员', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('免登录', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '打开账号菜单' })).toHaveCount(0);
  const nav = page.getByRole('navigation', { name: '主导航' });
  await nav.getByText('系统管理', { exact: true }).click();
  await expect(nav.getByRole('link', { name: '统一用户' })).toBeVisible();

  await page.goto('/login');
  await expect(page.getByText('当前处于免登录开发模式')).toBeVisible();
  await expect(page.getByText('DEV_BYPASS', { exact: false })).toHaveCount(0);
});

test('keeps disabled pagination visible at the foot of empty lists', async ({ page }) => {
  const empty = { bizData: [], pagination: { pageNo: 1, pageSize: 20, total: 0 } };
  for (const api of [
    '/api/v1/data-source/page',
    '/api/v1/lake/physical/datasources/page',
    '/api/v1/lake/logical/catalogs/page',
    '/api/v1/lake/lifecycle/policies/page',
  ]) {
    await page.route(`**${api}`, (route) => route.fulfill({ json: { code: 0, data: empty } }));
  }
  await page.route('**/api/v1/file-resources?*', (route) => route.fulfill({ json: { code: 0, data: empty } }));
  await page.route('**/api/v1/alarm/records?*', (route) => route.fulfill({
    json: { code: 0, data: { list: [], total: 0 } },
  }));

  const lists = [
    ['/data-source', '.datasource-page-pagination'],
    ['/data-exploration/tasks', '.exploration-table-panel__pagination'],
    ['/lake/resources', '.lake-fixed-pagination'],
    ['/lake/logical-access', '.lake-logical-pagination'],
    ['/lake/lifecycle', '.lake-lifecycle-pagination'],
    ['/lake/file-resources', '.file-resource-browser__pagination'],
    ['/open-api', '.open-api-results'],
    ['/alarm', '.alarm-record-pagination'],
  ];
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
    await page.setViewportSize(viewport);
    for (const [path, scope] of lists) {
      await page.goto(path);
      if (path === '/alarm') await page.getByText('告警记录', { exact: true }).click();
      if (path === '/open-api') await page.getByPlaceholder('搜索接口名称、路径、描述').fill('empty-pagination-fixture');
      const pager = page.locator(`${scope}.ant-pagination, ${scope} .ant-pagination`);
      await expect(pager).toHaveClass(/ant-pagination-disabled/);
      await expect(pager).toBeInViewport({ ratio: 1 });
    }
  }
});

test('scrolls only the file table body and keeps pagination in place', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.route('**/api/v1/file-resources?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const pageNo = Number(params.get('pageNo'));
    const pageSize = Number(params.get('pageSize'));
    const start = (pageNo - 1) * pageSize;
    const bizData = Array.from({ length: Math.min(pageSize, 21 - start) }, (_, offset) => {
      const id = start + offset + 1;
      return { id, name: `file-${id}.csv`, path: `/file-${id}.csv`, status: 'READY', type: 'FILE' };
    });
    return route.fulfill({ json: { code: 0, data: { bizData, pagination: { pageNo, pageSize, total: 21 } } } });
  });

  await page.goto('/lake/file-resources');
  const table = page.locator('.file-resource-browser__table');
  const body = table.locator('.ant-table-body');
  const pager = page.locator('.file-resource-browser__pagination');
  await expect(table.getByText('file-1.csv', { exact: true })).toBeVisible();
  await expect(pager).toBeInViewport({ ratio: 1 });
  const initialPosition = (await pager.boundingBox())!.y;
  await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(table.getByText('file-20.csv', { exact: true })).toBeInViewport();
  expect((await pager.boundingBox())!.y).toBe(initialPosition);
  await pager.locator('.ant-pagination-next button').click();
  await expect(table.getByText('file-21.csv', { exact: true })).toBeInViewport();
  expect((await pager.boundingBox())!.y).toBe(initialPosition);
});
