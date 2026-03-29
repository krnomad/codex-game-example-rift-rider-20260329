import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  retries: 0,
  timeout: 30000,
  use: {
    baseURL: "http://127.0.0.1:4356",
    headless: true,
    trace: "retain-on-failure",
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: "node scripts/serve.mjs 4356",
    url: "http://127.0.0.1:4356",
    reuseExistingServer: !process.env.CI,
    timeout: 15000,
  },
});
