import { expect, test, type Page } from '@playwright/test';

const viewports = [{ width: 1440, height: 900 }, { width: 1280, height: 720 }];
test.use({ actionTimeout: 8_000 });

function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function chooseOption(page: Page, field: string, option: string) {
  await page.getByRole('combobox', { name: field, exact: true }).click();
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').filter({ hasText: option }).click();
}

test('filters alarms without losing the instance ID and keeps edit actions in drawer footers', async ({ page }) => {
  const errors = pageErrors(page);
  const channels = [
    { id: 31, name: '运维通道甲', channelType: 'WEBHOOK', configJson: '{}', enabled: 1 },
    { id: 32, name: '值班通道乙', channelType: 'WEBHOOK', configJson: '{}', enabled: 1 },
  ];
  const rules = [
    { id: 41, name: '异常规则甲', severity: 'WARN', enabled: 1, triggerStatuses: 'FAILED,DOING_SAVEPOINT,UNKNOWABLE' },
    { id: 42, name: '完成规则乙', severity: 'INFO', enabled: 1, triggerStatuses: 'FINISHED' },
  ];
  const records = [
    { id: 1, newStatus: 'FAILED', jobName: '失败实例', severity: 'WARN', channelType: 'WEBHOOK', success: 0 },
    { id: 2, newStatus: 'FINISHED', jobName: '完成实例', severity: 'INFO', channelType: 'WEBHOOK', success: 1 },
  ];
  let channelPayload: Record<string, unknown> | undefined;
  let rulePayload: Record<string, unknown> | undefined;
  const requests: URLSearchParams[] = [];
  await page.route('**/api/v1/alarm/records?*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    requests.push(query);
    const list = query.has('jobInstanceId') ? records.slice(0, 1) : records;
    return route.fulfill({ json: { code: 0, data: { list, total: list.length } } });
  });
  await page.route('**/api/v1/alarm/channels', (route) => {
    if (route.request().method() === 'POST') channelPayload = route.request().postDataJSON();
    return route.fulfill({ json: { code: 0, data: route.request().method() === 'POST' ? 31 : channels } });
  });
  await page.route('**/api/v1/alarm/channel-types', (route) => route.fulfill({
    json: { code: 0, data: [{ channelType: 'WEBHOOK', displayName: 'Webhook', configFields: [] }] },
  }));
  await page.route('**/api/v1/alarm/rules', (route) => {
    if (route.request().method() === 'POST') rulePayload = route.request().postDataJSON();
    return route.fulfill({ json: { code: 0, data: route.request().method() === 'POST' ? 41 : rules } });
  });
  await page.route('**/api/v1/alarm/rules/all-channels', (route) => route.fulfill({
    json: { code: 0, data: [{ ruleId: 41, channelId: 31 }] },
  }));
  await page.route('**/api/v1/alarm/rules/41/channels', (route) => route.fulfill({
    json: { code: 0, data: [31] },
  }));

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/alarm');
    await expect(page.getByText('完成实例', { exact: true })).toBeVisible();
    await chooseOption(page, '严重级别', '警告');
    await chooseOption(page, '告警通道', 'WEBHOOK');
    await chooseOption(page, '投递状态', '投递失败');
    const taskId = page.getByRole('textbox', { name: '任务实例 ID' });
    await taskId.fill('9223372036854775808');
    await expect(page.getByRole('button', { name: /筛\s*选$/ })).toBeDisabled();
    await taskId.fill('9007199254740993');
    await page.getByRole('button', { name: /筛\s*选$/ }).click();
    await expect(page.getByText('完成实例', { exact: true })).toHaveCount(0);
    expect(Object.fromEntries(requests.at(-1)!)).toMatchObject({
      jobInstanceId: '9007199254740993', severity: 'WARN', channelType: 'WEBHOOK', success: '0', pageNo: '1',
    });
    await page.getByRole('button', { name: /^重\s*置$/ }).click();
    await expect(page.getByText('完成实例', { exact: true })).toBeVisible();
    expect(requests.at(-1)?.has('jobInstanceId')).toBe(false);

    await page.getByRole('button', { name: '告警通道', exact: true }).click();
    await page.getByRole('textbox', { name: '搜索告警通道' }).fill('运维通道');
    await expect(page.getByText('运维通道甲', { exact: true })).toBeVisible();
    await expect(page.getByText('值班通道乙', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: /编\s*辑$/ }).click();
    const channelDrawer = page.getByRole('dialog');
    await expect(channelDrawer.locator('.ant-drawer-header').getByRole('button', { name: /保\s*存$/ })).toHaveCount(0);
    await expect(channelDrawer.locator('.ant-drawer-footer').getByRole('button', { name: /^取\s*消$/ })).toBeVisible();
    channelPayload = undefined;
    await channelDrawer.locator('.ant-drawer-footer').getByRole('button', { name: /保\s*存$/ }).click();
    await expect.poll(() => channelPayload).toMatchObject({ id: 31, channelType: 'WEBHOOK' });
    await expect(channelDrawer).toBeHidden();

    await page.getByRole('button', { name: '告警规则', exact: true }).click();
    await page.getByRole('textbox', { name: '搜索告警规则' }).fill('检查点处理中');
    await expect(page.getByText('异常规则甲', { exact: true })).toBeVisible();
    await expect(page.getByText('完成规则乙', { exact: true })).toHaveCount(0);
    await expect(page.getByText('检查点处理中', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /编\s*辑$/ }).click();
    const ruleDrawer = page.getByRole('dialog');
    await expect(page.getByText('选择规则生效的任务范围和触发状态。')).toBeHidden();
    await ruleDrawer.getByRole('img', { name: '查看目标任务说明' }).hover();
    await expect(page.getByRole('tooltip')).toContainText('可使用排除列表');
    await expect(ruleDrawer.getByText('未知状态', { exact: true })).toBeVisible();
    await expect(ruleDrawer.getByText('DOING_SAVEPOINT', { exact: true })).toHaveCount(0);
    await expect(ruleDrawer.locator('.ant-drawer-header').getByRole('button', { name: /保\s*存$/ })).toHaveCount(0);
    rulePayload = undefined;
    await ruleDrawer.locator('.ant-drawer-footer').getByRole('button', { name: /保\s*存$/ }).click();
    await expect.poll(() => rulePayload).toMatchObject({ id: 41, triggerStatuses: 'FAILED,DOING_SAVEPOINT,UNKNOWABLE' });
  }
  expect(errors).toEqual([]);
});

