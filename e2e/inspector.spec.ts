import { expect, test } from "./fixtures.js";

/**
 * M9 architecture inspector in the real browser: every fault scenario is run
 * from the inspector against the live game (worker service, IndexedDB,
 * PixiJS view) and must pass, which includes the wallet and round
 * consistency check. Behind the external-request guard.
 */

test("every fault scenario ends in a consistent state", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("http://localhost:4174/#inspector");
  await expect(page.getByRole("heading", { name: "Architecture inspector" })).toBeVisible();
  const cards = page.locator(".lgi-scenario");
  await expect(cards).toHaveCount(9);
  for (let i = 0; i < 9; i += 1) {
    const card = cards.nth(i);
    const run = card.getByRole("button", { name: "Run" });
    await expect(run).toBeEnabled({ timeout: 30_000 });
    await run.click();
    await expect(card.locator(".lgs-badge")).toHaveText(/passed|failed/, { timeout: 60_000 });
    await expect(card.locator(".lgs-badge"), await card.innerText()).toHaveText("passed");
  }
  await page.getByRole("button", { name: "Wallet" }).click();
  await page.getByRole("button", { name: "Check consistency" }).click();
  await expect(page.getByText("✓ Consistent")).toBeVisible();
});
