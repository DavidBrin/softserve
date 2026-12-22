import { defineConfig, devices } from "@playwright/test";
const port = Number(process.env.PORT ?? 3400);
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  timeout: 60_000,
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: { command: `pnpm exec next build && pnpm exec next start --port ${port}`, port, reuseExistingServer: false, timeout: 120_000 },
});