test('links a precise failed-instance ID and separates alarm empty states', async ({ page }) => {
  const id = '9007199254740993';
  const requests: string[] = [];
  let enabled = false;
  let fail = false;
  await page.route('**/api/v1/alarm/records?*', (route) => {
    requests.push(new URL(route.request().url()).searchParams.get('jobInstanceId') || '');
    return route.fulfill({ json: fail ? { code: 1 } : { code: 0, data: { list: [], total: 0 } } });
  });
  await page.route('**/api/v1/alarm/channels', (route) => route.fulfill({
    json: { code: 0, data: enabled ? [{ id: 31, name: '值班', channelType: 'WEBHOOK', enabled: 1 }] : [] },
  }));
  await page.route('**/api/v1/alarm/rules', (route) => route.fulfill({
    json: { code: 0, data: enabled ? [{ id: 41, enabled: 1 }] : [] },
  }));

  await page.goto('/alarm?taskInstanceId=' + id);
  const field = page.getByRole('textbox', { name: '任务实例 ID' });
  await expect(field).toHaveValue(id);
  await expect.poll(() => requests[0]).toBe(id);
  await expect(page.getByText('尚未配置启用的告警通道')).toBeVisible();
  await expect(page.getByRole('button', { name: '配置告警通道' })).toBeVisible();

  enabled = true;
  fail = true;
  await page.reload();
  await expect(field).toHaveValue(id);
  await expect(page.getByText('告警记录加载失败', { exact: true })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: '重试读取告警记录' }).click();
  await expect(page.getByText('没有找到符合条件的告警记录')).toBeVisible();

  await page.getByRole('button', { name: /^重\s*置$/ }).click();
  await expect(field).toHaveValue('');
  await expect(page).toHaveURL(/\/alarm$/);
  await expect.poll(() => requests.at(-1)).toBe('');
});

