import { expect, test, type Locator, type Page } from "@playwright/test";

const taskTypes = ["BATCH", "STREAM", "FILE_TRANSFER", "FILE_INGEST"];
const summary = {
  totalTasks: 15, successTasks: 3, failedTasks: 1, runningTasks: 8, stoppedTasks: 3,
  totalRecords: 260, totalRecordsUnit: "条", totalBytes: 100, totalBytesUnit: "B",
  definitionCount: 8, avgRecordDelay: 0,
};

function monitorErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

async function mockMetrics(page: Page, mixedScales = false) {
  const calls = new Set<string>();
  await page.route("**/api/v1/job/metrics/*?*", (route) => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname.split("/").at(-1);
    const date = "2026-11-27 14:00:00";
    const type = url.searchParams.get("taskType");
    const missingDate = "2026-11-27 13:00:00";
    const large = type === "BATCH" ? {
      recordsTrend: [{ date, value: 1.234, unit: "100M records" }],
      bytesTrend: [{ date, value: 2.34, unit: "GB" }],
      bytesSpeedTrend: [{ date: missingDate, value: null }, { date, value: 2_050_000 }],
    } : type === "STREAM" ? {
      recordsTrend: [{ date, value: 600, unit: "万" }], bytesTrend: [{ date, value: 120.5, unit: "MB" }],
      recordsSpeedTrend: [{ date, value: 10 }], bytesSpeedTrend: null,
    } : {};
    calls.add([endpoint, url.searchParams.get("timeRange"), type].join(":"));
    return route.fulfill({
      json: { code: 0, data: endpoint === "summary" ? summary : mixedScales ? large : {
        recordsTrend: [{ date, value: 100, unit: "条" }],
        bytesTrend: [{ date, value: 50, unit: "B" }],
        recordsSpeedTrend: [{ date, value: 10 }],
        bytesSpeedTrend: [{ date, value: 8 }],
      } },
    });
  });
  return calls;
}

async function expectChartTooltip(page: Page, chart: Locator, value: string) {
  const canvas = chart.locator("canvas");
  await canvas.scrollIntoViewIfNeeded();
  await expect.poll(async () => {
    const box = await canvas.boundingBox();
    if (!box) return false;
    for (const ratio of [0.27, 0.4, 0.55, 0.73, 0.9]) {
      await page.mouse.move(box.x + box.width * ratio, box.y + box.height / 2);
      if (await chart.getByText(value, { exact: false }).isVisible()) return true;
    }
    return false;
  }).toBe(true);
}

const desktopViewports = [{ width: 1440, height: 900 }, { width: 1280, height: 720 }];

