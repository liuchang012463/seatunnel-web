import { expect, test, type Page } from '@playwright/test';

test.use({ actionTimeout: 5000 });

const root = '/tenant';
const reports = root + '/reports';
const daily = reports + '/daily';
const fixture = (data: unknown) => ({ json: { code: 0, data } });

async function openFileSync(page: Page, sourcePatch: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const source = { dbType: 'FTP', connectorType: 'FtpFile', pluginName: 'FtpFile', dataSourceId: '101',
    path: daily, syncType: 'FULL', ...sourcePatch };
  const sink = { dbType: 'SFTP', connectorType: 'SftpFile', pluginName: 'SftpFile', dataSourceId: '102',
    targetPath: '/outbound/stale' };
  const node = (nodeType: string, config: typeof source | typeof sink, x: number) => ({
    id: `file-${nodeType}`, type: 'custom', position: { x, y: 160 },
    data: { ...config, title: config.dbType, nodeType, config },
  });
  await page.route('**/api/v1/job/batch-definition/906701/edit-detail', (route) => route.fulfill(fixture({
    id: 906701, releaseState: 'OFFLINE',
    basic: { jobName: '文件筛选验收', clientId: '1' },
    workflow: {
      nodes: [node('source', source, 80), node('sink', sink, 480)],
      edges: [{ id: 'transfer', source: 'file-source', target: 'file-sink' }],
    },
  })));
  await page.route('**/api/v1/data-source/catalog/files/*/browse?*', browseFixture);
  await page.route('**/api/v1/data-source/catalog/files/*/browse', browseFixture);
  await page.goto('/sync/file-transfer/906701/config/file-sync?scene=edit');
  await page.locator('.react-flow__node[data-id="file-source"]').click();
}

const browseFixture: Parameters<Page['route']>[1] = (route) => {
  const url = new URL(route.request().url());
  const sink = url.pathname.includes('/102/');
  const directoryRoot = sink ? '/outbound' : root;
  const path = url.searchParams.get('path') || directoryRoot;
  const entry = (directory: string) => ({ name: directory.split('/').at(-1), path: directory, type: 'DIRECTORY' });
  if (path === '/outbound/stale') return route.fulfill({ json: { code: 9999, msg: '该目录已不存在' } });
  const entries = path === root ? [entry(reports)] : (path === reports ? [entry(daily)] : (
    path === daily ? ['a_today.txt', 'b_today.txt', 'b_today.csv'].map((name) => ({
      name, path: path + '/' + name, type: 'FILE',
    })) : []
  ));
  return route.fulfill(fixture({
    rootPath: directoryRoot, currentPath: path,
    parentPath: path === directoryRoot ? null : path.substring(0, path.lastIndexOf('/')),
    entries,
  }));
};

