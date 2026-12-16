import { expect, test } from "./fixtures.js";

/**
 * M8 mathematical laboratory in the real browser (platform page, worker
 * pool): the exact run reproduces the committed report, a Monte Carlo run
 * keeps the page responsive, and the report downloads. Behind the
 * external-request guard.
 */

const LAB = "http://localhost:4174/#lab";

test.beforeEach(async ({ page }) => {
  await page.goto(LAB);
  await expect(page.getByRole("heading", { name: "Mathematical laboratory" })).toBeVisible();
});

test("exact run equals the committed report and exports it", async ({ page }) => {
  await page.getByRole("button", { name: "Run exact enumeration" }).click();
  await expect(page.getByText(/^Done in/)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText("enumeration RTP equals the analytic RTP exactly")).toBeVisible();
  await expect(page.locator(".lgl-tile").filter({ hasText: "RTP" }).first()).toContainText(
    "96.168%",
  );
  await expect(page.locator(".lgl-tile").filter({ hasText: "Hit frequency" })).toContainText(
    "31.56%",
  );
  await page.getByRole("button", { name: "Report" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download JSON" }).click(),
  ]);
  const { readFile } = await import("node:fs/promises");
  const report = JSON.parse(await readFile(await download.path(), "utf8")) as {
    round: { rtp: { exact: string } };
  };
  const committed = JSON.parse(
    await readFile(
      new URL("../docs/reports/lucky-garage.canonical-v1.json", import.meta.url),
      "utf8",
    ),
  ) as { round: { rtp: { exact: string } } };
  expect(report.round.rtp.exact).toBe(committed.round.rtp.exact);
});

test("Monte Carlo keeps the main thread responsive", async ({ page }) => {
  // Ten million simulated rounds on every push is too much CI compute for what
  // it checks; this runs locally (pnpm test:e2e) and is skipped on CI.
  test.skip(Boolean(process.env["CI"]), "heavy: run locally");
  await page.getByRole("button", { name: "Monte Carlo" }).click();
  await page.getByRole("button", { name: "10⁷" }).click();
  // Responsiveness is measured as main-thread work: the browser reports every
  // task that blocks the page for 50 ms or more ("long tasks"). A timer's
  // delay is recorded too, but only reported: on a small CI runner the Lab's
  // workers take most of the CPU, so a timer can wait for a core while the
  // main thread itself is idle.
  await page.evaluate(() => {
    const w = window as unknown as { longest: number; maxLag: number; lastLongTask: number };
    w.longest = 0;
    w.maxLag = 0;
    w.lastLongTask = performance.now();
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        w.longest = Math.max(w.longest, entry.duration);
        w.lastLongTask = Math.max(w.lastLongTask, entry.startTime + entry.duration);
      }
    }).observe({ type: "longtask", buffered: true });
  });
  // The page also starts the game behind the Lab: Sparky's Rive file is
  // downloaded, parsed and drawn once, which is page-load work, not Monte
  // Carlo work. Wait until the file has arrived and the page has then been
  // quiet for a second (no long task).
  await page.waitForFunction(
    () => {
      const riv = performance
        .getEntriesByType("resource")
        .find((entry) => entry.name.endsWith(".riv")) as PerformanceResourceTiming | undefined;
      if (riv === undefined || riv.responseEnd === 0) return false;
      const { lastLongTask } = window as unknown as { lastLongTask: number };
      return performance.now() - Math.max(lastLongTask, riv.responseEnd) > 1000;
    },
    undefined,
    { timeout: 30_000, polling: 100 },
  );
  await page.evaluate(() => {
    const w = window as unknown as { longest: number; maxLag: number };
    w.longest = 0;
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      w.maxLag = Math.max(w.maxLag, now - last - 20);
      last = now;
    }, 20);
  });
  await page.getByRole("button", { name: "Run 10,000,000 rounds" }).click();
  await expect(page.getByText(/^Done: 10,000,000 rounds/)).toBeVisible({ timeout: 120_000 });
  const { longest, maxLag } = await page.evaluate(() => {
    const w = window as unknown as { longest: number; maxLag: number };
    return { longest: w.longest, maxLag: w.maxLag };
  });
  test.info().annotations.push({
    type: "main thread",
    description: `longest task ${Math.round(longest)} ms, largest timer delay ${Math.round(maxLag)} ms`,
  });
  expect(longest).toBeLessThan(100);
  await expect(page.getByText(/^z = /)).toBeVisible();
});
