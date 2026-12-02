/**
 * Bounded autoplay across the real service boundary. Each autoplay round is
 * an ordinary round (one debit, one outcome); the run stops by itself after
 * a feature, a rejected bet, an error, or when its count is used up.
 */
import { MAX_AUTOPLAY } from "@lucky-garage/client";
import { describe, expect, it } from "vitest";
import {
  BASE_SEED,
  FEATURE_SEED,
  IDBFactory,
  connectPage,
  fixedEntropy,
  startService,
} from "./harness.js";

async function setup(...seeds: Parameters<typeof fixedEntropy>) {
  const service = await startService({
    factory: new IDBFactory(),
    entropy: fixedEntropy(...seeds),
  });
  const page = connectPage(service);
  await page.controller.start();
  const rounds = async () =>
    (await page.client.history(page.controller.snapshot.session?.id ?? "")).rounds;
  const done = () => {
    page.close();
    service.store.close();
  };
  return { page, rounds, done };
}

describe("autoplay", () => {
  it("plays exactly the requested number of rounds, then stops", async () => {
    const { page, rounds, done } = await setup(BASE_SEED);
    expect(await page.controller.startAutoplay(3)).toBe("completed");
    expect(page.controller.snapshot.autoplay).toEqual({
      total: 3,
      played: 3,
      active: false,
      stopReason: "completed",
    });
    expect(await rounds()).toHaveLength(3);
    expect(page.controller.machine.state).toBe("IDLE");
    done();
  });

  it("stops after a round that played the free-spins feature", async () => {
    const { page, rounds, done } = await setup(BASE_SEED, FEATURE_SEED, BASE_SEED);
    expect(await page.controller.startAutoplay(10)).toBe("feature");
    expect(page.controller.snapshot.autoplay?.played).toBe(2);
    expect(await rounds()).toHaveLength(2);
    done();
  });

  it("stops when a bet is rejected, without retrying it", async () => {
    const { page, rounds, done } = await setup(BASE_SEED);
    await page.client.injectFault({ kind: "wallet-unavailable", times: 1 });
    expect(await page.controller.startAutoplay(5)).toBe("rejected");
    expect(page.controller.snapshot.autoplay?.played).toBe(1);
    expect(page.controller.snapshot.lastError?.code).toBe("WALLET_UNAVAILABLE");
    // The service records the refused bet as a REJECTED round: no debit, no outcome.
    expect((await rounds()).map((r) => r.state)).toEqual(["REJECTED"]);
    done();
  });

  it("stops at the player's request after the current round finishes", async () => {
    const { page, rounds, done } = await setup(BASE_SEED);
    const unsubscribe = page.controller.snapshots.subscribe((s) => {
      if (s.state === "PRESENTING") page.controller.stopAutoplay();
    });
    expect(await page.controller.startAutoplay(10)).toBe("player");
    unsubscribe();
    expect(await rounds()).toHaveLength(1);
    expect((await rounds())[0]?.state).toBe("CLOSED");
    done();
  });

  it("refuses counts outside 1…50 and manual spins while running", async () => {
    const { page, done } = await setup(BASE_SEED);
    expect(MAX_AUTOPLAY).toBe(50);
    for (const n of [0, -1, 2.5, MAX_AUTOPLAY + 1])
      expect(await page.controller.startAutoplay(n)).toBeNull();
    const run = page.controller.startAutoplay(2);
    expect(await page.controller.spin()).toBe(false);
    expect(await page.controller.startAutoplay(2)).toBeNull();
    expect(await run).toBe("completed");
    done();
  });
});