test('FTP 目录按已选路径打开、可逐级返回与刷新，SFTP 错误可恢复到根目录', async ({ page }) => {
  await openFileSync(page);
  const browse = page.getByRole('button', { name: /浏览$/ });
  await browse.click();
  const dialog = page.getByRole('dialog', { name: '选择同步目录' });
  await expect(dialog.getByText('a_today.txt', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一级' }).click();
  await expect(dialog.getByRole('navigation').getByText('reports', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '进入', exact: true }).click();
  await expect(dialog.getByText('a_today.txt', { exact: true })).toBeVisible();
  await dialog.getByRole('navigation').getByRole('button', { name: root }).click();
  await expect(dialog.getByRole('button', { name: '返回上一级' })).toBeDisabled();
  await dialog.getByRole('button', { name: '刷新' }).click();
  await expect(dialog.getByText(reports, { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '选择当前目录' }).click();
  await expect(page.getByPlaceholder('/incoming/files 或 /bucket-prefix')).toHaveValue(root);
  await browse.click();
  await expect(dialog.getByRole('button', { name: '返回上一级' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.locator('.react-flow__node[data-id="file-sink"]').click();
  await browse.click();
  const target = page.getByRole('dialog', { name: '选择目标目录' });
  await expect(target.getByText('该目录已不存在')).toBeVisible();
  await expect(target.getByRole('button', { name: '选择当前目录' })).toBeDisabled();
  await target.getByRole('button', { name: '根目录' }).click();
  await expect(target.getByText('目录为空')).toBeVisible();
  await target.getByRole('button', { name: '选择当前目录' }).click();
  await expect(target).not.toBeVisible();
});

test('规则生成预览和保存，Java 正则说明、内置示例、真实目录样本与非法拦截', async ({ page }) => {
  let previewCalls = 0;
  let saveCalls = 0;
  const compiled = '/tenant/reports/daily/(?!(?:[^/]+/)*archive/)(?:[^/]+/)*order_.*';
  await page.route('**/api/v1/data-source/catalog/file-filter/check', (route) => {
    const body = route.request().postDataJSON();
    const { fileFilterMode, fileFilterRules, fileFilterPattern } = body.config;
    const pattern = fileFilterMode === 'RULES' ? (fileFilterRules?.prefix ? compiled : '') : fileFilterPattern;
    if (pattern === '[') {
      return route.fulfill(fixture({ pattern: '', samples: [], patternError: 'Java 正则语法无效（位置 1）' }));
    }
    if (body.samples?.length > 40) {
      return route.fulfill(fixture({ pattern, samples: [], sampleError: '每次最多试测 40 个文件名' }));
    }
    return route.fulfill(fixture({
      pattern, fullPath: fileFilterMode === 'RULES',
      samples: (body.samples || []).map((name: string) => ({
        name, matched: !pattern || /^a.*\.txt$/.test(name),
      })),
    }));
  });
  const build = '/api/v1/job/batch-definition/file-sync/build-config';
  const save = '/api/v1/job/batch-definition/file-sync/saveOrUpdate';
  await page.route(`**${build}`, (route) => {
    previewCalls++;
    return route.fulfill(fixture(`source { FtpFile { file_filter_pattern = "${compiled}" } }`));
  });
  await page.route(`**${save}`, (route) => {
    saveCalls++;
    return route.fulfill(fixture(906701));
  });
  await openFileSync(page, {
    fileFilterMode: 'RULES', fileFilterModifiedStart: '2026-12-01 00:00:00', fileFilterModifiedEnd: '2026-12-02 00:00:00',
  });
  await page.getByLabel('文件名前缀').fill('order_');
  await page.getByLabel('文件名通配符').fill('order_*');
  const extensions = page.getByRole('combobox', { name: '匹配扩展名' });
  await extensions.fill('csv');
  await extensions.press('Enter');
  await extensions.fill('xlsx');
  await extensions.press('Enter');
  const directories = page.getByRole('combobox', { name: '排除子目录名' });
  await directories.fill('archive');
  await directories.press('Enter');
  await page.getByRole('switch', { name: '递归扫描子目录' }).click();
  await expect(page.getByRole('textbox', { name: '等效 Java 正则' })).toHaveValue(compiled);
  const previewButton = page.getByRole('button', { name: '预览', exact: true });
  const expectedPreview = page.waitForRequest((request) => request.url().endsWith(build));
  await previewButton.click();
  const payload = (await expectedPreview).postDataJSON();
  expect(payload.workflow.nodes[0].data.config).toMatchObject({
    fileFilterMode: 'RULES', fileFilterRules: { prefix: 'order_', wildcard: 'order_*',
      extensions: ['csv', 'xlsx'], excludeDirectories: ['archive'] },
    fileFilterModifiedStart: '2026-12-01 00:00:00', fileFilterModifiedEnd: '2026-12-02 00:00:00',
    recursiveFileScan: false,
  });
  await expect(page.getByText('脚本预览（高级）')).toBeVisible();
  await page.locator('.code-block-with-copy').getByTitle('关闭', { exact: true }).click();
  await page.getByRole('button', { name: '保存配置', exact: true }).click();
  await expect.poll(() => saveCalls).toBe(1);
  await page.getByText('正则筛选', { exact: true }).click();
  const help = page.getByRole('button', { name: '文件名正则使用说明' });
  await help.hover();
  await expect(page.getByText(/使用 Java 正则匹配整串文件名/)).toBeVisible();
  await page.getByRole('button', { name: 'a 开头的 TXT' }).click();
  const regexInput = page.getByRole('textbox', { name: '文件名正则' });
  await expect(regexInput).toHaveValue('^a.*\\.txt$');
  await expect(page.getByRole('listitem').filter({ hasText: 'a_01.txt' })).toContainText('命中');
  await expect(page.getByRole('listitem').filter({ hasText: 'b_01.txt' })).toContainText('未命中');
  await page.getByRole('button', { name: '试测当前目录文件' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'a_today.txt' })).toContainText('命中');
  await expect(page.getByRole('listitem').filter({ hasText: 'b_today.csv' })).toContainText('未命中');
  await page.getByRole('textbox', { name: '试测文件名' }).fill(Array(41).fill('a_today.txt').join('\n'));
  await expect(page.getByText('每次最多试测 40 个文件名')).toBeVisible();
  await expect(regexInput).toHaveAttribute('aria-invalid', 'false');
  await regexInput.fill('[');
  await expect(page.getByRole('alert').filter({ hasText: 'Java 正则语法无效' })).toBeVisible();
  await expect(regexInput).toHaveAttribute('aria-invalid', 'true');
  await previewButton.click();
  await expect(page.locator('.ant-message').getByText(/Java 正则语法无效/)).toBeVisible();
  await page.getByRole('button', { name: '保存配置', exact: true }).click();
  expect(previewCalls).toBe(1);
  expect(saveCalls).toBe(1);
});

for (const dbType of ['MINIO', 'S3']) {
  test(`${dbType} 目录从子目录回到配置根前缀并选中当前目录`, async ({ page }) => {
    await openFileSync(page, { dbType, connectorType: 'S3File', pluginName: 'S3File' });
    await page.getByRole('button', { name: /浏览$/ }).click();
    const dialog = page.getByRole('dialog', { name: '选择同步目录' });
    await expect(dialog.getByText('a_today.txt', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: '返回上一级' }).click();
    await expect(dialog.getByRole('navigation').getByText('reports', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: '根目录' }).click();
    await expect(dialog.getByRole('button', { name: '返回上一级' })).toBeDisabled();
    await dialog.getByRole('button', { name: '选择当前目录' }).click();
    await expect(page.getByPlaceholder('/incoming/files 或 /bucket-prefix')).toHaveValue(root);
  });
}
