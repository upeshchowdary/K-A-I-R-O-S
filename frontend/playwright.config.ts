import { defineConfig, devices } from "@playwright/test";

const PORT = process.env.PORT ?? "3100";
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "../artifacts/frontend/test-results",
  reporter: [["line"], ["json", { outputFile: "../artifacts/frontend/e2e-results.json" }]],
  use: { baseURL: BASE_URL, trace: "retain-on-failure" },
  webServer: { command: `pnpm exec next start --port ${PORT}`, url: BASE_URL, reuseExistingServer: true, timeout: 120_000 },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  ],
});
