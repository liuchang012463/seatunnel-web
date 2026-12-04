import { expect, test, type Locator, type Page } from '@playwright/test';

const api = '/api/v1';
const tasksPath = api + '/cloud-edge/tasks';
const configsPath = api + '/edge-access/configs';
const keysPath = api + '/security/keys';
const authPath = api + '/security/client-auth';
const key = { id: '91', name: '验收链路密钥', keyCode: 'edge-acceptance-' + 'key'.repeat(12), algorithm: 'AES-256-GCM',
  usageScene: 'TRANSPORT', version: 1, fingerprintSm3: 'a'.repeat(64), referencedJobCount: 1, status: 'ENABLED' };
const otherKey = { ...key, id: '92', name: '手动覆盖密钥' };
const credential = { id: '81', name: '带默认密钥的凭证', nodeType: 'EDGE', encryptionKeyId: key.id,
  tokenFingerprint: 'b'.repeat(32), status: 'AUTHORIZED', referencedJobCount: 1 };
const noKeyCredential = { ...credential, id: '82', name: '无默认密钥的凭证', encryptionKeyId: null };
const task = { id: '71', name: '验收云边任务', endpoint: 'gateway.example:9999', status: 'STARTING', encryptionKeyId: key.id,
  createUserId: 1, sinkConfigJson: JSON.stringify({ targetTableName: 'long_target_table_name_for_edge_events' }), sinkType: 'MYSQL' };

async function fixture(page: Page, path: string, data: unknown) {
  await page.route('**' + path, (route) => route.fulfill({ json: { code: 0, data } }));
}

async function expectActionsFit(page: Page, status?: string) {
  const table = page.locator('.governance-compact-table:visible');
  await expect(table.getByRole('columnheader', { name: '操作', exact: true })).toBeInViewport({ ratio: 1 });
  if (status) await expect(table.getByRole('columnheader', { name: status, exact: true })).toBeInViewport({ ratio: 1 });
  const row = table.locator('tbody tr[data-row-key]').first();
  await expect(row).toBeVisible();
  await expect.poll(() => row.evaluate((element) => {
    const viewport = element.closest('.ant-table-content')!;
    const actions = element.lastElementChild!.getBoundingClientRect();
    return viewport.scrollWidth <= viewport.clientWidth + 1
      && [...element.lastElementChild!.querySelectorAll('button')].every((button) => button.getBoundingClientRect().right <= actions.right);
  })).toBe(true);
}

async function select(page: Page, field: Locator, option: string) {
  await field.press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option').getByText(option, { exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fixture(page, api + '/users/currentUser', { id: 1, userid: '1', userName: '验收管理员', access: 'admin' });
  await fixture(page, api + '/edge-access/package', null);
});