test('confirms identity mutations before sending them and does not overwrite the authentication draft', async ({ page }) => {
  const errors = pageErrors(page);
  let localUserId: number | undefined;
  let binds = 0;
  let unbinds = 0;
  await page.route('**/api/v1/users/currentUser', (route) => route.fulfill({
    json: { code: 0, data: { id: 1, userName: '验收管理员', access: 'admin' } },
  }));
  await page.route('**/api/v1/unified-auth/config', (route) => route.fulfill({
    json: { code: 0, data: { enabled: false, ticketEnabled: false, autoProvisionGeneralUser: false } },
  }));
  await page.route('**/api/v1/unified-auth/local-users', (route) => route.fulfill({
    json: { code: 0, data: [{ id: 8, userName: '值班账号', userType: 'ADMIN_USER' }] },
  }));
  await page.route('**/api/v1/unified-auth/mappings', (route) => {
    if (route.request().method() === 'POST') {
      binds += 1;
      expect(route.request().postDataJSON()).toEqual({ identityId: 66, localUserId: 8 });
      localUserId = 8;
    }
    return route.fulfill({
      json: { code: 0, data: [{
        identityId: 66, issuer: 'https://identity.example.com', subject: 'operator-66', displayName: '外部值班人',
        ...(localUserId ? { localUserId, localUserName: '值班账号', localUserType: 'ADMIN_USER' } : {}),
      }] },
    });
  });
  await page.route('**/api/v1/unified-auth/mappings/66', (route) => {
    expect(route.request().method()).toBe('DELETE');
    unbinds += 1;
    localUserId = undefined;
    return route.fulfill({ json: { code: 0 } });
  });

  for (const [index, viewport] of viewports.entries()) {
    await page.setViewportSize(viewport);
    await page.goto('/operations/unified-users');
    const ticket = page.getByRole('region', { name: '外部单次 Ticket 配置' });
    const ticketPanel = ticket.getByRole('button', { name: '票据验证参数' });
    const ticketUrl = ticket.getByPlaceholder('https://identity.example.com/api/ticket/validate');
    const provisioning = page.getByRole('switch', { name: '自动创建普通用户' });
    await ticket.getByRole('switch').click();
    await ticketUrl.fill('https://identity.example.com/draft');
    await provisioning.click();
    await ticketPanel.click();
    await expect(ticketPanel).toHaveAttribute('aria-expanded', 'false');

    const table = page.locator('.unified-users-page__card--mapping');
    await expect(table.getByRole('row', { name: /外部值班人/ })).toBeVisible();
    const identityInfo = table.getByRole('button', { name: '查看 外部值班人 的外部身份资料' });
    await identityInfo.click();
    await expect(page.getByText('签发方 https://identity.example.com', { exact: true })).toBeVisible();
    await expect(page.getByText('sub: operator-66', { exact: true })).toBeVisible();
    await identityInfo.click();
    await expect.poll(() => table.evaluate((card) => {
      const available = card.querySelector('.ant-table-wrapper')?.getBoundingClientRect().width || 0;
      const used = card.querySelector('table')?.getBoundingClientRect().width || 0;
      return Math.abs(available - used);
    })).toBeLessThanOrEqual(2);

    await chooseOption(page, '绑定 外部值班人', '值班账号（管理员）');
    const confirmation = page.getByRole('dialog');
    await expect(confirmation).toContainText('外部值班人（operator-66）');
    await expect(confirmation).toContainText('值班账号（管理员）');
    expect(binds).toBe(index);
    await confirmation.getByRole('button', { name: /^取\s*消$/ }).click();
    await expect(confirmation).toBeHidden();

    await chooseOption(page, '绑定 外部值班人', '值班账号（管理员）');
    await confirmation.getByRole('button', { name: '确认绑定' }).click();
    await expect.poll(() => binds).toBe(index + 1);
    await table.getByRole('button', { name: '解除绑定', exact: true }).click();
    await expect(confirmation).toContainText('值班账号（管理员）');
    expect(unbinds).toBe(index);
    await confirmation.getByRole('button', { name: /^取\s*消$/ }).click();
    await expect(confirmation).toBeHidden();

    await table.getByRole('button', { name: '解除绑定', exact: true }).click();
    await confirmation.getByRole('button', { name: /确认解除绑定$/ }).click();
    await expect.poll(() => unbinds).toBe(index + 1);
    await expect(table.getByRole('combobox', { name: '绑定 外部值班人' })).toBeVisible();
    await ticketPanel.click();
    await expect(ticketUrl).toHaveValue('https://identity.example.com/draft');
    await expect(provisioning).toBeChecked();
  }
  expect(errors).toEqual([]);
});

