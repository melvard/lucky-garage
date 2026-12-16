import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";

/**
 * M4 vertical slice: a full round in the real browser (worker + IndexedDB +
 * Pixi), refresh mid-round, and the 360 px layout. All runs are behind the
 * external-request guard in fixtures.ts.
 */

interface Snapshot {
  state: string;
  balance: string | null;
  roundState: string | null;
  roundId: string | null;
}

async function gameSnapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(async () => {
    const el = document.querySelector<
      HTMLElement & {
        ready: Promise<{
          snapshot: {
            state: string;
            balance: bigint | null;
            round: { state: string; id: string } | null;
          };
        } | null>;
      }
    >("lucky-garage-game");
    const game = await el?.ready;
    const s = game?.snapshot;
    return {
      state: s?.state ?? "none",
      balance: s?.balance?.toString() ?? null,
      roundState: s?.round?.state ?? null,
      roundId: s?.round?.id ?? null,
    };
  });
}

const spinButton = (page: Page) => page.getByRole("button", { name: /^Spin, bet/ });

test.beforeEach(async ({ page }) => {
  await page.goto("/?motion=reduced");
  await expect.poll(async () => (await gameSnapshot(page)).state, { timeout: 15_000 }).toBe("IDLE");
});

test("plays a round offline through the keyboard-accessible controls", async ({
  page,
  context,
}) => {
  const before = await gameSnapshot(page);
  await context.setOffline(true);
  await spinButton(page).focus();
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await gameSnapshot(page)).roundState, { timeout: 30_000 })
    .toBe("CLOSED");
  await expect.poll(async () => (await gameSnapshot(page)).state).toBe("IDLE");
  const after = await gameSnapshot(page);
  expect(after.roundId).not.toBeNull();
  expect(after.balance).not.toBe(before.balance);
  await expect(page.getByRole("status")).toContainText("Round over");
});

test("recovers an interrupted round after a page refresh", async ({ page }) => {
  // Freeze the presentation first, so the round cannot finish (and be
  // acknowledged) before the reload: with reduced motion it takes about a
  // second. The spin request still reaches the service and settles.
  await page.evaluate(async () => {
    const el = document.querySelector("lucky-garage-game") as HTMLElement & {
      ready: Promise<{ pause(): void } | null>;
    };
    (await el.ready)?.pause();
  });
  // The accessible Spin button is visually hidden under the canvas, so it is pressed, not clicked.
  await spinButton(page).press("Enter");
  await expect.poll(async () => (await gameSnapshot(page)).roundId).not.toBeNull();
  const { roundId, roundState } = await gameSnapshot(page);
  expect(roundState).toBe("SETTLED"); // not yet acknowledged (CLOSED)
  await page.reload(); // mid-presentation: the round is settled but not acknowledged
  await expect.poll(async () => (await gameSnapshot(page)).state, { timeout: 15_000 }).toBe("IDLE");
  const after = await gameSnapshot(page);
  expect(after.roundId).toBe(roundId);
  expect(after.roundState).toBe("CLOSED");
});

test("ignores spin input while a round is in progress", async ({ page }) => {
  await page.evaluate(async () => {
    const el = document.querySelector("lucky-garage-game") as HTMLElement & {
      ready: Promise<{ spin(): Promise<boolean> } | null>;
    };
    const game = await el.ready;
    const results = await Promise.all([game?.spin(), game?.spin(), game?.spin()]);
    (window as unknown as { results: unknown }).results = results;
  });
  const results = await page.evaluate(() => (window as unknown as { results: boolean[] }).results);
  expect(results.filter(Boolean)).toHaveLength(1);
});

test.describe("narrow portrait screen", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("is usable at 360 px wide", async ({ page }) => {
    const canvas = page.locator("lucky-garage-game canvas");
    const box = await canvas.boundingBox();
    expect(box?.width).toBeLessThanOrEqual(360);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
    // Spin through the accessible button (visually hidden under the canvas, so pressed, not clicked).
    await spinButton(page).press("Enter");
    await expect
      .poll(async () => (await gameSnapshot(page)).roundState, { timeout: 30_000 })
      .toBe("CLOSED");
  });
});