test('keeps protocol and security actions visible at 1440 px and opens their details', async ({ page }) => {
  const protocols = Array.from({ length: 18 }, (_, i) => ({
    id: i + 1, code: i === 0 ? 'EDGESOCKET' : 'PROTOCOL' + i, name: i === 0 ? 'EdgeSocket' : '测试协议 ' + i,
    category: 'EDGE', dataSourceTypes: ['MYSQL', 'POSTGRE_SQL', 'ELASTICSEARCH'], transportType: 'TCP', connectorName: 'EdgeSocket',
    supportSource: true, supportSink: i >= 4, dataSourceCount: 0, taskCount: 0,
    parameters: { compatibleVersions: 'SeaTunnel 3.0.0 / V2 Connector', supportedModes: ['STREAMING'] },
  }));
  await fixture(page, api + '/protocols/options', protocols);
  await fixture(page, api + '/protocols/1/params?*', { parameters: [], hoconExample: 'source { EdgeSocket {} }' });
  await fixture(page, keysPath + '?*', { records: [key], total: 1 });
  await fixture(page, authPath + '?*', { records: [credential], total: 1 });
  await fixture(page, authPath + '/81/config', { hocon: 'source { EdgeSocket {} }', agentYaml: 'transport: {}' });

  await page.goto('/operations/protocol');
  const topology = page.getByRole('region', { name: '多协议接入与转换交互图' });
  await expect(topology.getByText('Source 接入协议（18）')).toBeVisible();
  await expect(topology.getByText('Sink 写出协议（14）')).toBeVisible();
  await expect(topology.getByText('点击两侧协议卡片，查看详情与 HOCON 手册')).toBeVisible();
  const [source, first, engine, second, sink] = await topology.locator(':scope > *').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  expect(source.right).toBeLessThan(first.left);
  expect(first.right).toBeLessThan(engine.left);
  expect(engine.right).toBeLessThan(second.left);
  expect(second.right).toBeLessThan(sink.left);
  expect(first.top).toBe(second.top);
  const cards = topology.getByRole('group', { name: 'Source 接入协议' });
  expect(await cards.evaluate((element) => {
    const fifthRow = element.querySelectorAll('button')[9].getBoundingClientRect();
    return fifthRow.bottom <= element.getBoundingClientRect().bottom && element.scrollHeight > element.clientHeight;
  })).toBe(true);
  await expectActionsFit(page, '现网任务');
  await topology.getByRole('button', { name: /^EdgeSocket/ }).click();
  await topology.getByRole('button', { name: '查看 HOCON 配置手册' }).click();
  await expect(page.getByRole('link', { name: '去创建云边协同任务' })).toHaveAttribute('href', '/sync/cloud-edge');

  await page.goto('/operations/security');
  await expectActionsFit(page, '状态');
  await page.getByRole('button', { name: /更\s*多/ }).click();
  await page.getByRole('menuitem', { name: '轮换' }).click();
  await expect(page.getByRole('dialog', { name: '生成新版本并停用旧密钥？' })).toBeVisible();
  await page.getByRole('button', { name: /取\s*消/ }).click();
  await page.getByRole('tab', { name: /采集端身份鉴权/ }).click();
  await expectActionsFit(page, '状态');
  await page.getByRole('button', { name: '查看配置' }).click();
  await expect(page.getByRole('dialog', { name: 'EdgeSocket 双端配置' })).toBeVisible();
});

test('polls task status silently and stops while a dialog, hidden document or the edge tab is active', async ({ page }) => {
  let rows = [task];
  let configs = [{ id: '72', name: '验收边缘配置', endpoint: task.endpoint, cloudEdgeTaskId: task.id,
    encryptionKeyId: key.id, createUserId: 1, inputPathsJson: '["/var/log/test.log"]' }];
  let reads = 0;
  let configReads = 0;
  let releasePoll!: () => void;
  const poll = new Promise<void>((resolve) => { releasePoll = resolve; });
  await page.route('**' + tasksPath, async (route) => {
    reads++;
    if (reads === 2) await poll;
    await route.fulfill({ json: { code: 0, data: rows } });
  });
  await page.route('**' + configsPath, (route) => {
    configReads++;
    return route.fulfill({ json: { code: 0, data: configs } });
  });
  await page.clock.install();
  await page.goto('/sync/cloud-edge');
  await expectActionsFit(page, '运行状态');
  await expect(page.getByText('启动中', { exact: true })).toBeVisible();
  await page.clock.fastForward(10_000);
  await expect.poll(() => reads).toBe(2);
  await expect(page.locator('.governance-compact-table .ant-spin-spinning')).toHaveCount(0);
  rows = [{ ...task, status: 'RUNNING' }];
  releasePoll();
  await expect(page.getByText('运行中', { exact: true })).toBeVisible();
  expect(configReads).toBe(1);

  const create = page.getByRole('button', { name: '新建云边协同任务', exact: true });
  await create.click();
  await page.clock.fastForward(31_000);
  expect(reads).toBe(2);
  await page.getByRole('dialog').getByRole('button', { name: /取\s*消/ }).click();
  await page.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, value: true }));
  await page.clock.fastForward(31_000);
  expect(reads).toBe(2);

  await page.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, value: false }));
  await page.getByRole('tab', { name: '边缘端低功耗接入' }).click();
  await expectActionsFit(page);
  await page.clock.fastForward(31_000);
  expect(reads).toBe(2);
  expect(configReads).toBe(1);

  await page.getByRole('tab', { name: '云边协同任务' }).click();
  rows = [];
  configs = [];
  await page.getByRole('button', { name: /刷\s*新/ }).click();
  await expect(page.getByText('验收云边任务')).toHaveCount(0);
  await page.getByRole('tab', { name: '边缘端低功耗接入' }).click();
  const emptyCreate = page.getByRole('button', { name: '创建云边协同任务', exact: true });
  const original = await emptyCreate.elementHandle();
  await page.clock.fastForward(31_000);
  expect(await original?.evaluate((element) => element.isConnected)).toBe(true);
  await emptyCreate.click();
  await expect(page.getByRole('dialog', { name: '新建云边协同任务' })).toBeVisible();
  expect(reads).toBe(3);
  expect(configReads).toBe(2);
});

