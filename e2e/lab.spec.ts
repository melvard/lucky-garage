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
  await page.getByRole("button", { name: "Monte Carlo" }).click();
  await page.getByRole("button", { name: "10⁷" }).click();
  await page.evaluate(() => {
    const w = window as unknown as { maxLag: number };
    w.maxLag = 0;
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      w.maxLag = Math.max(w.maxLag, now - last - 20);
      last = now;
    }, 20);
  });
  await page.getByRole("button", { name: "Run 10,000,000 rounds" }).click();
  await expect(page.getByText(/^Done: 10,000,000 rounds/)).toBeVisible({ timeout: 120_000 });
  const maxLag = await page.evaluate(() => (window as unknown as { maxLag: number }).maxLag);
  expect(maxLag).toBeLessThan(100);
  await expect(page.getByText(/^z = /)).toBeVisible();
});
