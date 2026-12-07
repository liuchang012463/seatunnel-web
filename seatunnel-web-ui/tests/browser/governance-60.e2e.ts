import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const api = '/api/v1';
const tasksPath = api + '/cloud-edge/tasks';
const configsPath = api + '/edge-access/configs';
const keysPath = api + '/security/keys';
const authPath = api + '/security/client-auth';
const key = { id: '91', name: '验收链路密钥', keyCode: 'edge-acceptance-' + 'key'.repeat(12), algorithm: 'AES-256-GCM',
  usageScene: 'TRANSPORT', version: 1, fingerprintSm3: 'a'.repeat(64), referencedJobCount: 1, status: 'ENABLED' };
const otherKey = { ...key, id: '92', name: '手动覆盖密钥' };
const credential = { id: '81', name: '带默认密钥的凭证', encryptionKeyId: key.id,
  maskedToken: '••••••62a9', tokenFingerprint: 'b'.repeat(32), status: 'AUTHORIZED', referencedJobCount: 1 };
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
    const viewport = element.closest('.ant-table-body')!;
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

for (const [width, height] of [[1440, 900], [1920, 1080], [2560, 1440]]) {
test(`shows protocol and security workspaces at ${width}×${height}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  const protocols = Array.from({ length: 18 }, (_, i) => ({
    id: i + 1, code: i === 0 ? 'EDGESOCKET' : i === 4 ? 'DAMENG' : 'PROTOCOL' + i, name: i === 0 ? 'EdgeSocket' : i === 4 ? '达梦 DM8' : '测试协议 ' + i,
    category: i === 0 ? 'EDGE' : 'RELATIONAL', dataSourceTypes: ['MYSQL', 'POSTGRE_SQL', 'ELASTICSEARCH'], transportType: 'JDBC', connectorName: 'EdgeSocket',
    supportSource: true, supportSink: i >= 4, dataSourceCount: 0, taskCount: 0,
    parameters: { compatibleVersions: 'SeaTunnel 3.0.0 / V2 Connector', supportedModes: ['STREAMING'] },
  }));
  const components = [
    { code: 'FIELDMAPPER', name: 'FieldMapper 字段映射', direction: 'TRANSFORM' },
    { code: 'SQL', name: 'Sql SQL 转换', direction: 'TRANSFORM' },
    { code: 'ENV', name: 'Env 全局运行环境', direction: 'ENV' },
  ].map((component) => ({ ...component, defaultVersion: '3.0.0', modes: ['批量', '实时'] }));
  await fixture(page, api + '/protocols/options?summary=true', { protocols, components, dataSourceCount: 12, batch: 8, streaming: 3, edge: 1 });
  await fixture(page, api + '/protocols/components/ENV/params', { direction: 'ENV', parameters: [], hoconExample: 'env { parallelism = 1 }' });
  await fixture(page, api + '/protocols/1/params?direction=SOURCE', { direction: 'SOURCE', parameters: [], hoconExample: 'source { EdgeSocket {} }' });
  await fixture(page, api + '/protocols/5/params?direction=SINK', { direction: 'SINK', parameters: [], hoconExample: 'sink { Jdbc {} }' });
  await fixture(page, api + '/protocols/5/params?direction=SOURCE', { direction: 'SOURCE', parameters: [], hoconExample: 'source { Jdbc {} }' });
  await fixture(page, keysPath + '?*', { records: [key], total: 1 });
  await fixture(page, api + '/security/overview', { cryptoSelfCheckStatus: 'READY', staticEncryptionEnabled: true,
    activeKeyCount: 1, expiringKeyCount: 0, configuredTaskPercentage: 100, configuredTaskCount: 1, totalTaskCount: 1 });
  await fixture(page, authPath + '?*', { records: [credential], total: 1 });
  await fixture(page, authPath + '/81/token', { token: 'browser-test-fixture-62a9' });
  await fixture(page, authPath + '/81/config', { hocon: 'source { EdgeSocket {} }', agentYaml: 'transport: {}' });

  await page.goto('/operations/protocol');
  const topology = page.getByRole('region', { name: '多协议接入与转换拓扑' });
  await expect(topology.getByText('Source 接入协议（18）')).toBeVisible();
  await expect(topology.getByText('Sink 写出协议（14）')).toBeVisible();
  const source = topology.locator('[data-side="SOURCE"]');
  const sink = topology.locator('[data-side="SINK"]');
  await expect(source.getByRole('button')).toHaveCount(18);
  await expect(sink.getByRole('button')).toHaveCount(14);
  await expect(source.getByRole('button', { name: /EdgeSocket/ })).toContainText('边缘实时');
  await expect(page.getByRole('region', { name: '场景覆盖' }).getByRole('listitem')
    .filter({ hasText: '边缘接入' }).getByText('1', { exact: true })).toBeVisible();
  const [sourceRect, engineRect, sinkRect] = await topology.locator('.protocol-topology-side, .protocol-core')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  expect(sourceRect.right).toBeLessThan(engineRect.left);
  expect(engineRect.right).toBeLessThan(sinkRect.left);
  await topology.getByRole('button', { name: '其他 (1)', exact: true }).click();
  await expect(source.locator('[data-dimmed="false"]')).toHaveCount(1);
  await expect(sink.locator('[data-dimmed="false"]')).toHaveCount(0);
  await expect(page.getByRole('table')).toHaveCount(0);
  await topology.getByRole('button', { name: '打开配置手册' }).click();
  const manual = page.getByRole('dialog', { name: 'EdgeSocket 配置手册' });
  await expect(manual.locator('pre')).toHaveText('source { EdgeSocket {} }');
  await expect(manual.getByRole('link', { name: '去创建云边协同任务' })).toHaveAttribute('href', '/sync/cloud-edge/create');
  await manual.locator('.ant-modal-close').click();
  await expect(manual).toBeHidden();
  await topology.getByRole('button', { name: /Env 全局运行环境/ }).click();
  const envManual = page.getByRole('dialog', { name: 'Env 全局运行环境 配置手册' });
  await expect(envManual.locator('pre')).toHaveText('env { parallelism = 1 }');
  await envManual.locator('.ant-modal-close').click();
  await page.getByRole('tab', { name: '协议列表', exact: true }).click();
  await expectActionsFit(page, '类型');
  await expect(page.getByRole('columnheader')).toHaveCount(6);
  await select(page, page.getByRole('combobox', { name: '配置类型' }), 'Env');
  await expect(page.getByRole('combobox', { name: '数据源分类' })).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: 'Env 全局运行环境' })).toBeVisible();
  await select(page, page.getByRole('combobox', { name: '配置类型' }), 'Source');
  await page.getByRole('searchbox', { name: '搜索协议' }).fill('DAMENG');
  const row = page.getByRole('row').filter({ hasText: '达梦 DM8' });
  await row.getByRole('button', { name: '查看配置手册' }).click();
  await expect(page.getByRole('dialog').locator('pre')).toHaveText('source { Jdbc {} }');
  await page.getByText('Sink（去向配置）', { exact: true }).click();
  await expect(page.getByRole('dialog').locator('pre')).toHaveText('sink { Jdbc {} }');
  await page.goto('/operations/protocol?tab=docs&protocol=DAMENG&direction=SINK');
  await expect(page.getByRole('dialog', { name: '达梦 DM8 配置手册' }).locator('pre')).toHaveText('sink { Jdbc {} }');

  await page.goto('/operations/security');
  await expectActionsFit(page, '状态');
  await expect(page.getByRole('region', { name: '安全合规概览' })).toBeVisible();
  await page.getByRole('button', { name: /更\s*多/ }).click();
  await page.getByRole('menuitem', { name: '轮换' }).click();
  await expect(page.getByRole('dialog', { name: '生成新版本并停用旧密钥？' })).toBeVisible();
  await page.getByRole('button', { name: /取\s*消/ }).click();
  await page.getByRole('tab', { name: /采集端身份鉴权/ }).click();
  await expectActionsFit(page, '状态');
  await expect(page.getByRole('region', { name: '安全合规概览' })).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: '节点类型' })).toHaveCount(0);
  const authRow = page.getByRole('row').filter({ hasText: credential.name });
  await expect(authRow.getByText(credential.maskedToken)).toBeVisible();
  await page.getByRole('button', { name: '显示 Token' }).click();
  await expect(authRow.getByText('browser-test-fixture-62a9')).toBeVisible();
  await page.getByRole('button', { name: '隐藏 Token' }).click();
  await expect(authRow.getByText(credential.maskedToken)).toBeVisible();
  await page.getByRole('button', { name: '查看配置' }).click();
  await expect(page.getByRole('dialog', { name: 'EdgeSocket 双端配置' })).toBeVisible();

  await fixture(page, tasksPath, [task]);
  await fixture(page, configsPath, [{ id: '72', name: '边缘采集配置', endpoint: task.endpoint,
    cloudEdgeTaskId: task.id, inputPathsJson: JSON.stringify(['/var/log/' + 'long-path/'.repeat(70) + '*.log']) }]);
  await page.goto('/sync/cloud-edge');
  await expect(page.getByRole('tab', { name: '边缘端低功耗接入' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('① 创建云边协同任务', { exact: false })).toHaveCount(0);
  await expectActionsFit(page);
  await page.locator('.governance-cell-text').filter({ hasText: /^\/var\/log/ }).focus();
  await expect(page.getByRole('tooltip')).toContainText('/var/log/long-path/');
  await page.getByRole('tab', { name: '云边协同任务' }).click();
  await expectActionsFit(page, '运行状态');
});
}

test('keeps a client token masked for a non-admin user', async ({ page }) => {
  await fixture(page, api + '/users/currentUser', { id: 2, userid: '2', userName: '验收普通用户', access: 'user' });
  await fixture(page, keysPath + '?*', { records: [key], total: 1 });
  await fixture(page, authPath + '?*', { records: [credential], total: 1 });
  await page.goto('/operations/security');
  await page.getByRole('tab', { name: /采集端身份鉴权/ }).click();
  await expect(page.getByRole('row').filter({ hasText: credential.name }).getByText(credential.maskedToken)).toBeVisible();
  await expect(page.getByRole('button', { name: '显示 Token' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制 Token' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '新增采集端' })).toHaveCount(0);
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
  await fixture(page, tasksPath + '/71/hocon', 'source { EdgeSocket {} }');
  await fixture(page, tasksPath + '/71/logs/tail', { content: '接收正常', hasOlder: false, hasNewer: false });
  await fixture(page, tasksPath + '/71/metrics', {});
  await page.clock.install();
  await page.goto('/sync/cloud-edge?tab=tasks');
  await expectActionsFit(page, '运行状态');
  await expect(page.getByText('启动中', { exact: true })).toBeVisible();
  await page.clock.fastForward(10_000);
  await expect.poll(() => reads).toBe(2);
  await expect(page.locator('.governance-compact-table .ant-spin-spinning')).toHaveCount(0);
  rows = [{ ...task, status: 'RUNNING' }];
  releasePoll();
  await expect(page.getByText('运行中', { exact: true })).toBeVisible();
  expect(configReads).toBe(1);

  await page.getByRole('button', { name: '查看详情' }).click();
  const detail = page.getByRole('dialog', { name: '任务详情 · 验收云边任务' });
  await expect(detail.getByRole('tab', { name: '配置与信息' })).toBeVisible();
  await detail.getByRole('tab', { name: '运行日志' }).click();
  await expect(detail.getByLabel('云边运行日志').locator('[data-log-line]')).toHaveText('接收正常');
  await detail.getByRole('tab', { name: 'HOCON', exact: true }).click();
  await expect(detail.getByText('source { EdgeSocket {} }')).toBeVisible();
  await page.clock.fastForward(31_000);
  expect(reads).toBe(2);
  await page.keyboard.press('Escape');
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
  const emptyCreate = page.getByRole('button', { name: '新建边缘配置', exact: true });
  const original = await emptyCreate.elementHandle();
  await page.clock.fastForward(31_000);
  expect(await original?.evaluate((element) => element.isConnected)).toBe(true);
  await emptyCreate.click();
  await expect(page.getByRole('dialog', { name: '新建边缘配置' })).toBeVisible();
  expect(reads).toBe(3);
  expect(configReads).toBe(2);
});

test('creates a managed edge configuration and saves and starts a task in the full-page wizard', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (message) => { if (message.text().includes('There may be circular references')) warnings.push(message.text()); });
  const managedConfig = { id: '72', name: '验收边缘配置', clientId: '41', port: 9999, clientAuthId: credential.id, encryptionKeyId: key.id,
    packetMode: 'PACKET', endpoint: 'worker.example:9999', createUserId: 1, inputPathsJson: '["/var/log/test.log"]' };
  let configs: object[] = [];
  let taskDraft: Record<string, unknown> | undefined;
  let started = false;
  await fixture(page, api + '/devops/client/option', [{ value: '41', label: '验收引擎集群' }]);
  await fixture(page, api + '/devops/client/41/nodes', [{ host: 'worker.example', role: 'WORKER' }]);
  await fixture(page, api + '/devops/client/41/nodes/refresh', [{ host: 'worker.example', healthStatus: 'LIVE' }]);
  await fixture(page, tasksPath + '/recommend-port?clientId=41', 9999);
  await fixture(page, authPath + '/options', [noKeyCredential, credential]);
  await fixture(page, keysPath + '/options', [key, otherKey]);
  await fixture(page, api + '/edge-access/preview', 'output:\n  token: "******"\n  endpoint: worker.example:9999');
  await fixture(page, configsPath + '/72/connection', { state: 'NO_RUNNING_TASK', endpoint: managedConfig.endpoint });
  await page.route('**' + configsPath, (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toMatchObject({ clientId: '41', port: 9999, clientAuthId: credential.id,
        encryptionKeyId: key.id, endpoint: managedConfig.endpoint });
      configs = [managedConfig];
    }
    return route.fulfill({ json: { code: 0, data: route.request().method() === 'POST' ? managedConfig : configs } });
  });
  await page.route('**' + tasksPath, (route) => {
    if (route.request().method() === 'POST') taskDraft = route.request().postDataJSON();
    const saved = { ...task, ...taskDraft, status: 'RUNNING' };
    return route.fulfill({ json: { code: 0, data: route.request().method() === 'POST' ? saved : started ? [saved] : [] } });
  });
  await page.route('**' + tasksPath + '/71/start', (route) => {
    started = true;
    return route.fulfill({ json: { code: 0, data: { id: '71' } } });
  });
  await fixture(page, api + '/data-source/all', [{ id: '61', name: '验收目标库', dbType: 'MYSQL', sinkEnabled: true }]);
  await fixture(page, api + '/data-source/61/connect-test', true);
  await fixture(page, tasksPath + '/hocon', 'source { EdgeSocket { token = "******" } }\nsink { Jdbc {} }');

  await page.goto('/sync/cloud-edge');
  await page.getByRole('button', { name: '新建边缘配置' }).click();
  const agent = page.getByRole('dialog', { name: '新建边缘配置' });
  await agent.getByRole('textbox', { name: '边缘配置名称' }).fill(managedConfig.name);
  await expect(agent.getByTitle('验收引擎集群', { exact: true })).toBeVisible();
  await expect(agent.getByRole('textbox', { name: '对外地址 endpoint' })).toHaveValue(managedConfig.endpoint);
  await expect(agent.getByRole('spinbutton', { name: '监听端口' })).toHaveValue('9999');
  const authSelect = agent.getByRole('combobox', { name: '采集端凭证（Auth Token）' });
  await expect(agent.getByTitle(credential.name, { exact: true })).toBeVisible();
  await expect(agent.getByText('帧格式', { exact: true })).toBeHidden();
  await agent.getByText('高级配置', { exact: true }).click();
  const keySelect = agent.getByRole('combobox', { name: '传输加密密钥' });
  await expect(agent.getByTitle(key.name, { exact: true })).toBeVisible();
  const remark = agent.getByRole('textbox', { name: '备注' });
  // Recheck after the expanded panel finishes laying out its scroll area.
  await expect(async () => {
    await remark.scrollIntoViewIfNeeded();
    await expect(remark).toBeInViewport({ timeout: 500 });
  }).toPass({ timeout: 6000 });
  await expect(agent.getByRole('button', { name: '保存边缘配置' })).toBeInViewport();
  await select(page, keySelect, otherKey.name);
  await expect(agent.getByTitle(otherKey.name, { exact: true })).toBeVisible();
  await select(page, authSelect, noKeyCredential.name);
  await expect(agent.getByTitle(otherKey.name, { exact: true })).toHaveCount(0);
  await select(page, agent.getByRole('combobox', { name: '帧格式' }), 'RAW');
  await select(page, authSelect, credential.name);
  await expect(keySelect).toBeDisabled();
  await select(page, agent.getByRole('combobox', { name: '帧格式' }), 'PACKET');
  await select(page, keySelect, key.name);
  await agent.getByRole('textbox', { name: '采集路径 1' }).fill('/var/log/test.log');
  await expect(agent.getByText(/token: "\*{6}"/)).toBeVisible();
  await agent.getByRole('button', { name: '保存边缘配置' }).click();
  const deploy = page.getByRole('dialog', { name: /边缘部署/ });
  await expect(deploy).toBeVisible();
  await deploy.getByRole('link', { name: '创建并启动云边任务' }).click();
  await expect(page).toHaveURL(/\/sync\/cloud-edge\/create\?edgeConfigId=72$/);
  const wizard = page.getByRole('form', { name: '新建云边协同任务' });
  await expect(page.getByText(/持续引接边缘端采集的新记录/)).toBeHidden();
  await wizard.getByRole('img', { name: '查看云边同步模式说明' }).focus();
  await expect(page.getByRole('tooltip')).toContainText('持续引接边缘端采集的新记录');
  await page.keyboard.press('Escape');
  await select(page, wizard.getByRole('combobox', { name: '去向类型' }), 'MySQL');
  await expect(wizard.getByRole('textbox', { name: '任务名称' })).toHaveValue('边缘接入-至-MySQL任务');
  await wizard.getByRole('button', { name: '下一步' }).click();
  await expect(wizard.getByTitle(managedConfig.name, { exact: true })).toBeVisible();
  await expect(wizard.getByText('监听端口 9999')).toBeVisible();
  await wizard.getByRole('button', { name: '检查接入配置', exact: true }).click();
  await expect(wizard.getByText(/引擎与凭证校验通过/)).toBeVisible();
  await wizard.getByRole('button', { name: '检查引擎节点' }).click();
  await select(page, wizard.getByRole('combobox', { name: '目标数据源' }), '验收目标库');
  await wizard.getByRole('button', { name: '测试连通性' }).click();
  await expect(wizard.getByText('连通', { exact: true })).toHaveCount(2);
  await wizard.getByRole('button', { name: '下一步' }).click();
  await expect(page.getByText(/默认按单列 value（原始文本）写入/)).toBeHidden();
  await wizard.getByRole('img', { name: '查看业务 JSON说明' }).focus();
  await expect(page.getByRole('tooltip')).toContainText('默认按单列 value（原始文本）写入。');
  const json = wizard.getByRole('switch', { name: 'JSON 结构化字段' });
  await json.click();
  await expect(wizard.getByRole('button', { name: '添加字段' })).toBeVisible();
  await json.click();
  await wizard.getByRole('combobox', { name: '目标表' }).fill('edge_events');
  await expect(wizard.getByLabel('脱敏 HOCON')).toContainText('token = "******"');
  await wizard.getByRole('button', { name: '保存并启动' }).click();
  await expect(page).toHaveURL(/\/sync\/cloud-edge\?deploy=72$/);
  expect(started).toBe(true);
  expect(taskDraft).toMatchObject({ edgeAgentConfigId: managedConfig.id, sinkDatasourceId: '61', syncMode: 'INCREMENTAL' });
  expect(taskDraft).not.toHaveProperty('clientAuthId');
  await expect(deploy.getByText('运行中', { exact: true })).toBeVisible();
  expect(warnings).toEqual([]);
});

test('uses native downloads after preflight and leaves a failed attempt retryable', async ({ page }) => {
  const row = { id: '72', name: '下载验收', endpoint: 'worker.example:9999', inputPathsJson: '["/var/log/test.log"]', createUserId: 1 };
  await fixture(page, configsPath, [row]);
  await fixture(page, tasksPath, []);
  let ready = false;
  let attachments = 0;
  page.on('download', () => { attachments++; });
  await page.route('**' + configsPath + '/72/bundle?prepare=true', (route) =>
    route.fulfill({ json: ready ? { code: 0, data: true } : { code: 10001, message: '发行包不可用' } }));
  await page.goto('/sync/cloud-edge?deploy=72');
  const dialog = page.getByRole('dialog', { name: /边缘部署/ });
  const download = dialog.getByRole('button', { name: '下载部署包' });
  await download.click();
  await expect(dialog.getByRole('alert')).toHaveText('发行包不可用');
  expect(attachments).toBe(0);
  ready = true;
  const event = page.waitForEvent('download');
  await download.click();
  const file = await event;
  expect(file.suggestedFilename()).toBe('edge-agent-72.tar.gz');
  expect(await readFile(await file.path(), 'utf8')).toBe('archive-fixture');
  expect(attachments).toBe(1);
  await expect(dialog.getByRole('status')).toContainText('已交给浏览器下载');
});

test('opens deployment monitoring in unified task details without changing the default error tab', async ({ page }) => {
  const row = { id: '72', name: '监控直达', endpoint: task.endpoint, inputPathsJson: '[]', createUserId: 1 };
  await fixture(page, tasksPath, [{ ...task, status: 'FAILED', edgeAgentConfigId: row.id }]);
  await fixture(page, configsPath, [row]);
  await fixture(page, tasksPath + '/71/metrics', { pipelineMetrics: { edge: { readRowCount: 7, writeRowCount: 7 } } });
  await fixture(page, tasksPath + '/71/logs/errors?page=1', {
    total: 1, events: [{ lineNumber: 10, summary: '接收失败', lines: ['ERROR 接收失败', '  at edge.receive'] }],
  });

  await page.goto('/sync/cloud-edge?deploy=72');
  const deploy = page.getByRole('dialog', { name: '边缘部署 · 监控直达' });
  await deploy.getByRole('link', { name: '查看运行监控' }).click();
  await expect(page).toHaveURL(/tab=tasks&focusTask=71$/);
  const detail = page.getByRole('dialog', { name: '任务详情 · 验收云边任务' });
  await expect(detail.getByRole('tab', { name: '运行监控' })).toHaveAttribute('aria-selected', 'true');
  await expect(detail.getByText('累计写入行数')).toBeVisible();
  await expect(detail.getByText('7', { exact: true })).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  await expect(page).toHaveURL(/tab=tasks$/);

  await page.getByRole('button', { name: '查看详情' }).click();
  await expect(detail.getByRole('tab', { name: '报错日志' })).toHaveAttribute('aria-selected', 'true');
  await expect(detail.getByText('at edge.receive', { exact: false })).toBeVisible();
});