test('shows the real default column and applies an overridable credential key in manual edge setup', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (message) => { if (message.text().includes('There may be circular references')) warnings.push(message.text()); });
  await fixture(page, tasksPath, []);
  await fixture(page, configsPath, []);
  await fixture(page, api + '/devops/client/option', []);
  await fixture(page, api + '/data-source/all', [
    { id: '61', name: '验收目标库', dbType: 'MYSQL', sinkEnabled: true },
    { id: '62', name: '验收消息队列', dbType: 'KAFKA', sinkEnabled: true },
    { id: '63', name: '验收 Doris', dbType: 'DORIS', sinkEnabled: true },
  ]);
  await fixture(page, authPath + '/options', [noKeyCredential, credential]);
  await fixture(page, keysPath + '/options', [key, otherKey]);
  await page.goto('/sync/cloud-edge');
  await page.getByRole('button', { name: '新建云边协同任务' }).click();
  const taskForm = page.getByRole('dialog', { name: '新建云边协同任务' });
  await select(page, taskForm.getByRole('combobox', { name: '目标数据源' }), '[MYSQL] 验收目标库');
  await taskForm.getByRole('button', { name: '高级配置' }).click();
  await expect(taskForm.getByText(/默认按单列 value（原始文本）写入/)).toBeVisible();
  const json = taskForm.getByRole('switch', { name: 'JSON 结构化字段' });
  await json.click();
  await expect(taskForm.getByText(/默认按单列/)).toHaveCount(0);
  await expect(taskForm.getByRole('button', { name: '添加字段' })).toBeVisible();
  await json.click();
  await select(page, taskForm.getByRole('combobox', { name: '目标数据源' }), '[DORIS] 验收 Doris');
  await expect(taskForm.getByText(/默认按单列 value（原始文本）写入/)).toBeVisible();
  await select(page, taskForm.getByRole('combobox', { name: '目标数据源' }), '[KAFKA] 验收消息队列');
  await expect(taskForm.getByText(/默认按单列/)).toHaveCount(0);
  await taskForm.getByRole('button', { name: /取\s*消/ }).click();

  await page.getByRole('tab', { name: '边缘端低功耗接入' }).click();
  await page.getByRole('button', { name: /手动填写独立 EdgeSocket 地址/ }).click();
  const agent = page.getByRole('dialog', { name: '新建边缘配置' });
  await expect(agent.getByRole('switch', { name: '手动指定接入参数' })).toBeChecked();
  await agent.getByRole('textbox', { name: '对外地址 endpoint' }).fill('gateway.example:9999');
  const authSelect = agent.getByRole('combobox', { name: '采集端凭证' });
  const keySelect = agent.getByRole('combobox', { name: '传输加密密钥' });
  await select(page, authSelect, credential.name);
  await expect(agent.getByTitle(key.name, { exact: true })).toBeVisible();
  await select(page, keySelect, otherKey.name);
  await expect(agent.getByTitle(otherKey.name, { exact: true })).toBeVisible();
  await select(page, authSelect, noKeyCredential.name);
  await expect(agent.getByTitle(otherKey.name, { exact: true })).toHaveCount(0);
  await select(page, agent.getByRole('combobox', { name: '帧格式' }), 'RAW');
  await select(page, authSelect, credential.name);
  await expect(keySelect).toBeDisabled();
  await expect(agent.getByTitle(key.name, { exact: true })).toHaveCount(0);
  expect(warnings).toEqual([]);
});
