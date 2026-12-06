import { expect, test, type Page } from '@playwright/test';

test.use({ actionTimeout: 7000 });

const rootPath = '/api/v1/alarm';
const reply = (data: unknown) => ({ json: { code: 0, data } });
const largeId = '9007199254740993';
const channels = Array.from({ length: 8 }, (_, index) => ({
  id: 10 + index, channelType: 'email', name: `验收邮件通道 ${index + 1}`, enabled: 1,
  description: index === 0 ? '一条需要展示并在超出卡片宽度时截断的告警通道使用说明。'.repeat(3) : '',
}));
const rules = Array.from({ length: 8 }, (_, index) => ({
  id: 34 + index, name: `验收告警规则 ${index + 1}`, enabled: 1,
  triggerStatuses: 'FAILED', severity: 'WARN', description: '',
}));

async function fixtures(page: Page) {
  await page.route(`**${rootPath}/channels`, (route) => route.fulfill(reply(channels)));
  await page.route(`**${rootPath}/rules`, (route) => route.fulfill(reply(rules)));
  await page.route(`**${rootPath}/rules/all-channels`, (route) => route.fulfill(reply([{ ruleId: 34, channelId: 10 }])));
  await page.route(`**${rootPath}/channel-types`, (route) => route.fulfill(reply([])));
}

test('两款桌面窗口下卡片为三至四列，搜索与新建共用工具栏，抽屉收敛', async ({ page }) => {
  await fixtures(page);
  await page.route(`**${rootPath}/records?*`, (route) => route.fulfill(reply({ list: [], total: 0 })));
  for (const [width, height, cols] of [[1440, 900, 3], [1920, 1080, 4]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/alarm');
    for (const [label, css, action, search] of [
      ['告警通道', 'channel', '新建通道', '搜索告警通道'],
      ['告警规则', 'rule', '新建规则', '搜索告警规则'],
    ]) {
      await page.getByRole('button', { name: label, exact: true }).click();
      const cards = page.locator(`.alarm-card--${css}:visible`);
      await expect(cards).toHaveCount(8);
      await expect.poll(() => cards.evaluateAll((nodes) =>
        new Set(nodes.map((node) => Math.round(node.getBoundingClientRect().left))).size)).toBe(cols);
      await expect(cards.first().locator('.alarm-card__title')).toHaveCSS('font-size', '15px');
      await expect(cards.first().locator('.alarm-card__icon')).toHaveCSS('width', '34px');
      await expect(cards.nth(1).locator('.alarm-card__description')).toHaveCount(0);
      const toolbar = page.locator('.alarm-page__sticky');
      await expect(toolbar.getByRole('textbox', { name: search })).toBeVisible();
      await expect(toolbar.getByRole('button', { name: action, exact: true })).toBeVisible();
      await toolbar.getByRole('button', { name: action, exact: true }).click();
      const drawer = page.getByRole('dialog');
      await expect(drawer).toBeVisible();
      await expect.poll(async () => Math.round((await drawer.boundingBox())!.width)).toBe(520);
      await drawer.getByRole('button', { name: '关闭抽屉' }).click();
      await expect(drawer).toBeHidden();
    }
  }
});

test('告警记录组合检索保留完整实例 ID，时间按北京时间发送，重置清除跨页条件', async ({ page }) => {
  await fixtures(page);
  const queries: URLSearchParams[] = [];
  await page.route(`**${rootPath}/records?*`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    queries.push(params);
    const list = params.get('keyword') === 'Orders_2026' ? [{
      id: 1, ruleId: 34, jobInstanceId: largeId, jobName: '匹配到订单任务', channelType: 'email', severity: 'WARN',
      success: 0, newStatus: 'FAILED', content: '告警内容', errorMessage: '错误原因', sentTime: '2026-12-06 10:30:00',
    }] : [];
    return route.fulfill(reply({ list, total: list.length }));
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/alarm?taskInstanceId=' + largeId);
  await expect.poll(() => queries.at(-1)?.get('jobInstanceId')).toBe(largeId);
  await expect(page.getByRole('textbox', { name: '任务实例 ID' })).toHaveValue(largeId);
  const keyword = page.getByRole('textbox', { name: '告警记录关键字' });
  await keyword.fill(' Orders_2026 ');
  await page.getByRole('combobox', { name: '告警规则', exact: true }).fill('34');
  await page.locator('.ant-select-dropdown:visible').getByText('验收告警规则 1', { exact: true }).click();
  for (const [label, option] of [
    ['任务状态', '运行失败'],
    ['严重级别', '警告'],
    ['告警通道', 'email'],
    ['投递状态', '投递失败'],
  ]) {
    await page.getByRole('combobox', { name: label }).click();
    await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content')
      .filter({ hasText: option }).first().click();
  }
  const start = page.getByPlaceholder('发送开始时间', { exact: true });
  const end = page.getByPlaceholder('发送结束时间', { exact: true });
  await start.fill('2026-12-06 10:00:00');
  await start.press('Enter');
  await end.fill('2026-12-06 10:30:00');
  await end.press('Enter');
  await page.getByRole('button', { name: /^筛\s*选$/ }).click();
  await expect(page.getByText('匹配到订单任务', { exact: true })).toBeVisible();
  expect(Object.fromEntries(queries.at(-1)!)).toMatchObject({
    pageNo: '1', keyword: 'Orders_2026', jobInstanceId: largeId, ruleId: '34', newStatus: 'FAILED',
    severity: 'WARN', channelType: 'email', success: '0',
    startTime: '2026-12-06T10:00:00+08:00', endTime: '2026-12-06T10:30:00+08:00',
  });
  await page.getByRole('button', { name: /^重\s*置$/ }).click();
  await expect(page).toHaveURL(/\/alarm$/);
  await expect(keyword).toHaveValue('');
  await expect.poll(() => Object.keys(Object.fromEntries(queries.at(-1)!)).sort()).toEqual(['pageNo', 'pageSize']);
});


test('已删除规则仍可按规则 ID 查询历史告警', async ({ page }) => {
  await fixtures(page);
  const historicalRuleId = '78';
  const queries: URLSearchParams[] = [];
  await page.route(`**${rootPath}/records?*`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    queries.push(params);
    const list = params.get('ruleId') === historicalRuleId
      ? [{ id: 79, ruleId: 78, jobName: '已删除规则投递记录' }] : [];
    return route.fulfill(reply({ list, total: list.length }));
  });
  await page.goto('/alarm');
  await expect(page.getByText('暂时还没有告警记录', { exact: true })).toBeVisible();
  const rule = page.getByRole('combobox', { name: '告警规则', exact: true });
  await rule.fill(' ' + historicalRuleId + ' ');
  await page.locator('.ant-select-dropdown:visible').getByText('规则 #78', { exact: true }).click();
  await page.getByRole('button', { name: /^筛\s*选$/ }).click();
  await expect(page.getByText('已删除规则投递记录', { exact: true })).toBeVisible();
  expect(queries.at(-1)?.get('ruleId')).toBe(historicalRuleId);
});
