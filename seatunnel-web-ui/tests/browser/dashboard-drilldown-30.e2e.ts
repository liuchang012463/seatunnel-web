import { expect, test, type Page } from "@playwright/test";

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
      json: { code: 0, data: endpoint === "summary" ? { ...summary, totalTasks: summary.totalTasks * (url.searchParams.get("timeRange") === "D30" ? 3 : 1) } : mixedScales ? large : {
        recordsTrend: [{ date, value: 100, unit: "条" }],
        bytesTrend: [{ date, value: 50, unit: "B" }],
        recordsSpeedTrend: [{ date, value: 10 }],
        bytesSpeedTrend: [{ date, value: 8 }],
      } },
    });
  });
  return calls;
}

// Preserve the legacy layout checkpoints while testing the new drilldown contract.
const dashboardViewports = [
  { width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 1440, height: 768 },
];

for (const viewport of dashboardViewports) {
  test.describe(`${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test("dashboard restores animated paths and isolates the two statistic filters", async ({ page }) => {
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
        const labels = dashboard.locator(".source-node .node-copy b");
        await expect(labels).toHaveText(["关系型数据库", "API 服务"]);
        await expect(dashboard.locator(".source-node .node-state")).toHaveText(["22 个", "8 个"]);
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
        await expect(rail.locator(".report-note")).toBeInViewport({ ratio: 1 });
        await page.mouse.wheel(0, -1800);
        await expect.poll(() => dashboard.evaluate((node) => node.scrollTop)).toBe(0);
      }

      await dashboard.locator(".task-node").filter({ hasText: "批量同步" }).hover();
      const detail = dashboard.locator(".topology-detail");
      await expect(detail.getByText("75%", { exact: true })).toBeVisible();
      await expect(detail.locator(".detail-route")).toHaveText("已结束成功率 = 成功 / (成功 + 失败)，不含运行中与手动停止");

      const topology = dashboard.locator(".topology-panel");
      const live = dashboard.locator(".live-panel");
      const executionRange = dashboard.getByRole("combobox", { name: "任务执行统计时间范围" });
      const trendRange = dashboard.getByRole("group", { name: "数据量趋势时间范围" });
      const taskCount = dashboard.locator(".inspect-summary strong");
      const liveCounts = live.locator(".live-task-rate");
      await expect(topology.locator("select")).toHaveCount(0);
      await expect(live.locator("select")).toHaveCount(0);
      await expect(dashboard.locator('a[href*="/metrics"]')).toHaveCount(0);
      await expect(taskCount).toHaveText("60");
      await expect(liveCounts).toHaveText(Array(4).fill("15 项"));

      await trendRange.getByRole("button", { name: "一个月" }).click();
      await expect.poll(() => [...calls].filter((key) => key.startsWith("summary:D30:")).length).toBe(4);
      await expect(dashboard.locator(".trend-toolbar .data-label")).toHaveText("近一个月数据量");
      await expect(executionRange).toHaveValue("H24");
      await expect(taskCount).toHaveText("60");
      await expect(liveCounts).toHaveText(Array(4).fill("15 项"));

      await executionRange.selectOption("D30");
      await expect(taskCount).toHaveText("180");
      await expect(liveCounts).toHaveText(Array(4).fill("15 项"));
      await expect(trendRange.getByRole("button", { name: "一个月" })).toHaveAttribute("aria-pressed", "true");
      const task = topology.getByRole("button", { name: "批量同步" });
      await task.click();
      await expect(detail.locator(".detail-topline")).toContainText("近一天");
      await expect(topology.locator(".task-node")).toHaveCount(4);
      await task.press("Escape");
      await expect(detail).toHaveCount(0);

      // Assert the rendered dashes, not particle positions or the animated engine halo.
      const lines = topology.locator(".edge-flow");
      // Two data-source categories, four task types and six resource summaries.
      await expect(lines).toHaveCount(12);
      const readOffsets = () => lines.evaluateAll((paths) => paths.map((path) =>
        Number.parseFloat(getComputedStyle(path).strokeDashoffset)));
      const before = await readOffsets();
      await expect.poll(async () =>
        (await readOffsets()).every((offset, index) => Math.abs(offset - before[index]) > 1),
      ).toBe(true);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(lines.first()).toHaveCSS("animation-name", "none");
      await expect(lines.first()).toBeVisible();
      await page.emulateMedia({ reducedMotion: "no-preference" });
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

  });
}

test("the sidebar still opens efficiency analysis without a dashboard filter", async ({ page }) => {
  await mockMetrics(page);
  await page.goto("/bi");
  const dashboard = page.locator(".bi-dashboard");
  await dashboard.getByRole("combobox", { name: "任务执行统计时间范围" }).selectOption("D7");
  await expect(dashboard.getByRole("link", { name: "运行效率分析" })).toHaveCount(0);
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "运行效率分析" }).click();
  await expect(page).toHaveURL(/\/metrics$/);
});
