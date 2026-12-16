import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
/** Platform page (game + studio), used by e2e/studio.spec.ts. */
export const PLATFORM_PORT = 4174;
/** Portfolio example (both embeds, offline cache), used by e2e/portfolio.spec.ts. */
export const PORTFOLIO_PORT = 8080;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env["CI"]),
  retries: process.env["CI"] ? 1 : 0,
  // One test at a time on CI: the shared 4-core runner draws WebGL in software, and parallel browsers
  // starve the main thread that the responsiveness test measures.
  ...(process.env["CI"] ? { workers: 1 } : {}),
  reporter: process.env["CI"] ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: "pnpm --filter @lucky-garage/game build && pnpm --filter @lucky-garage/game preview",
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env["CI"],
      timeout: 120_000,
    },
    {
      command:
        "pnpm --filter @lucky-garage/platform build && pnpm --filter @lucky-garage/platform preview",
      url: `http://localhost:${PLATFORM_PORT}`,
      reuseExistingServer: !process.env["CI"],
      timeout: 120_000,
    },
    {
      command: `pnpm build:portfolio && node scripts/serve.mjs --port ${String(PORTFOLIO_PORT)} --isolate`,
      url: `http://localhost:${String(PORTFOLIO_PORT)}`,
      reuseExistingServer: !process.env["CI"],
      timeout: 120_000,
    },
  ],
});
