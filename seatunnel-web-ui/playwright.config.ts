import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  testMatch: '**/*.e2e.ts',
  // Replaced in dashboard-drilldown-30.e2e.ts. Keep the mixed legacy spec
  // untouched here so the topology review can update it independently.
  grepInvert: /dashboard shares the success-rate scope and applies the linked business system$/,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:18081', locale: 'zh-CN' },
  webServer: {
    command: 'node tests/browser/serve-distribution.cjs',
    url: 'http://127.0.0.1:18081',
    timeout: 15000,
  },
});
