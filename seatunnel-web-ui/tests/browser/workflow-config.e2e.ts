import { expect, test, type Page } from '@playwright/test';

const viewports = [{ width: 1440, height: 900 }, { width: 1280, height: 720 }];

function collectPageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

test('groups run history without hiding audit capabilities', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.route('**/api/v1/job/batch-instance/page', (route) => route.fulfill({
    json: { code: 0, data: { bizData: [{
      id: 56788, jobName: '较早一次运行', jobStatus: 'FINISHED', startTime: '2026-11-20 09:00:00',
    }, {
      id: 56789, jobName: '一次成功运行', jobStatus: 'FINISHED', startTime: '2026-11-21 09:00:00',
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
    if (viewport.width === 1440) {
      await page.getByRole('button', { name: 'Review Alpha', exact: true }).press('Enter');
    } else {
      await page.getByRole('button', { name: '更多任务操作 Review Alpha' }).click();
      await page.getByRole('menuitem', { name: '查看详情' }).click();
    }
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('paragraph').filter({ hasText: '一次成功运行' })).toBeVisible();
    const mainTabs = dialog.getByRole('tablist').first();
    await expect(mainTabs.getByRole('tab')).toHaveText([
      '配置与信息', '运行日志', '报错日志', '监控指标', '智能排错', '过程审计与回放',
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
  const errors = collectPageErrors(page);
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
    const issuerHint = oidc.getByRole('img', { name: '查看签发方地址说明' });
    await expect(page.getByText(/Discovery 与 ID Token 的 Issuer/)).toBeHidden();
    await issuerHint.focus();
    await expect(page.getByRole('tooltip')).toContainText('Issuer 按字符串精确匹配');
    await ticketUrl.focus();
    await expect(page.getByRole('tooltip')).toBeHidden();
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

test('reveals invalid auth settings and saves shared provisioning with Ticket only', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.route('**/api/v1/users/currentUser', (route) => route.fulfill({
    json: { code: 0, data: { id: 1, userName: '桌面验收', access: 'admin' } },
  }));
  let config = { enabled: false, ticketEnabled: false, autoProvisionGeneralUser: false };
  let saves = 0;
  let tests = 0;
  await page.route('**/api/v1/unified-auth/config', (route) => {
    if (route.request().method() === 'PUT') {
      config = route.request().postDataJSON();
      saves += 1;
    }
    return route.fulfill({ json: { code: 0, data: config } });
  });
  await page.route('**/api/v1/unified-auth/connect-test', (route) => {
    tests += 1;
    return route.fulfill({ json: { code: 0, data: { connected: true } } });
  });

  await page.setViewportSize(viewports[1]);
  await page.goto('/operations/unified-users');
  const oidc = page.getByRole('region', { name: 'OIDC 单点登录配置' });
  const ticket = page.getByRole('region', { name: '外部单次 Ticket 配置' });
  const oidcPanel = oidc.getByRole('button', { name: '单点登录参数' });
  const ticketPanel = ticket.getByRole('button', { name: '票据验证参数' });
  const oidcSwitch = oidc.getByRole('switch');
  const ticketSwitch = ticket.getByRole('switch');
  const provisioning = page.getByRole('switch', { name: '自动创建普通用户' });
  const save = page.getByRole('button', { name: '保存配置' });
  await oidcSwitch.click();
  await oidcPanel.click();
  await page.getByRole('button', { name: '测试单点登录' }).click();
  await expect(oidc.getByText('请输入 OIDC Issuer')).toBeVisible();
  expect(tests).toBe(0);
  await oidcPanel.click();
  await ticketSwitch.click();
  await ticketPanel.click();
  await save.click();
  await expect(oidc.getByText('请输入 Client Secret')).toBeVisible();
  await expect(ticket.getByText('请输入外部 ticket 验证地址')).toBeVisible();
  expect(saves).toBe(0);

  await oidcSwitch.click();
  await expect(oidcPanel).toHaveAttribute('aria-expanded', 'false');
  await expect(provisioning).toBeVisible();
  await provisioning.click();
  await ticket.getByPlaceholder('https://identity.example.com/api/ticket/validate').fill('https://example.test/ticket');
  await ticket.getByRole('textbox', { name: /票据签发方地址/ }).fill('https://example.test');
  await ticketPanel.click();
  await save.click();
  await expect.poll(() => saves).toBe(1);
  expect(config).toMatchObject({ enabled: false, ticketEnabled: true, autoProvisionGeneralUser: true });
  await expect(provisioning).toBeChecked();
  expect(errors).toEqual([]);
});

test('submits batch and streaming multi-table defaults without opening advanced settings', async ({ page }) => {
  const errors = collectPageErrors(page);
  const definitionId = 900301;
  const defaults = {
    fetchSize: 8000, splitSize: 8096, schemaSaveMode: 'CREATE_SCHEMA_WHEN_NOT_EXIST',
    dataSaveMode: 'APPEND_DATA', batchSize: 10000, enableUpsert: true, fieldIde: 'ORIGINAL',
  };
  for (const [link, definition] of [
    ['batch-link-up', 'batch-definition'],
    ['stream-link-up', 'streaming-definition'],
  ] as const) {
    const isStreaming = definition === 'streaming-definition';
    const source = {
      dbType: isStreaming ? 'POSTGRE_SQL' : 'MYSQL', connectorType: 'Jdbc', datasourceId: '101',
      pluginName: isStreaming ? 'PostgreSQL-CDC' : 'Jdbc', database: 'fixture_db', schemaName: 'public',
      ...(isStreaming ? { 'slot.name': 'fixture_slot', publicationName: 'fixture_pub', 'startup.mode': 'initial' } : {}),
    };
    await page.route(`**/api/v1/job/${definition}/${definitionId}/edit-detail`, (route) => route.fulfill({
      json: { code: 0, data: {
        id: definitionId, mode: 'GUIDE_MULTI', taskType: isStreaming ? 'STREAM' : 'BATCH',
        basic: { jobName: '多表同步验收', mode: 'GUIDE_MULTI', clientId: '1' },
        schedule: { executionMode: 'MANUAL' },
        state: { releaseState: 'OFFLINE', editorSyncState: 'SYNCED' },
        content: {
          source,
          target: { dbType: 'ZEONEDB', connectorType: 'Jdbc', datasourceId: '102', pluginName: 'Jdbc',
            database: 'fixture_db', schemaName: 'public' },
          tableMatch: { mode: '3', keyword: 'orders' },
        },
      } },
    }));
    const savePath = `/api/v1/job/${definition}/guide-multi/saveOrUpdate`;
    const events: Array<string | number> = [];
    let onlineAttempts = 0;
    let failSave = false;
    await page.route(`**${savePath}`, (route) => {
      events.push(route.request().postDataJSON().content.target.batchSize);
      return route.fulfill({ json: failSave
        ? { code: 5900, msg: '无法保存：验收去向不可用' }
        : { code: 0, data: definitionId } });
    });
    if (isStreaming) {
      await page.route(`**/api/v1/job/${definition}/${definitionId}/online`, (route) => {
        events.push('online');
        onlineAttempts += 1;
        return route.fulfill({ json: { code: 0, data: onlineAttempts % 2 === 0 } });
      });
    }
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto(`/sync/${link}/${definitionId}/config/multi?scene=edit`);
      const advanced = page.getByRole('button', { name: '高级配置', exact: true });
      await expect(advanced).toHaveAttribute('aria-expanded', 'false');
      const request = page.waitForRequest((req) => req.url().endsWith(savePath) && req.method() === 'POST');
      await page.getByRole('button', { name: '保存配置', exact: true }).click();
      const { content, env } = (await request).postDataJSON();
      expect(content.source).toMatchObject({ fetchSize: defaults.fetchSize, splitSize: defaults.splitSize });
      if (isStreaming) {
        expect(content.source).toMatchObject({
          'slot.name': 'fixture_slot', publicationName: 'fixture_pub', 'startup.mode': 'initial',
        });
        expect(env.checkpointInterval).toBe(30000);
      }
      const { fetchSize, splitSize, ...targetDefaults } = defaults;
      expect(content.target).toMatchObject(targetDefaults);
      await expect(advanced).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByText('配置已保存，请返回任务列表上线并运行。')).toBeVisible();
      if (isStreaming) {
        events.length = 0;
        await page.getByRole('button', { name: '保存并上线' }).click();
        await expect(page.getByRole('button', { name: '重试上线' })).toBeVisible();
        await advanced.click();
        const batchSize = page.getByRole('spinbutton', { name: '批次大小' });
        await batchSize.fill('11001');
        await batchSize.press('Tab');
        await expect(page.getByText('有未保存的修改', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: '保存并上线' }).click();
        await expect(page).toHaveURL(/\/sync\/stream-link-up(?:\?|$)/);
        expect(events).toEqual([10000, 'online', 11001, 'online']);
      } else {
        failSave = true;
        await page.getByRole('button', { name: '保存配置', exact: true }).click();
        await expect(page.locator('.ant-message').getByText('无法保存：验收去向不可用')).toBeVisible();
        failSave = false;
      }
    }
  }
  expect(errors).toEqual([]);
});

test('keeps file block sizes in bytes on save and displays editable megabytes', async ({ page }) => {
  const errors = collectPageErrors(page);
  const source = { dbType: 'FTP', connectorType: 'FtpFile', pluginName: 'FtpFile', dataSourceId: '101',
    path: '/incoming', syncType: 'FULL', binaryChunkSize: 1024 * 1024, binaryCompleteFileMode: false };
  const sink = { dbType: 'SFTP', connectorType: 'SftpFile', pluginName: 'SftpFile', dataSourceId: '102',
    targetPath: '/outgoing' };
  const node = (nodeType: 'source' | 'sink', config: typeof source | typeof sink, x: number) => ({
    id: `file-${nodeType}`, type: 'custom', position: { x, y: 160 },
    data: { ...config, title: config.dbType, nodeType, config },
  });
  await page.route('**/api/v1/job/batch-definition/900302/edit-detail', (route) => route.fulfill({
    json: { code: 0, data: {
      id: 900302, releaseState: 'OFFLINE',
      basic: { jobName: '文件同步验收', clientId: '1' },
      workflow: {
        nodes: [node('source', source, 80), node('sink', sink, 480)],
        edges: [{ id: 'file-transfer', source: 'file-source', target: 'file-sink' }],
      },
    } },
  }));
  const savePath = '/api/v1/job/batch-definition/file-sync/saveOrUpdate';
  await page.route(`**${savePath}`, (route) => route.fulfill({ json: { code: 0, data: 900302 } }));
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/sync/file-transfer/900302/config/file-sync?scene=edit');
    const save = page.getByRole('button', { name: '保存配置', exact: true });
    const readSavedChunkSize = async () => {
      const request = page.waitForRequest((req) => req.url().endsWith(savePath) && req.method() === 'POST');
      await save.click();
      const { workflow } = (await request).postDataJSON();
      return workflow.nodes.find((item: any) => item.data.nodeType === 'source').data.config.binaryChunkSize;
    };
    expect(await readSavedChunkSize()).toBe(1048576);
    await page.locator('.react-flow__node[data-id="file-source"]').click();
    await expect(page.locator('.workflow-panel__drawer').getByText('/incoming', { exact: true })).toBeVisible();
    const fileRule = page.getByRole('img', { name: '查看文件同步规则说明' });
    await expect(page.getByText(/同步不会删除目标端已有文件/)).toBeHidden();
    // Disabled option reasons remain part of the form.
    await expect(page.getByText(/增量同步须选择同一远程数据源/)).toBeVisible();
    await fileRule.focus();
    const rules = page.getByRole('tooltip');
    await expect(rules).toContainText('增量同步仅复制新增或内容发生变化的文件');
    await expect(rules.getByRole('listitem').first()).toHaveCSS('font-size', '14px');
    expect((await rules.boundingBox())!.width).toBeLessThanOrEqual(360);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toBeHidden();
    const advanced = page.getByRole('button', { name: '高级配置', exact: true });
    await expect(advanced).toHaveAttribute('aria-expanded', 'false');
    await advanced.click();
    const chunk = page.getByText('分块大小（MB）').locator('..').getByRole('spinbutton');
    await expect(chunk).toHaveValue('1');
    await chunk.fill('2');
    await chunk.press('Tab');
    await page.getByRole('button', { name: '关闭', exact: true }).last().click();
    expect(await readSavedChunkSize()).toBe(2097152);
  }
  expect(errors).toEqual([]);
});

test('saves a streaming single-table configuration with its timestamp and interval in milliseconds', async ({ page }) => {
  const errors = collectPageErrors(page);
  const source = { dbType: 'MYSQL', connectorType: 'Jdbc', pluginName: 'MySQL-CDC', dataSourceId: '101',
    table: 'orders', readMode: 'table', pluginOutput: 'source_orders', startupMode: 'timestamp',
    serverIdMode: 'MANUAL', serverId: '5400-5408', startupTimestamp: '' };
  const sink = { dbType: 'ZEONEDB', connectorType: 'Jdbc', pluginName: 'Jdbc', dataSourceId: '102',
    table: 'orders', writeMode: 'append', targetMode: 'table', pluginInput: 'source_orders' };
  const node = (nodeType: 'source' | 'sink', config: typeof source | typeof sink, x: number) => ({
    id: `cdc-${nodeType}`, type: 'custom', position: { x, y: 160 },
    data: { ...config, title: config.dbType, nodeType, config },
  });
  let storedTimestamp = '';
  await page.route('**/api/v1/job/streaming-definition/900303', (route) => route.fulfill({
    json: { code: 0, data: { id: 900303, jobName: '实时单表验收', mode: 'GUIDE_SINGLE', releaseState: 'OFFLINE' } },
  }));
  await page.route('**/api/v1/job/streaming-definition/900303/edit-detail', (route) => route.fulfill({
    json: { code: 0, data: {
      id: 900303, mode: 'GUIDE_SINGLE', state: { editorSyncState: 'SYNCED', releaseState: 'OFFLINE' },
      basic: { jobName: '实时单表验收', clientId: '1', mode: 'GUIDE_SINGLE' },
      workflow: {
        nodes: [node('source', { ...source, startupTimestamp: storedTimestamp }, 80), node('sink', sink, 480)],
        edges: [{ id: 'cdc', source: 'cdc-source', target: 'cdc-sink' }],
      },
    } },
  }));
  const savePath = '/api/v1/job/streaming-definition/guide-single/saveOrUpdate';
  let saves = 0;
  let releases = 0;
  await page.route(`**${savePath}`, (route) => {
    saves += 1;
    return route.fulfill({ json: { code: 0, data: 900303 } });
  });
  await page.route('**/api/v1/job/streaming-definition/900303/online', (route) => {
    releases += 1;
    return route.fulfill({ json: { code: 0, data: releases % 2 === 0 } });
  });
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    storedTimestamp = viewport.width === 1440 ? '' : 'not-a-timestamp';
    await page.goto('/sync/stream-link-up/900303/detail');
    await expect(page.getByText('实时单表验收', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '打开同步配置' }).click();
    await expect(page).toHaveURL(/config\/single\?scene=edit$/);
    const save = page.getByRole('button', { name: '保存配置', exact: true });
    const readSavedConfig = async () => {
      const request = page.waitForRequest((req) => req.url().endsWith(savePath) && req.method() === 'POST');
      await save.click();
      return (await request).postDataJSON();
    };
    await expect(page.getByText('配置已保存', { exact: true })).toBeVisible();
    const initial = await readSavedConfig();
    expect(initial.env.checkpointInterval).toBe(30000);
    expect(initial.workflow.nodes[0].data.config.serverId).toBe('5400-5408');
    await page.locator('.react-flow__node[data-id="cdc-source"]').click();
    const header = page.locator('.workflow-panel__drawer .workflow-panel__mini-meta');
    await expect(header.getByText('读取源端数据', { exact: true })).toBeHidden();
    await header.getByRole('img', { name: '查看来源配置说明' }).focus();
    await expect(page.getByRole('tooltip')).toContainText('修改后会实时同步到当前画布节点');
    await page.keyboard.press('Escape');
    const advanced = page.getByRole('button', { name: '高级配置', exact: true });
    await expect(advanced).toHaveAttribute('aria-expanded', 'false');
    const date = page.getByRole('textbox', { name: '开始读取时间' });
    await expect(date).toHaveValue('');
    await date.fill('2026-11-01 09:30:00');
    await date.press('Enter');
    await expect(date).toHaveValue('2026-11-01 09:30:00');
    await expect(advanced).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: '关闭', exact: true }).last().click();
    await page.getByText('环境', { exact: true }).click();
    const interval = page.getByText('检查点间隔', { exact: true }).locator('..').getByRole('spinbutton');
    await expect(interval).toHaveValue('30');
    await interval.fill('45');
    await interval.press('Tab');
    const edited = await readSavedConfig();
    expect(edited.env.checkpointInterval).toBe(45000);
    const timestamp = await page.evaluate(() => new Date(2026, 10, 1, 9, 30, 0).valueOf());
    expect(edited.workflow.nodes[0].data.config).toMatchObject({ startupMode: 'timestamp', startupTimestamp: timestamp });
    const previousSaves = saves;
    const previousReleases = releases;
    await page.getByRole('button', { name: '保存并上线' }).click();
    await expect(page.getByRole('alert').filter({ hasText: '上线未完成' })).toBeVisible();
    await page.getByRole('button', { name: '重试上线' }).click();
    await expect(page).toHaveURL(/\/sync\/stream-link-up$/);
    expect(saves - previousSaves).toBe(1);
    expect(releases - previousReleases).toBe(2);
  }
  expect(errors).toEqual([]);
});

test('uses Chinese terminology in realtime metrics and checkpoint history', async ({ page }) => {
  const errors = collectPageErrors(page);
  const jobName = '实时指标验收';
  const instanceId = 90311;
  const engineJobId = '90312';
  const checkpoint = { checkpointId: 41, checkpointType: 'CHECKPOINT', status: 'COMPLETED' };
  await page.route('**/api/v1/job/streaming-definition/page', (route) => route.fulfill({
    json: { code: 0, data: {
      bizData: [{ id: 90310, jobName, clientId: 1, instanceId, engineJobId, releaseState: 'ONLINE',
        mode: 'GUIDE_SINGLE', lastJobStatus: 'RUNNING' },
      { id: 90315, jobName: '实时失败验收', mode: 'GUIDE_MULTI',
        lastJobStatus: 'FAILED', lastErrorMessage: '验收错误日志', releaseState: 'OFFLINE' }],
      pagination: { total: 2, pageNo: 1, pageSize: 10 },
    } },
  }));
  await page.route('**/api/v1/job/streaming-definition/90310', (route) => route.fulfill({
    json: { code: 0, data: { id: 90310, jobName, releaseState: 'ONLINE', mode: 'GUIDE_SINGLE' } },
  }));
  await page.route('**/api/v1/job/streaming-definition/90310/configuration', (route) =>
    route.fulfill({ json: { code: 0, data: { tables: [] } } }));
  await page.route(`**/api/v1/job/streaming-instance/${instanceId}/metrics-dashboard?*`, (route) => route.fulfill({
    json: { code: 0, data: {
      instance: { jobName, instanceId, engineJobId, jobStatus: 'RUNNING', definitionMode: 'GUIDE_SINGLE' },
      current: { readRowCount: 5, writeRowCount: 3 },
      tableMetrics: [{ sourceTable: 'public.orders', readRowCount: 5, writeRowCount: 3, status: 'LAGGING' }],
    } },
  }));
  await page.route(`**/api/v1/devops/client/1/jobs/checkpoints/${engineJobId}`, (route) => route.fulfill({
    json: { code: 0, data: { jobId: engineJobId, pipelines: [{
      pipelineId: 1, counts: { triggered: 1, completed: 1 }, latestCompleted: checkpoint,
    }] } },
  }));
  await page.route(`**/api/v1/devops/client/1/jobs/checkpoints/history/${engineJobId}?*`, (route) => route.fulfill({
    json: { code: 0, data: [{ pipelineId: 1, checkpoint }] },
  }));
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/sync/stream-link-up');
    await expect(page.getByRole('columnheader', { name: '负载情况' })).toHaveCount(0);
    const failed = page.getByRole('row', { name: /实时失败验收/ });
    await expect(failed.getByText('多表同步', { exact: true })).toBeVisible();
    await failed.getByText('失败', { exact: true }).hover();
    await expect(page.getByText('验收错误日志', { exact: true })).toBeVisible();
    const more = page.getByRole('button', { name: `更多实时任务操作 ${jobName}` });
    const allActionsFit = await more.evaluate((button) => {
      const group = button.closest('.sync-task-row-actions')!;
      const cell = button.closest('td')!;
      const { left, right, top, bottom } = cell.getBoundingClientRect();
      const bounds = group.getBoundingClientRect();
      return bounds.left >= left && bounds.right <= Math.min(right, window.innerWidth)
        && bounds.top >= top && bounds.bottom <= bottom;
    });
    expect(allActionsFit).toBe(true);
    await more.click();
    await expect(page.getByRole('menuitem', { name: /查看配置$/ })).toHaveCount(0);
    await page.getByRole('menuitem', { name: '查看详情' }).click();
    const taskDetail = page.getByRole('dialog', { name: '任务详情 · ' + jobName });
    await expect(taskDetail.getByRole('region', { name: '配置与信息' })).toBeVisible();
    await expect(taskDetail.getByRole('button', { name: '保存配置' })).toHaveCount(0);
    await taskDetail.getByRole('button', { name: /^(Close|关闭)$/ }).click();
    await expect(taskDetail).toBeHidden();
    await page.getByRole('button', { name: `更多实时任务操作 ${jobName}` }).click();
    await page.getByRole('menuitem', { name: '实时监控' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('读取行数', { exact: true }).first()).toBeVisible();
    await expect(dialog.getByText('滞后', { exact: true })).toBeVisible();
    await expect(dialog).not.toContainText(/Read Rows|LAGGING/);
    await dialog.getByRole('button', { name: /^(Close|关闭)$/ }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: `更多实时任务操作 ${jobName}` }).click();
    await page.getByRole('menuitem', { name: '查看检查点' }).click();
    await expect(dialog.getByText('流水线概览')).toBeVisible();
    await expect(dialog.getByText('检查点 #41')).toBeVisible();
    await dialog.getByRole('tab', { name: '历史记录' }).click();
    await expect(dialog.getByRole('row', { name: /#41/ })).toContainText('已完成');
    await expect(dialog.getByRole('row', { name: /#41/ })).toContainText('周期检查点');
    await expect(dialog).not.toContainText(/Pipeline Overview|COMPLETED/);
  }
  expect(errors).toEqual([]);
});

test('shows a selectable file-transfer list and opens legacy uploads in the unified editor', async ({ page }) => {
  const errors = collectPageErrors(page);
  const id = '90331';
  const legacyAsset = { relativePath: 'original/test.txt', fileResourceId: '201', size: 30 };
  await page.route('**/api/v1/job/batch-definition/page', (route) => {
    const filters = route.request().postDataJSON();
    const data = filters.taskType === 'FILE_TRANSFER'
      ? [{ id, jobName: '历史本地文件', mode: 'FILE_SYNC', sourceType: 'WEB_UPLOAD', releaseState: 'OFFLINE' }]
      : [];
    return route.fulfill({ json: { code: 0, data: { bizData: data, pagination: { total: data.length } } } });
  });
  await page.route(`**/api/v1/job/batch-definition/${id}/edit-detail`, (route) => route.fulfill({
    json: { code: 0, data: {
      id, basic: { jobName: '历史本地文件', clientId: '1' }, state: { releaseState: 'OFFLINE' },
      workflow: {
        nodes: [
          { id: 'legacy-file', type: 'custom', position: { x: 80, y: 160 }, data: {
            nodeType: 'source', sourceMode: 'WEB_UPLOAD', config: {
              dbType: 'MINIO', sourceMode: 'WEB_UPLOAD', uploadedAssets: [legacyAsset], pluginOutput: 'legacy-file',
            },
          } },
          { id: 'target-file', type: 'custom', position: { x: 480, y: 160 }, data: {
            nodeType: 'sink', config: { dbType: 'FTP', dataSourceId: '101', pluginName: 'FtpFile', path: '/output' },
          } },
        ],
        edges: [{ id: 'legacy-edge', source: 'legacy-file', target: 'target-file' }],
      },
    } },
  }));
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/sync/file-transfer');
    const row = page.getByRole('row', { name: /历史本地文件/ });
    await row.getByRole('checkbox').check();
    await expect(page.getByText(/已选择.*1.*条/)).toBeVisible();
    await row.getByRole('button', { name: /更多任务操作/ }).click();
    await page.getByRole('menuitem', { name: '编辑配置' }).click();
    await expect(page).toHaveURL(new RegExp(`/sync/file-transfer/${id}/config/file-sync`));
    const source = page.locator('.react-flow__node[data-id="legacy-file"]');
    await expect(source.getByText('本地文件', { exact: true })).toBeVisible();
    await source.click();
    await expect(page.getByText(legacyAsset.relativePath, { exact: true })).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('keeps all five offline-ingest cards and reports only usable entries', async ({ page }) => {
  const errors = collectPageErrors(page);
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/sync/file-ingest/select');
    await expect(page.getByRole('article')).toHaveCount(5);
    await expect(page.getByLabel('5 种导入类型，11 个可用数据入口')).toBeVisible();
    const columns = await page.locator('.import-select-page__grid')
      .evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
    expect(columns).toBe(5);
    await page.getByRole('button', { name: '返回任务列表' }).click();
    await expect(page).toHaveURL(/\/sync\/file-ingest(?:\?|$)/);
  }
  expect(errors).toEqual([]);
});

test('imports DMP and SQL from the three-step canvas flow and retries only the failed execution', async ({ page }) => {
  const errors = collectPageErrors(page);
  const calls: string[] = [];
  let created: Record<string, unknown> = {};
  let executions = 0;
  await page.route('**/api/v1/devops/client/option', (route) =>
    route.fulfill({ json: { code: 0, data: [{ value: '705', label: '验收引擎' }] } }));
  await page.route('**/api/v1/devops/client/705/verify-datasource', (route) =>
    route.fulfill({ json: { code: 0, data: { success: true, items: [] } } }));
  await page.route('**/api/v1/data-source/option?*', (route) =>
    route.fulfill({ json: { code: 0, data: [{ value: '701', label: '验收目标库' }] } }));
  await page.route('**/api/v1/data-source/701', (route) =>
    route.fulfill({ json: { code: 0, data: { id: '701', name: '验收目标库' } } }));
  await page.route('**/api/v1/data-source/catalog/databases/701', (route) =>
    route.fulfill({ json: { code: 0, data: [{ value: 'warehouse', label: 'warehouse' }] } }));
  await page.route('**/api/v1/data-source/catalog/schemas/701?*', (route) =>
    route.fulfill({ json: { code: 0, data: [{ value: 'public', label: 'public' }] } }));
  await page.route('**/api/v1/file-resources/upload', (route) =>
    route.fulfill({ json: { code: 0, data: { resources: [{ id: '702', size: 40 }] } } }));
  await page.route('**/api/v1/offline-import-tasks', (route) => {
    calls.push('save');
    created = route.request().postDataJSON();
    return route.fulfill({ json: { code: 0, data: { id: '703' } } });
  });
  await page.route('**/api/v1/offline-import-tasks/703/online', (route) => {
    calls.push('online');
    return route.fulfill({ json: { code: 0, data: true } });
  });
  await page.route('**/api/v1/offline-import-tasks/703/execute', (route) => {
    calls.push('execute');
    executions += 1;
    return route.fulfill({ json: { code: 0, data: executions % 2 === 0 } });
  });
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    const sql = viewport.width === 1280;
    const importType = sql ? 'KINGBASE_SQL' : 'DAMENG_DMP';
    await page.goto(`/sync/file-ingest/import/create?type=${sql ? 'SQL' : 'DMP'}&importType=${importType}`);
    const nameInput = page.getByRole('textbox', { name: '任务名称' });
    await expect(nameInput).toHaveValue(/^平台文件库-至-.+任务$/);
    await nameInput.fill('离线导入验收');
    await page.getByRole('button', { name: /下一步：连接与引擎/ }).click();
    await expect(page.locator('.ant-select-selection-item', { hasText: '验收目标库' })).toBeVisible();
    await page.getByRole('button', { name: '下一步：导入配置' }).click();
    await expect(page.locator('.react-flow')).toBeVisible();
    await page.locator('.react-flow__node[data-id="sink"]').click();
    const guidance = sql ? 'SQL 导入会在目标 Schema 下执行对象与数据脚本' : '达梦目标实例由所选数据源连接确定';
    await expect(page.getByText(new RegExp(guidance))).toBeHidden();
    await page.getByRole('img', { name: '查看导入去向说明' }).hover();
    await expect(page.getByRole('tooltip')).toContainText(guidance);
    if (sql) {
      await page.getByRole('combobox', { name: /数据库/ }).click();
      await page.getByText('warehouse', { exact: true }).last().click();
    }
    await page.locator('.react-flow__node[data-id="source"]').click();
    await page.locator('input[type=file]').setInputFiles({
      name: sql ? 'fixture.sql' : 'fixture.dmp', mimeType: 'application/octet-stream', buffer: Buffer.alloc(0),
    });
    await expect(page.getByText(sql ? 'fixture.sql' : 'fixture.dmp', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: '保存并立即运行' }).click();
    await expect(page.getByRole('alert').filter({ hasText: '启动未完成' })).toBeVisible();
    await expect(page.getByRole('button', { name: '返回上一步' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '保存配置', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: '从平台文件库选择' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '返回任务列表' })).toBeEnabled();
    await page.getByRole('button', { name: '重试启动' }).click();
    await expect(page).toHaveURL(/\/sync\/file-ingest\?tab=offline-import/);
    expect(created).toMatchObject({ importType, targetDatasourceId: '701', fileResourceId: '702' });
    expect(created).not.toHaveProperty('clientId');
    expect(created).toHaveProperty('scheduleConfig');
    expect(calls.slice(-4)).toEqual(['save', 'online', 'execute', 'execute']);
  }
  expect(errors).toEqual([]);
});

test('explains blocked file-transfer connections and tests them from the same step', async ({ page }) => {
  const errors = collectPageErrors(page);
  const checked: Record<string, unknown>[] = [];
  await page.route('**/api/v1/devops/client/option', (route) =>
    route.fulfill({ json: { code: 0, data: [{ value: '877', label: '验收引擎' }] } }));
  await page.route('**/api/v1/data-source/option?*', (route) =>
    route.fulfill({ json: { code: 0, data: [{ value: '878', label: '验收文件去向' }] } }));
  await page.route('**/api/v1/devops/client/877/verify-datasource', (route) => {
    const req = route.request().postDataJSON();
    checked.push(req);
    return route.fulfill({ json: { code: 0, data: { success: req.triggerMode === 'MANUAL', items: [] } } });
  });
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto(`/sync/file-transfer/${viewport.width}/detail?scene=create`);
    await page.getByRole('textbox', { name: '任务名称' }).fill('文件连接验收');
    await page.getByRole('button', { name: /下一步.*引擎/ }).click();
    const next = page.getByRole('button', { name: '进入同步配置' });
    await next.click();
    const testAll = page.getByRole('button', { name: '一键测试全部连接' });
    await expect(page.getByRole('alert').filter({ hasText: '请先通过连接测试' })).toBeVisible();
    await expect.poll(() => checked.filter((req) => req.triggerMode === 'AUTO').length).toBeGreaterThan(0);
    await expect(testAll).toBeEnabled();
    await expect(testAll).not.toHaveClass(/ant-btn-loading/);
    await testAll.click();
    await expect(testAll).toBeHidden();
    await next.click();
    await expect(page).toHaveURL(/\/config\/file-sync\?scene=create/);
    await page.getByRole('button', { name: '返回上一步' }).click();
    await expect(page).toHaveURL(/\/detail\?step=client/);
    await expect(page.locator('.ant-select-selection-item').getByText('验收文件去向', { exact: true })).toBeVisible();
  }
  expect(checked.filter((req) => req.triggerMode === 'MANUAL')).toHaveLength(2);
  expect(errors).toEqual([]);
});

test('shows DMP failure details and keeps an already released edit form locked until retry', async ({ page, context }) => {
  const errors = collectPageErrors(page);
  const task = {
    id: '704', name: '达梦运行验收', importType: 'DAMENG_DMP', releaseState: 'OFFLINE',
    status: 'FAILED', fileResourceId: '702', fileName: 'fixture.dmp', targetDatasourceId: '701',
    targetDatasourceName: '验收目标库', errorMessage: '验收失败原因', createTime: '2026-11-27 13:00:00',
  };
  const calls: string[] = [];
  let executions = 0;
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('**/api/v1/offline-import-tasks/page?*', (route) =>
    route.fulfill({ json: { code: 0, data: { bizData: [task], pagination: { total: 1 } } } }));
  await page.route('**/api/v1/offline-import-tasks/704', (route) => {
    if (route.request().method() !== 'GET') calls.push('save');
    return route.fulfill({ json: { code: 0, data: task } });
  });
  await page.route('**/api/v1/offline-import-tasks/704/history', (route) =>
    route.fulfill({ json: { code: 0, data: [] } }));
  await page.route('**/api/v1/data-source/option?*', (route) =>
    route.fulfill({ json: { code: 0, data: [{ value: '701', label: '验收目标库' }] } }));
  await page.route('**/api/v1/offline-import-tasks/704/online', (route) => {
    calls.push('online');
    return route.fulfill({ json: { code: 0, data: true } });
  });
  await page.route('**/api/v1/offline-import-tasks/704/execute', (route) => {
    calls.push('execute');
    executions += 1;
    return route.fulfill({ json: { code: 0, data: executions % 2 === 0 } });
  });
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/sync/file-ingest?tab=offline-import');
    const row = page.getByRole('row', { name: /达梦运行验收/ });
    await row.getByText('失败', { exact: true }).hover();
    await expect(page.getByText('验收失败原因', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: '复制任务定义 ID 704' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('704');
    const more = row.getByRole('button', { name: /更多任务操作/ });
    await more.click();
    await page.getByRole('menuitem', { name: '查看详情' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('任务详情 · 达梦运行验收', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('region', { name: '配置与信息' }).getByText('fixture.dmp')).toBeVisible();
    await expect(dialog.getByText('运行历史', { exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: /^(Close|关闭)$/ }).click();
    await more.click();
    await page.getByRole('menuitem', { name: '编辑配置' }).click();
    await expect(page.locator('.react-flow')).toBeVisible();
    await page.locator('.workflow-config-side-panel').getByText('基础', { exact: true }).click();
    const sidePanel = page.locator('.workflow-config-side-panel');
    await sidePanel.getByRole('textbox').first().fill('达梦配置已更新');
    calls.length = 0;
    await page.getByRole('button', { name: '保存并立即运行' }).click();
    await expect(page.getByRole('alert').filter({ hasText: '启动未完成' })).toBeVisible();
    await expect(sidePanel.getByRole('textbox').first()).toBeDisabled();
    await expect(page.getByRole('button', { name: '保存配置', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: '重试启动' }).click();
    await expect(page).toHaveURL(/\/sync\/file-ingest\?tab=offline-import/);
    expect(calls).toEqual(['save', 'online', 'execute', 'execute']);
  }
  expect(errors).toEqual([]);
});
