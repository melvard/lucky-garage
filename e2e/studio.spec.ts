import { expect, test } from "./fixtures.js";

/**
 * M7 configuration studio in the real browser (platform page, worker +
 * IndexedDB): export → edit → import → save → activate, and activation
 * blocked for an invalid draft. Behind the external-request guard.
 */

const STUDIO = "http://localhost:4174/#studio";

test.beforeEach(async ({ page }) => {
  await page.goto(STUDIO);
  await expect(page.getByRole("heading", { name: "Configuration studio" })).toBeVisible();
});

test("export → edit → import → save → activate", async ({ page }) => {
  await page.getByRole("button", { name: "Import / export" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download JSON" }).click(),
  ]);
  const path = await download.path();
  const { readFile } = await import("node:fs/promises");
  const config = JSON.parse(await readFile(path, "utf8")) as {
    title: string;
    features: { freeSpins: { multiplier: number } };
  };
  config.title = "E2E import";
  config.features.freeSpins.multiplier = 3;

  await page.getByLabel("Configuration JSON").fill(JSON.stringify(config));
  await page.getByRole("button", { name: "Import text below" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Imported into the draft" }),
  ).toBeVisible();
  await expect(page.getByText("Draft has unsaved changes")).toBeVisible();

  await page.getByRole("button", { name: "Save version" }).click();
  await expect(page.getByText(/Saved as [0-9a-f]{12}/)).toBeVisible();
  const activate = page.getByRole("button", { name: "Activate" });
  await expect(activate).toBeEnabled();
  await activate.click();
  await expect(page.getByText(/Activated "E2E import"/)).toBeVisible();

  await page.getByRole("button", { name: "Versions", exact: true }).click();
  await expect(page.getByRole("row", { name: /E2E import/ })).toContainText("active");
});

test("an invalid draft can be neither saved nor activated", async ({ page }) => {
  await page.getByRole("button", { name: "Free spins", exact: true }).first().click();
  const award = page.getByLabel("Free spins for 3 scatters");
  await award.fill("");
  await award.press("Enter");
  await expect(
    page.getByText("3 scatters trigger free spins but no award is defined for 3.").first(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save version" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Activate" })).toBeDisabled();
});