for (const viewport of desktopViewports) {
  test(`data-source tabs and filters round-trip at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const errors = monitorErrors(page);
    const system = { id: "77", systemName: "验收业务系统", unitId: "8" };
    const row = { id: "101", name: "筛选验收源", scanStatus: "SUCCESS", dbType: "VASTBASE", status: "ENABLED", connStatus: "CONNECTED_SUCCESS" };
    const json = (data: unknown) => ({ json: { code: 0, data } });
    let releaseLookup!: () => void;
    const deferredLookup = new Promise<void>((resolve) => { releaseLookup = resolve; });
    await page.route("**/api/v1/business-systems/77", async (route) => {
      await deferredLookup;
      await route.fulfill(json(system));
    });
    await page.route("**/api/v1/business-systems/88", (route) => route.fulfill(json(null)));
    await page.route("**/api/v1/data-source-units/active", (route) => route.fulfill(json([
      { id: "8", unitName: "验收单位" }, { id: "9", unitName: "其他单位" },
    ])));
    await page.route("**/api/v1/business-systems/active?*", (route) => route.fulfill(json(
      new URL(route.request().url()).searchParams.get("unitId") === "8" ? [system] : [],
    )));
    const requests: Record<string, unknown>[] = [];
    await page.route("**/api/v1/data-source/page", (route) => {
      const params = route.request().postDataJSON();
      requests.push(params);
      const rows = params.name ? [] : [row];
      return route.fulfill(json({ bizData: rows, pagination: { pageNo: 1, pageSize: 20, total: rows.length } }));
    });
    await page.route("**/api/v1/data-source/101", (route) => route.fulfill(json(row)));

    const systemFilter = page.locator(".ant-select").filter({ has: page.getByRole("combobox", { name: "按业务系统筛选" }) });
    const unitFilter = page.locator(".ant-select").filter({ has: page.getByRole("combobox", { name: "按数据源单位筛选" }) });
    const option = (name: string) => page.locator(".ant-select-dropdown:visible").getByText(name, { exact: true });

    await page.goto("/iframe/data-source?businessSystemId=77&usage=SINK&marker=quick#filters");
    await expect(systemFilter.locator(".ant-select-selection-item")).toHaveText("正在读取业务系统");
    await expect.poll(() => requests.some((params) => params.sinkEnabled && params.businessSystemId === "77")).toBe(true);
    releaseLookup();
    await expect(systemFilter.locator(".ant-select-selection-item")).toHaveText("验收业务系统");
    await expect(unitFilter.locator(".ant-select-selection-item")).toHaveText("验收单位");

    await page.getByRole("tab", { name: /源端连接/ }).click();
    await expect(page).toHaveURL(/\/iframe\/data-source\/source-connection\?businessSystemId=77&marker=quick#filters$/);
    await expect.poll(() => requests.some((params) => params.sourceEnabled && params.businessSystemId === "77")).toBe(true);
    await page.getByRole("tab", { name: /目标端连接/ }).click();
    await expect(page).toHaveURL(/\/iframe\/data-source\/target-connection\?businessSystemId=77&marker=quick#filters$/);
    await expect(systemFilter.locator(".ant-select-selection-item")).toHaveText("验收业务系统");
    await systemFilter.hover();
    await systemFilter.locator(".ant-select-clear").click();
    await expect(page).toHaveURL(/\/target-connection\?marker=quick#filters$/);
    await expect(unitFilter.locator(".ant-select-selection-item")).toHaveText("验收单位");
    await expect.poll(() => requests.some((params) => params.unitId === "8" && !params.businessSystemId)).toBe(true);

    await systemFilter.click();
    await option("验收业务系统").click();
    await expect.poll(() => new URL(page.url()).searchParams.get("businessSystemId")).toBe("77");
    await unitFilter.click();
    await option("其他单位").click();
    await expect(page).toHaveURL(/\/target-connection\?marker=quick#filters$/);
    await expect.poll(() => requests.some((params) => params.unitId === "9" && !params.businessSystemId)).toBe(true);
    await page.getByRole("button", { name: "查看探查结果", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("returnTo")).toBe("/data-source/target-connection?marker=quick&unitId=9&view=card&category=ALL#filters");
    await page.getByRole("button", { name: "返回数据源" }).click();
    await expect(page).toHaveURL(/\/iframe\/data-source\/target-connection\?marker=quick&unitId=9&view=card&category=ALL#filters$/);
    await page.reload();
    await expect(systemFilter.locator(".ant-select-selection-item")).toHaveCount(0);

    await page.goto("/data-source/source-connection?businessSystemId=88&marker=quick");
    await expect(systemFilter.locator(".ant-select-selection-item")).toHaveText("所选业务系统");
    await page.getByRole("textbox", { name: "根据数据源名称搜索" }).fill("没有匹配的数据源");
    await page.getByRole("button", { name: "清除筛选" }).click();
    await expect(page).toHaveURL(/\/source-connection\?marker=quick$/);
    expect(errors).toEqual([]);
  });
}

for (const viewport of [...desktopViewports, { width: 1440, height: 768 }]) {
  test.describe(`${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test("dashboard shares the success-rate scope and applies the linked business system", async ({ page }) => {
      const errors = monitorErrors(page);
      const calls = await mockMetrics(page);
      const sourceTypes = [
        { key: "VASTBASE", count: 8 }, { key: "HTTP", count: 8 }, { key: "KINGBASE", count: 6 },
        { key: "MYSQL", count: 5 }, { key: "ZEONEDB", count: 3 },
      ].map((item) => ({ ...item, name: item.key }));
      const inventory = {
        unitCount: 2, businessSystemCount: 1, dataSourceCount: 30,
        databaseCount: 22, schemaCount: 35, tableCount: 101, columnCount: 2100,
        profiledDatabaseCount: 20, profiledTableCount: 98, knownRowCount: 1400, knownSizeInByte: 8000,
      };
      await page.route("**/api/v1/data-inventory/overview", (route) => route.fulfill({
        json: { code: 0, data: {
          summary: inventory, coverage: { ...inventory, tableCoveragePercent: 97 },
          sourceTypes, businessSystems: [{ key: "77", name: "验收业务系统", count: 30 }],
        } },
      }));
      await page.route("**/api/v1/business-systems/77", (route) => route.fulfill({
        json: { code: 0, data: { id: "77", systemName: "验收业务系统", unitId: "8" } },
      }));
      await page.route("**/api/v1/data-source-units/active", (route) => route.fulfill({
        json: { code: 0, data: [{ id: "8", unitName: "验收单位" }, { id: "9", unitName: "其他单位" }] },
      }));
      await page.route("**/api/v1/business-systems/active?*", (route) => route.fulfill({
        json: { code: 0, data: [{ id: "77", systemName: "验收业务系统", unitId: "8" }] },
      }));
      await page.route("**/api/v1/data-source/page", (route) => route.fulfill({
        json: { code: 0, data: { bizData: [{
          id: "101", name: "系统关联验收源", dbType: "MYSQL", status: "ENABLED", connStatus: "CONNECTED_SUCCESS",
          businessSystemId: "77", businessSystemName: "验收业务系统", sourceEnabled: true,
        }], pagination: { pageNo: 1, pageSize: 20, total: 1 } } },
      }));

      await page.goto("/bi");
      const dashboard = page.locator(".bi-dashboard");
      const rate = dashboard.locator(".quality-badge");
      await expect(rate.locator("b")).toHaveText("75%");
      await expect(dashboard.locator(".inspect-bar-label")).toHaveText(["成功", "运行中", "失败", "已停止"]);
      await expect(dashboard.getByText("源库统计行数（探查）").first()).toBeVisible();
      const engine = dashboard.locator(".agent-name");
      await expect(engine).toHaveText("数据引接引擎");
      const halo = dashboard.locator(".agent-halo");
      await expect(halo).toHaveAttribute("cx", "625");
      await expect(halo).toHaveCSS("transform-box", "fill-box");
      await expect(halo).toHaveCSS("transform-origin", "82px 82px");
      if (viewport.height === 900) {
        expect(await dashboard.locator(".dashboard-grid .panel").evaluateAll((panels) =>
          panels.every((panel) => panel.getBoundingClientRect().bottom <= window.innerHeight + 1),
        )).toBe(true);
        await expect(dashboard.locator(".report-note")).toBeInViewport({ ratio: 1 });
        await expect(dashboard.locator(".inspect-link")).toBeInViewport({ ratio: 1 });
        const labels = dashboard.locator(".source-node .node-copy b");
        await expect(labels).toHaveText(["关系型数据库", "API 服务"]);
        await expect(dashboard.locator(".source-node .node-state")).toHaveText(["22 个", "8 个"]);
        const sourceView = dashboard.getByRole("combobox", { name: "数据源视图" });
        await sourceView.selectOption("breakdown");
        const breakdown = dashboard.locator("#source-breakdown-panel");
        await expect(breakdown.locator(".breakdown-total")).toHaveText("22 个");
        await breakdown.getByRole("button", { name: "API 服务", exact: true }).click();
        await expect(breakdown.locator(".breakdown-total")).toHaveText("8 个");
        await expect(breakdown.locator(".donut-chart b")).toHaveText("26.67%");
        await sourceView.selectOption("overview");
        for (const label of [engine, ...(await labels.all())]) {
          expect(await label.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
        }
      } else {
        await expect(dashboard).toHaveCSS("overflow-y", "auto");
        const rail = dashboard.locator(".right-rail");
        const firstPanel = rail.getByRole("heading", { name: "任务执行统计" });
        if (viewport.width === 1440) await expect(firstPanel).toBeInViewport({ ratio: 1 });
        const box = (await dashboard.boundingBox())!;
        await page.mouse.move(box.x + box.width - 12, box.y + 65);
        await page.mouse.wheel(0, 1800);
        await expect.poll(() => dashboard.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
        if (viewport.width === 1280) await expect(firstPanel).toBeInViewport({ ratio: 1 });
        for (const name of ["引接任务类型", "数据资源探查情况"]) {
          await expect(rail.getByRole("heading", { name })).toBeInViewport({ ratio: 1 });
        }
        await expect(rail.locator(".inspect-link")).toBeInViewport({ ratio: 1 });
        await expect(rail.locator(".report-note")).toBeInViewport({ ratio: 1 });
        await page.mouse.wheel(0, -1800);
        await expect.poll(() => dashboard.evaluate((node) => node.scrollTop)).toBe(0);
      }

      await dashboard.locator(".task-node").filter({ hasText: "批量同步" }).hover();
      const detail = dashboard.locator(".topology-detail");
      await expect(detail.getByText("75%", { exact: true })).toBeVisible();
      await expect(detail.locator(".detail-route")).toHaveText("已结束成功率 = 成功 / (成功 + 失败)，不含运行中与手动停止");

      await dashboard.getByRole("group", { name: "全局统计时间范围" }).getByRole("button", { name: "一周" }).click();
      await expect.poll(() => [...calls].filter((key) => key.startsWith("summary:D7:")).length).toBe(4);
      await expect(dashboard.getByRole("link", { name: /运行效率分析/ }).last()).toHaveAttribute("href", "/metrics?timeRange=D7&taskType=ALL");
      await expect(dashboard.getByRole("link", { name: "查看", exact: true })).toHaveAttribute("href", "/data-exploration/results");

      const filtered = page.waitForRequest((request) => request.url().endsWith("/api/v1/data-source/page")
        && String(request.postDataJSON().businessSystemId) === "77");
      await dashboard.getByRole("link", { name: /验收业务系统/ }).click();
      await filtered;
      await expect(page).toHaveURL(/\/data-source\?businessSystemId=77$/);
      await expect(page.getByText("系统关联验收源")).toBeVisible();
      await expect(page.locator(".ant-select-selection-item").filter({ hasText: "验收单位" })).toBeVisible();
      await expect(page.locator(".ant-select-selection-item").filter({ hasText: "验收业务系统" })).toBeVisible();
      expect(errors).toEqual([]);
    });

    test("efficiency analysis aggregates all four task types for cards and trends", async ({ page }) => {
      const errors = monitorErrors(page);
      const calls = await mockMetrics(page, true);
      await page.goto("/metrics");
      const written = page.locator(".metrics-stat-card").filter({ hasText: "写入记录量" });
      await expect(written.locator(".metrics-stat-card__value")).toHaveText("260条");
      calls.clear();
      await page.locator(".ant-select").filter({ has: page.getByRole("combobox", { name: "任务类型" }) }).click();
      await page.locator(".ant-select-dropdown:visible").getByText("全部任务类型", { exact: true }).click();
      await expect(written.locator(".metrics-stat-card__value")).toHaveText("1,040条");
      await expect.poll(() => [...calls].map((call) => call.split(":")).map(([name, , type]) => `${name}:${type}`).sort())
        .toEqual(["charts", "summary"].flatMap((name) => taskTypes.map((type) => `${name}:${type}`)).sort());
      await expect(page.getByText("同步记录量趋势", { exact: true })).toBeVisible();
      const card = (title: string) => page.locator(".metrics-chart-card").filter({
        has: page.getByRole("heading", { name: title, exact: true }),
      });
      await expectChartTooltip(page, card("同步记录量趋势"), "1.29 亿条");
      await expectChartTooltip(page, card("同步数据量趋势"), "2.46 GB");
      await expectChartTooltip(page, card("数据处理速率"), "数据处理速率: —");
      await expect(page.getByText("摘要分析", { exact: true })).toHaveCount(0);
      await expect(page.getByText(/\brecords(?:\/s)?\b/)).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test("topology filters disconnected sources and tables and opens the named task", async ({ page }) => {
      const errors = monitorErrors(page);
      const sources = [
        { id: "101", name: "有关联源", dbType: "MYSQL" },
        { id: "102", name: "有关联目标", dbType: "POSTGRE_SQL" },
        { id: "103", name: "无关联源", dbType: "ZEONEDB", unitId: "8" },
      ];
      const table = (id: string, name: string, dataSourceId: string) => ({
        id, name, dataSourceId, type: "table", database: "fixture", schema: "public",
        fullyQualifiedName: `fixture.public.${name}`,
      });
      const origin = table("origin", "linked_orders", "101");
      const isolated = table("isolated", "isolated_orders", "101");
      const target = table("target", "orders_replica", "102");
      const standalone = table("standalone", "standalone_orders", "103");
      const task = { id: "42", kind: "BATCH", deleted: false };
      const taskView = { ...task, jobName: "订单同步到副本", lastJobStatus: "FINISHED", mode: "GUIDE_SINGLE" };
      const json = (data: unknown) => ({ json: { code: 0, data } });
      await page.route("**/api/v1/data-source/all", (route) => route.fulfill(json({
        bizData: sources.map((source) => ({ ...source, metadataSyncStatus: "READY" })),
      })));
      await page.route("**/api/v1/data-source-topology/lineage", (route) => route.fulfill(json({
        sources, assets: [origin, isolated, target, standalone],
        edges: [{ sourceId: origin.id, targetId: target.id, task }],
      })));
      await page.route("**/api/v1/data-exploration/databases?*", (route) => route.fulfill(json([
        { name: "fixture", fullyQualifiedName: "fixture" },
      ])));
      await page.route("**/api/v1/data-exploration/schemas?*", (route) => route.fulfill(json([
        { name: "public", fullyQualifiedName: "fixture.public" },
      ])));
      await page.route("**/api/v1/data-exploration/tables?*", (route) => {
        const records = new URL(route.request().url()).searchParams.get("dataSourceId") === "103"
          ? [standalone] : [origin, isolated];
        return route.fulfill(json({ records, total: records.length, pageNo: 1, pageSize: 20 }));
      });
      await page.route("**/api/v1/data-exploration/tables/isolated?*", (route) => route.fulfill(json({
        ...isolated, description: "独立表的说明", columns: [], tableConstraints: [],
      })));
      await page.route("**/api/v1/data-exploration/tables/target?*", (route) => route.fulfill(json({
        ...target, description: "副本", columns: [], tableConstraints: [],
      })));
      await page.route("**/api/v1/job/batch-definition/page", (route) => {
        const { id } = route.request().postDataJSON();
        const rows = String(id) === "42" ? [taskView] : [];
        return route.fulfill(json({ bizData: rows, pagination: { pageNo: 1, pageSize: 10, total: rows.length } }));
      });
      await page.route("**/api/v1/job/batch-definition/42", (route) => route.fulfill(json(taskView)));

      const toggle = page.getByRole("checkbox", { name: "仅显示有关联" });
      const overview = page.getByRole("region", { name: "数据源拓扑总览" });
      await page.goto("/sync/topology?unitId=8");
      await expect(overview.getByText("当前范围暂无关联，取消筛选可查看全部数据源")).toBeVisible();
      await overview.getByRole("button", { name: "显示全部" }).click();
      await expect(toggle).not.toBeChecked();
      await expect(overview.getByText("无关联源", { exact: true })).toBeVisible();
      await page.goto("/sync/topology");
      await expect(toggle).toBeChecked();
      const taxonomy = page.getByRole("navigation", { name: "拓扑类型导航" });
      const relational = taxonomy.getByRole("region", { name: "关系型数据库" });
      await relational.getByRole("button", { name: /PostgreSQL/ }).click();
      await expect(overview.getByText("有关联目标", { exact: true })).toBeVisible();
      await expect(overview.getByText("有关联源", { exact: true })).toHaveCount(0);
      await expect(overview.getByText("POSTGRE_SQL", { exact: true })).toHaveCount(0);
      await relational.getByRole("button", { name: /关系型数据库/ }).click();
      await expect(overview.getByText("有关联源", { exact: true })).toBeVisible();
      await taxonomy.getByRole("button", { name: /全部类型/ }).click();
      await overview.getByRole("textbox", { name: "搜索数据源" }).fill("不存在的数据源");
      await expect(overview.getByText("没有匹配的数据源")).toBeVisible();
      await expect(overview.getByRole("button", { name: "显示全部" })).toHaveCount(0);
      await overview.getByRole("textbox", { name: "搜索数据源" }).fill("无关联源");
      await expect(overview.getByText("当前范围暂无关联，取消筛选可查看全部数据源")).toBeVisible();
      await overview.getByRole("button", { name: "显示全部" }).click();
      await expect(toggle).not.toBeChecked();
      await expect(overview.getByText("无关联源", { exact: true })).toBeVisible();
      await overview.getByRole("textbox", { name: "搜索数据源" }).clear();
      await toggle.check();
      await expect(overview.getByText("有关联源", { exact: true })).toBeVisible();
      await expect(overview.getByText("无关联源", { exact: true })).toHaveCount(0);
      await toggle.uncheck();
      await expect(overview.getByText("无关联源", { exact: true })).toBeVisible();
      await toggle.check();
      await overview.getByText("有关联源", { exact: true }).click();

      const canvas = page.locator(".data-topology-canvas");
      await expect(canvas.getByText("linked_orders", { exact: true })).toBeVisible();
      await expect(canvas.getByText("isolated_orders", { exact: true })).toHaveCount(0);
      await expect(canvas.locator(".react-flow__attribution")).toHaveCount(0);
      const browser = page.getByRole("navigation", { name: "拓扑表目录" });
      await browser.getByRole("button", { name: /isolated_orders/ }).click();
      await expect(canvas.getByText("isolated_orders", { exact: true })).toBeVisible();
      const inspector = page.getByRole("complementary", { name: "节点详情" });
      await expect(inspector.getByRole("heading", { name: "isolated_orders" })).toBeVisible();
      await expect(inspector.getByText("独立表的说明")).toBeVisible();
      await expect(toggle).toBeChecked();
      await browser.getByRole("button", { name: "Schema 拓扑总览" }).click();
      await toggle.uncheck();
      await expect(canvas.getByText("isolated_orders", { exact: true })).toBeVisible();
      await toggle.check();
      await expect(canvas.getByText("isolated_orders", { exact: true })).toHaveCount(0);
      await expect(page.getByText("上游深度", { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "画布设置" }).click();
      await expect(page.getByText("上游深度", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "画布设置" }).click();

      const taskStatus = canvas.locator(".data-topology-task-status");
      await expect(taskStatus).toContainText("成功");
      await expect(canvas.locator('.react-flow__node-task')).toHaveAttribute("aria-label", /订单同步到副本.*成功/);
      await taskStatus.hover();
      await expect(page.getByRole("tooltip").filter({ hasText: "成功" })).toBeVisible();
      await canvas.getByText(taskView.jobName, { exact: true }).click();
      await page.getByRole("button", { name: /查看任务/ }).click();
      await expect(page).toHaveURL(/\/sync\/batch-link-up\?.*id=42(?:&|$)/);
      await expect(page.locator("#task-search-job-id")).toHaveValue("42");
      await expect(page.getByText(taskView.jobName, { exact: true }).first()).toBeVisible();
      await page.goBack();
      await expect(canvas.getByText("linked_orders", { exact: true })).toBeVisible();
      await expect(page).toHaveURL(/dataSourceId=101/);
      await page.goto("/sync/topology?dataSourceId=103");
      await expect(canvas.getByText("当前范围暂无关联，取消筛选可查看全部表")).toBeVisible();
      await canvas.getByRole("button", { name: "显示全部" }).click();
      await expect(toggle).not.toBeChecked();
      await expect(canvas.getByText("standalone_orders", { exact: true })).toBeVisible();
      await page.goto("/sync/topology?unitId=nonexistent");
      await expect(overview.getByText("当前范围暂无数据源")).toBeVisible();
      await expect(overview.getByRole("button", { name: "显示全部" })).toHaveCount(0);
      if (viewport.width === 1280) {
        await page.goto("/iframe/sync/topology?dataSourceId=101");
        await expect(canvas.getByText(taskView.jobName, { exact: true })).toBeVisible();
        await expect(canvas).toBeInViewport();
      }
      expect(errors).toEqual([]);
    });
  });
}
