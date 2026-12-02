import { displayBalance } from "@lucky-garage/client";
import type { ControllerSnapshot } from "@lucky-garage/client";
import { describe, expect, it } from "vitest";
import {
  BASE_SEED,
  FEATURE_SEED,
  IDBFactory,
  connectPage,
  fixedEntropy,
  startService,
} from "./harness.js";

/**
 * The balance shown while reels spin must never include the round's win:
 * every snapshot before AWAITING_ACK shows at most the pre-round balance
 * minus the stake.
 */
describe("balance display during a round", () => {
  it.each([
    ["base", BASE_SEED],
    ["feature", FEATURE_SEED],
  ] as const)("never reveals a %s round's win before the round end", async (_name, seed) => {
    const service = await startService({ factory: new IDBFactory(), entropy: fixedEntropy(seed) });
    const page = connectPage(service);
    const shown: [ControllerSnapshot["state"], bigint | null][] = [];
    page.controller.snapshots.subscribe((s) => shown.push([s.state, displayBalance(s)]));
    await page.controller.start();
    const start = page.controller.snapshot.balance ?? 0n;
    await page.controller.spin();
    const stake = page.controller.snapshot.round?.stake ?? 0n;
    const win = page.controller.snapshot.round?.win ?? 0n;
    expect(win).toBeGreaterThan(0n);
    const before = shown.filter(
      ([state]) => !["AWAITING_ACK", "IDLE", "CONNECTING", "LOADING_ASSETS"].includes(state),
    );
    expect(before.length).toBeGreaterThan(0);
    // Before the debit is confirmed the old balance shows; after it, balance minus stake. Never more.
    for (const [state, balance] of before) {
      expect(balance).toBe(state === "REQUESTING" ? start : start - stake);
    }
    expect(shown.at(-1)?.[1]).toBe(start - stake + win);
    page.close();
    service.store.close();
  });
});
