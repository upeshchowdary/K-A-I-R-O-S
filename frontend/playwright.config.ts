import { defineConfig, devices } from "@playwright/test";

const PORT = process.env.PORT ?? "3500";
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "../artifacts/frontend/test-results",
  reporter: [["line"], ["json", { outputFile: "../artifacts/frontend/e2e-results.json" }]],
  // the map needs WebGL, which a machine without a screen draws in software
  use: { baseURL: BASE_URL, trace: "retain-on-failure", launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } },
  webServer: { command: `pnpm exec next start --port ${PORT}`, url: BASE_URL, reuseExistingServer: true, timeout: 120_000 },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 } }, // a usual laptop: sharp screens ask for closer map photos
    { name: "mobile", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  ],
});