test('reports failed identity requests and keeps the previous table and all three role tags intact', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const expectedHttpFailure = message.location().url.includes('/api/v1/unified-auth/mappings')
      && /Failed to load resource.*(?:403|502)/.test(message.text());
    if (!expectedHttpFailure) errors.push(message.text());
  });
  let bound = false;
  let bindRejected = true;
  let unbindRejected = true;
  let refreshRejected = false;

  await page.route('**/api/v1/users/currentUser', (route) => route.fulfill({
    json: { code: 0, data: { id: 1, userName: '验收管理员', access: 'admin' } },
  }));
  await page.route('**/api/v1/unified-auth/config', (route) => route.fulfill({ json: { code: 0, data: {} } }));
  await page.route('**/api/v1/unified-auth/local-users', (route) => route.fulfill({
    json: { code: 0, data: [{ id: 8, userName: '值班账号', userType: 'ADMIN_USER' }] },
  }));
  await page.route('**/api/v1/unified-auth/mappings/66', (route) => {
    expect(route.request().method()).toBe('DELETE');
    if (unbindRejected) return route.fulfill({ status: 502, body: 'Gateway error' });
    bound = false;
    return route.fulfill({ json: { code: 0 } });
  });
  await page.route('**/api/v1/unified-auth/mappings', (route) => {
    if (route.request().method() === 'POST') {
      if (bindRejected) return route.fulfill({ status: 403, body: 'Forbidden' });
      bound = true;
      refreshRejected = true;
      return route.fulfill({ json: { code: 0 } });
    }
    if (refreshRejected) return route.fulfill({ status: 502, body: 'Gateway error' });
    return route.fulfill({
      json: { code: 0, data: [
        {
          identityId: 66, issuer: 'https://identity.example.com', subject: 'operator-66', displayName: '外部值班人',
          ...(bound ? { localUserId: 8, localUserName: '值班账号', localUserType: 'ADMIN_USER' } : {}),
        },
        {
          identityId: 67, issuer: 'https://identity.example.com', subject: 'tester-67', displayName: '外部普通账号',
          localUserId: 9, localUserName: '测试账号一', localUserType: 'GENERAL_USER',
        },
        {
          identityId: 68, issuer: 'https://identity.example.com', subject: 'admin-68', displayName: '外部管理员',
          localUserId: 10, localUserName: '管理账号一', localUserType: 'ADMIN_USER',
        },
      ] },
    });
  });

  for (const viewport of viewports) {
    bound = false;
    bindRejected = true;
    unbindRejected = true;
    refreshRejected = false;
    await page.setViewportSize(viewport);
    await page.goto('/operations/unified-users');
    const table = page.locator('.unified-users-page__card--mapping');
    const operator = table.getByRole('row', { name: /外部值班人/ });
    const general = table.getByRole('row', { name: /外部普通账号/ });
    const admin = table.getByRole('row', { name: /外部管理员/ });
    const roleTags = [operator.getByText('待绑定', { exact: true }), general.getByText('普通用户', { exact: true }),
      admin.getByText('管理员', { exact: true })];
    for (const tag of roleTags) {
      await expect(tag).toBeVisible();
      await expect.poll(() => tag.evaluate((element) => {
        const cell = element.closest('td')!;
        const bounds = cell.getBoundingClientRect();
        const inner = element.getBoundingClientRect();
        const padding = parseFloat(getComputedStyle(cell).paddingRight);
        return inner.right <= bounds.right - padding + 1;
      })).toBe(true);
    }

    await chooseOption(page, '绑定 外部值班人', '值班账号（管理员）');
    const dialog = page.getByRole('dialog', { name: '确认绑定外部身份' });
    await dialog.getByRole('button', { name: '确认绑定' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('绑定失败，请重试。');
    await expect(page.getByText('外部身份已绑定', { exact: true })).toHaveCount(0);
    await expect(operator.getByText('待绑定')).toBeVisible();
    bindRejected = false;
    await dialog.getByRole('button', { name: '确认绑定' }).click();
    await expect(dialog).toBeHidden();
    const refreshAlert = table.getByRole('alert');
    await expect(refreshAlert).toContainText('外部身份列表刷新失败，已保留上次的列表。');
    await expect(general).toBeVisible();
    await expect(operator.getByText('待绑定')).toBeVisible();
    refreshRejected = false;
    await refreshAlert.getByRole('button', { name: /^重\s*试$/ }).click();
    await expect(refreshAlert).toHaveCount(0);

    await operator.getByRole('button', { name: '解除绑定', exact: true }).click();
    const unbindDialog = page.getByRole('dialog', { name: '确认解除绑定' });
    await unbindDialog.getByRole('button', { name: '确认解除绑定', exact: true }).click();
    await expect(unbindDialog.getByRole('alert')).toHaveText('解除绑定失败，请重试。');
    await expect(page.getByText('外部身份已解除绑定', { exact: true })).toHaveCount(0);
    unbindRejected = false;
    await unbindDialog.getByRole('button', { name: '确认解除绑定', exact: true }).click();
    await expect(unbindDialog).toBeHidden();
    await expect(operator.getByText('待绑定')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('retries failed engine metrics and selects nodes from the keyboard', async ({ page }) => {
  const errors = pageErrors(page);
  let primaryRequests = 0;
  await page.route('**/api/v1/devops/client/page', (route) => route.fulfill({
    json: { code: 0, data: { records: [
      { id: 71, clientName: '引接节点甲', engineType: 'ZETA', healthStatus: 1, baseUrl: 'http://node-a.test:8080' },
      { id: 72, clientName: '引接节点乙', engineType: 'ZETA', healthStatus: 1, baseUrl: 'http://node-b.test:8080' },
    ] } },
  }));
  await page.route('**/api/v1/devops/client/71/metrics', (route) => {
    primaryRequests += 1;
    return route.fulfill({ json: primaryRequests % 2
      ? { code: 501, msg: '测试指标暂不可用' }
      : { code: 0, data: { cpuUsage: 27, memoryUsage: 42, threadCount: 6, runningOps: 1 } } });
  });
  await page.route('**/api/v1/devops/client/72/metrics', (route) => route.fulfill({
    json: { code: 0, data: { cpuUsage: 61, memoryUsage: 37, threadCount: 5, runningOps: 0 } },
  }));
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/client');
    const alert = page.getByRole('alert').filter({ hasText: '运行指标获取失败' });
    await expect(alert).toBeVisible();
    await expect(page.getByText('0%', { exact: true })).toHaveCount(0);
    await alert.getByRole('button', { name: /重\s*试$/ }).click();
    await expect(page.getByText('27%', { exact: true })).toBeVisible();

    const next = page.getByRole('button', { name: /引接节点乙/ }).filter({ hasText: '引接节点乙' });
    await next.focus();
    await page.keyboard.press('Enter');
    await expect(next).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('61%', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: '新建引接引擎' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByPlaceholder('例如：生产引接节点 01')).toBeVisible();
    await expect(dialog.locator('.anticon-cloud-server')).toBeVisible();
    await expect(dialog.getByText(/SeaTunnel Zeta|REST 连接信息/)).toHaveCount(0);
    await dialog.getByRole('button', { name: /^取\s*消$/ }).click();
  }
  expect(errors).toEqual([]);
});

test('opens the existing edit configuration from both engine overview cards', async ({ page }) => {
  const errors = pageErrors(page);
  await page.route('**/api/v1/metadata/server', (route) => route.fulfill({
    json: { code: 0, data: {
      configured: true, tokenConfigured: true, connStatus: 'CONNECTED_SUCCESS', baseUrl: 'http://metadata.test/api',
      health: { openMetadata: 'UP', orchestrator: 'UP', versionCompatible: true },
    } },
  }));
  await page.route('**/api/v1/lake/warehouse', (route) => route.fulfill({
    json: { code: 0, data: { configured: true, catalogReady: false, lastError: '系统数据源投影不存在' } },
  }));
  await page.route('**/api/v1/lake/warehouse/status', (route) => route.fulfill({
    json: { code: 0, data: { configured: true, status: 'CONNECTED_SUCCESS', message: '数据目录投影未就绪' } },
  }));
  await page.route('**/api/v1/lake/warehouse/hardware', (route) => route.fulfill({
    json: { code: 0, data: { status: 'CONNECTED_SUCCESS', cpuCores: 8 } },
  }));

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const [path, back, logo] of [
      ['/operations/metadata-engine', '返回探查引擎管理', '.meta-engine-logo'],
      ['/lake/warehouse', '返回数据湖管理', '.lake-cluster-logo'],
    ]) {
      await page.goto(path);
      const edit = page.getByRole('button', { name: /编辑连接配置$/ });
      await expect(edit).toBeInViewport();
      await expect(page.locator(logo)).not.toHaveCSS('background-color', 'rgb(225, 234, 243)');
      if (path === '/lake/warehouse') {
        await expect(page.getByText('请重新保存连接配置，恢复数据目录后即可查看库表。')).toBeVisible();
        await expect(page.getByText(/系统数据源投影|Hardware Info/)).toHaveCount(0);
      }
      await edit.click();
      await expect(page).toHaveURL(new RegExp(`${path}/config$`));
      await page.getByRole('button', { name: back }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(edit).toBeFocused();
    }
  }
  expect(errors).toEqual([]);
});
