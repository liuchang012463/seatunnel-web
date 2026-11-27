import { expect, test, type Page } from "@playwright/test";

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

async function mockMetrics(page: Page) {
  const calls = new Set<string>();
  await page.route("**/api/v1/job/metrics/*?*", (route) => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname.split("/").at(-1);
    const date = "2026-11-27 14:00:00";
    calls.add([endpoint, url.searchParams.get("timeRange"), url.searchParams.get("taskType")].join(":"));
    return route.fulfill({
      json: { code: 0, data: endpoint === "summary" ? summary : {
        recordsTrend: [{ date, value: 100, unit: "条" }],
        bytesTrend: [{ date, value: 50, unit: "B" }],
        recordsSpeedTrend: [{ date, value: 10 }],
        bytesSpeedTrend: [{ date, value: 8 }],
      } },
    });
  });
  return calls;
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
  test.describe(`${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test("dashboard shares the success-rate scope and applies the linked business system", async ({ page }) => {
      const errors = monitorErrors(page);
      const calls = await mockMetrics(page);
      const sourceTypes = ["VASTBASE", "HTTP", "KINGBASE", "MYSQL"].map((key, index) => ({
        key, name: key, count: 9 - index,
      }));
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
      if (viewport.width === 1440) {
        expect(await dashboard.locator(".dashboard-grid .panel").evaluateAll((panels) =>
          panels.every((panel) => panel.getBoundingClientRect().bottom <= window.innerHeight + 1),
        )).toBe(true);
        await expect(dashboard.locator(".report-note")).toBeInViewport({ ratio: 1 });
        await expect(dashboard.locator(".inspect-link")).toBeInViewport({ ratio: 1 });
        const labels = dashboard.locator(".source-node .node-copy b");
        await expect(labels).toHaveText(["海量数据库", "接口服务", "人大金仓", "MySQL"]);
        for (const label of [engine, ...(await labels.all())]) {
          expect(await label.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
        }
      }

      await dashboard.locator(".task-node").filter({ hasText: "批量同步" }).hover();
      const detail = dashboard.locator(".topology-detail");
      await expect(detail.getByText("75%", { exact: true })).toBeVisible();
      await expect(detail.locator(".detail-route")).toHaveText("已结束成功率 = 成功 / (成功 + 失败)，不含运行中与手动停止");

      await dashboard.getByRole("group", { name: "全局统计时间范围" }).getByRole("button", { name: "一周" }).click();
      await expect.poll(() => [...calls].filter((key) => key.startsWith("summary:D7:")).length).toBe(4);
      await expect(dashboard.getByRole("link", { name: /运行效率分析/ }).last()).toHaveAttribute("href", "/metrics");
      await expect(dashboard.getByRole("link", { name: "查看", exact: true })).toHaveAttribute("href", "/data-exploration/results");

      const filtered = page.waitForRequest((request) => request.url().endsWith("/api/v1/data-source/page")
        && String(request.postDataJSON().businessSystemId) === "77");
      await dashboard.getByRole("link", { name: /验收业务系统/ }).click();
      await filtered;
      await expect(page).toHaveURL(/\/data-source\?businessSystemId=77$/);
      await expect(page.getByText("系统关联验收源")).toBeVisible();
      expect(errors).toEqual([]);
    });

    test("efficiency analysis aggregates all four task types for cards and trends", async ({ page }) => {
      const errors = monitorErrors(page);
      const calls = await mockMetrics(page);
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
      await expect(page.getByText("摘要分析", { exact: true })).toHaveCount(0);
      await expect(page.getByText(/\brecords(?:\/s)?\b/)).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test("topology filters disconnected sources and tables and opens the named task", async ({ page }) => {
      const errors = monitorErrors(page);
      const sources = [
        { id: "101", name: "有关联源", dbType: "MYSQL" },
        { id: "102", name: "有关联目标", dbType: "MYSQL" },
        { id: "103", name: "无关联源", dbType: "MYSQL" },
      ];
      const table = (id: string, name: string, dataSourceId: string) => ({
        id, name, dataSourceId, type: "table", database: "fixture", schema: "public",
        fullyQualifiedName: `fixture.public.${name}`,
      });
      const origin = table("origin", "linked_orders", "101");
      const isolated = table("isolated", "isolated_orders", "101");
      const target = table("target", "orders_replica", "102");
      const task = { id: "42", kind: "BATCH", deleted: false };
      const taskView = { ...task, jobName: "订单同步到副本", lastJobStatus: "FINISHED", mode: "GUIDE_SINGLE" };
      const json = (data: unknown) => ({ json: { code: 0, data } });
      await page.route("**/api/v1/data-source/all", (route) => route.fulfill(json({
        bizData: sources.map((source) => ({ ...source, metadataSyncStatus: "READY" })),
      })));
      await page.route("**/api/v1/data-source-topology/lineage", (route) => route.fulfill(json({
        sources, assets: [origin, isolated, target],
        edges: [{ sourceId: origin.id, targetId: target.id, task }],
      })));
      await page.route("**/api/v1/data-exploration/databases?*", (route) => route.fulfill(json([
        { name: "fixture", fullyQualifiedName: "fixture" },
      ])));
      await page.route("**/api/v1/data-exploration/schemas?*", (route) => route.fulfill(json([
        { name: "public", fullyQualifiedName: "fixture.public" },
      ])));
      await page.route("**/api/v1/data-exploration/tables?*", (route) => route.fulfill(json({
        records: [origin, isolated], total: 2, pageNo: 1, pageSize: 20,
      })));
      await page.route("**/api/v1/data-exploration/tables/target?*", (route) => route.fulfill(json({
        ...target, description: "副本", columns: [],
      })));
      await page.route("**/api/v1/job/batch-definition/page", (route) => {
        const { id } = route.request().postDataJSON();
        return route.fulfill(json({ bizData: String(id) === "42" ? [taskView] : [] }));
      });
      await page.route("**/api/v1/job/batch-definition/42", (route) => route.fulfill(json(taskView)));

      await page.goto("/sync/topology");
      const toggle = page.getByRole("checkbox", { name: "仅显示有关联" });
      await expect(toggle).toBeChecked();
      const overview = page.getByRole("region", { name: "数据源拓扑总览" });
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
      await taskStatus.hover();
      await expect(page.getByRole("tooltip").filter({ hasText: "成功" })).toBeVisible();
      await canvas.getByText(taskView.jobName, { exact: true }).click();
      await page.getByRole("button", { name: /查看任务/ }).click();
      await expect(page).toHaveURL(/\/sync\/batch-link-up\/42\/detail\?view=definition$/);
      await expect(page.getByText("批量任务定义", { exact: true })).toBeVisible();
      await expect(page.getByText(taskView.jobName, { exact: true })).toBeVisible();
      if (viewport.width === 1280) {
        await page.goto("/iframe/sync/topology?dataSourceId=101");
        await expect(canvas.getByText(taskView.jobName, { exact: true })).toBeVisible();
        await expect(canvas).toBeInViewport();
      }
      expect(errors).toEqual([]);
    });
  });
}
