/**
 * End-to-end flows across the real boundary: GameController → ServiceClient →
 * PortTransport → MessageChannel → ServiceHost → GameService → IndexedDB
 * (fake-indexeddb). Only the renderer is replaced (RecordingPresenter).
 */
import { memoryTokenStore } from "@lucky-garage/client";
import type { TransportDiagnostic } from "@lucky-garage/client";
import type { ServiceEvent } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import {
  BASE_SEED,
  FEATURE_SEED,
  IDBFactory,
  RecordingPresenter,
  connectPage,
  expectedWin,
  fixedEntropy,
  startService,
} from "./harness.js";

async function expectBalanced(page: ReturnType<typeof connectPage>): Promise<bigint> {
  const sessionId = page.controller.snapshot.session?.id ?? "";
  const { entries, balance } = await page.client.ledger(sessionId, 500);
  let running = 0n;
  for (const e of entries) {
    running += e.amount;
    expect(e.balanceAfter).toBe(running);
  }
  expect(running).toBe(balance);
  expect(page.controller.snapshot.balance).toBe(balance);
  return balance;
}

describe("game flow across the service boundary", () => {
  it("plays a base round from IDLE back to IDLE", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(BASE_SEED),
    });
    const page = connectPage(service);
    await page.controller.start();
    expect(page.controller.machine.state).toBe("IDLE");
    expect(await page.controller.spin()).toBe(true);
    expect(page.controller.machine.state).toBe("IDLE");
    const round = page.controller.snapshot.round;
    expect(round?.state).toBe("CLOSED");
    expect(round?.winCoins).toBe(expectedWin(BASE_SEED));
    expect(page.presenter.log).toEqual(["load", "spin:base:0", `end:${expectedWin(BASE_SEED)}`]);
    expect(page.controller.machine.history.map((t) => t.to)).toEqual([
      "LOADING_ASSETS",
      "CONNECTING",
      "IDLE",
      "REQUESTING",
      "PRESENTING",
      "AWAITING_ACK",
      "IDLE",
    ]);
    const balance = await expectBalanced(page);
    expect(balance).toBe(100_000n - 100n + BigInt(expectedWin(BASE_SEED) * 5));
    page.close();
    service.store.close();
  });

  it("plays a feature round through intro, every free spin and outro", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(FEATURE_SEED),
    });
    const page = connectPage(service);
    await page.controller.start();
    await page.controller.spin();
    const round = page.controller.snapshot.round;
    const played = round?.feature?.played ?? 0;
    expect(played).toBeGreaterThan(0);
    expect(page.presenter.log).toEqual([
      "load",
      "spin:base:0",
      "intro",
      ...Array.from({ length: played }, (_, i) => `spin:free:${i + 1}`),
      "outro",
      `end:${expectedWin(FEATURE_SEED)}`,
    ]);
    expect(page.controller.machine.state).toBe("IDLE");
    await expectBalanced(page);
    page.close();
    service.store.close();
  });

  it("accepts spin input only in IDLE: a double click starts one round", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(BASE_SEED),
    });
    const page = connectPage(service);
    await page.controller.start();
    const [first, second] = await Promise.all([page.controller.spin(), page.controller.spin()]);
    expect([first, second]).toEqual([true, false]);
    const { rounds } = await page.client.history(page.controller.snapshot.session?.id ?? "");
    expect(rounds).toHaveLength(1);
    page.close();
    service.store.close();
  });

  it("recovers from a dropped response by retrying with the same key: one debit", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(BASE_SEED),
    });
    const page = connectPage(service, { timeoutMs: 50 });
    const diagnostics: TransportDiagnostic[] = [];
    page.transport.diagnostics.subscribe((d) => diagnostics.push(d));
    await page.controller.start();
    await page.client.injectFault({ kind: "drop-response", times: 1 });
    await page.controller.spin();
    expect(page.controller.machine.state).toBe("IDLE");
    expect(diagnostics.filter((d) => d.type === "timeout")).toHaveLength(1);
    const sessionId = page.controller.snapshot.session?.id ?? "";
    const { entries } = await page.client.ledger(sessionId);
    expect(entries.filter((e) => e.kind === "debit")).toHaveLength(1);
    await expectBalanced(page);
    page.close();
    service.store.close();
  });

  it("ignores a duplicated response", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(BASE_SEED),
    });
    const page = connectPage(service);
    const ignored: TransportDiagnostic[] = [];
    page.transport.diagnostics.subscribe((d) => {
      if (d.type === "ignored") ignored.push(d);
    });
    await page.controller.start();
    await page.client.injectFault({ kind: "duplicate-response", times: 1 });
    await page.controller.spin();
    expect(ignored).toHaveLength(1);
    expect(page.presenter.log.filter((l) => l.startsWith("spin:"))).toHaveLength(1);
    await expectBalanced(page);
    page.close();
    service.store.close();
  });

  it("treats a response delayed past the timeout like a lost one", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(BASE_SEED),
    });
    const page = connectPage(service, { timeoutMs: 40 });
    await page.controller.start();
    await page.client.injectFault({ kind: "delay-response", times: 1, delayMs: 120 });
    await page.controller.spin();
    expect(page.controller.machine.state).toBe("IDLE");
    const { entries } = await page.client.ledger(page.controller.snapshot.session?.id ?? "");
    expect(entries.filter((e) => e.kind === "debit")).toHaveLength(1);
    // Let the late original response arrive; it must be ignored.
    await new Promise((resolve) => setTimeout(resolve, 150));
    await expectBalanced(page);
    page.close();
    service.store.close();
  });

  it("retries a storage failure: rolled back once, then committed once", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(BASE_SEED),
    });
    const page = connectPage(service);
    await page.controller.start();
    await page.client.injectFault({ kind: "storage-failure", times: 1 });
    const retries: string[] = [];
    page.client.onRetry((e) => retries.push(e.error.code));
    await page.controller.spin();
    expect(retries).toEqual(["STORAGE_FAILURE"]);
    expect(page.controller.machine.state).toBe("IDLE");
    const { entries } = await page.client.ledger(page.controller.snapshot.session?.id ?? "");
    expect(entries.filter((e) => e.kind === "debit")).toHaveLength(1);
    page.close();
    service.store.close();
  });

  it("returns to IDLE with a message when the wallet rejects a debit", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(BASE_SEED),
    });
    const page = connectPage(service);
    await page.controller.start();
    await page.client.injectFault({ kind: "wallet-unavailable", times: 1 });
    await page.controller.spin();
    expect(page.controller.machine.state).toBe("IDLE");
    expect(page.controller.snapshot.lastError?.code).toBe("WALLET_UNAVAILABLE");
    expect(await expectBalanced(page)).toBe(100_000n);
    page.close();
    service.store.close();
  });

  it("enters a recoverable error after retries are exhausted, then retry() resumes", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(FEATURE_SEED),
    });
    const page = connectPage(service, { timeoutMs: 30 });
    await page.controller.start();
    let armed = false;
    page.presenter.onSpin = (spin) => {
      if (spin.mode === "base" && !armed) {
        armed = true;
        void page.client.injectFault({ kind: "drop-response", times: 3 });
      }
    };
    await page.controller.spin();
    expect(page.controller.machine.state).toBe("ERROR");
    expect(page.controller.machine.errorKind).toBe("recoverable");
    expect(page.controller.snapshot.lastError?.code).toBe("TIMEOUT");
    expect(await page.controller.retry()).toBe(true);
    expect(page.controller.machine.state).toBe("IDLE");
    expect(page.controller.snapshot.round?.winCoins).toBe(expectedWin(FEATURE_SEED));
    expect(page.presenter.log).toContain("intro:resumed");
    await expectBalanced(page);
    page.close();
    service.store.close();
  });

  it("survives a full page refresh mid-feature and completes the same outcome", async () => {
    const factory = new IDBFactory();
    const tokens = memoryTokenStore(); // stands in for localStorage
    const first = await startService({ factory, entropy: fixedEntropy(FEATURE_SEED) });
    const presenter = new RecordingPresenter();
    const pageA = connectPage(first, { tokens, presenter });
    await pageA.controller.start();
    let freeSpinsSeen = 0;
    presenter.onSpin = (spin) => {
      if (spin.mode === "free") {
        freeSpinsSeen += 1;
        // The page closes after the first free spin is shown; worker and DB connection die too.
        if (freeSpinsSeen === 1) {
          pageA.close();
          first.store.close();
        }
      }
    };
    await pageA.controller.spin();
    expect(freeSpinsSeen).toBe(1);

    const second = await startService({ factory, entropy: fixedEntropy(BASE_SEED) });
    const pageB = connectPage(second, { tokens });
    await pageB.controller.start();
    const states = pageB.controller.machine.history.map((t) => t.to);
    expect(states.slice(0, 5)).toEqual([
      "LOADING_ASSETS",
      "CONNECTING",
      "RECOVERING",
      "FEATURE_INTRO",
      "FEATURE_REQUESTING",
    ]);
    expect(pageB.controller.machine.state).toBe("IDLE");
    expect(pageB.presenter.log[1]).toBe("intro:resumed");
    const round = pageB.controller.snapshot.round;
    expect(round?.state).toBe("CLOSED");
    expect(round?.winCoins).toBe(expectedWin(FEATURE_SEED));
    await expectBalanced(pageB);
    pageB.close();
    second.store.close();
  });

  it("recovers a settled but unacknowledged round after refresh", async () => {
    const factory = new IDBFactory();
    const tokens = memoryTokenStore();
    const first = await startService({ factory, entropy: fixedEntropy(BASE_SEED) });
    const pageA = connectPage(first, { tokens });
    await pageA.controller.start();
    pageA.presenter.onSpin = () => {
      pageA.close();
      first.store.close();
    };
    await pageA.controller.spin();

    const second = await startService({ factory, entropy: fixedEntropy(BASE_SEED) });
    const pageB = connectPage(second, { tokens });
    await pageB.controller.start();
    expect(pageB.controller.machine.history.map((t) => t.to).slice(2, 4)).toEqual([
      "RECOVERING",
      "PRESENTING",
    ]);
    expect(pageB.controller.machine.state).toBe("IDLE");
    expect(pageB.controller.snapshot.round?.state).toBe("CLOSED");
    const { rounds } = await pageB.client.history(pageB.controller.snapshot.session?.id ?? "");
    expect(rounds).toHaveLength(1);
    pageB.close();
    second.store.close();
  });

  it("refuses fault injection in demo mode", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(BASE_SEED),
      allowFaults: false,
    });
    const page = connectPage(service);
    await page.controller.start();
    await expect(
      page.client.injectFault({ kind: "drop-response", times: 1 }),
    ).rejects.toMatchObject({
      code: "DEBUG_DISABLED",
    });
    page.close();
    service.store.close();
  });

  it("streams service events to the client for the inspector", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(BASE_SEED),
    });
    const page = connectPage(service);
    const events: ServiceEvent[] = [];
    page.transport.events.subscribe((e) => events.push(e));
    await page.controller.start();
    await page.controller.spin();
    const transitions = events.flatMap((e) => (e.type === "round.transition" ? [e.to] : []));
    expect(transitions).toEqual([
      "VALIDATED",
      "DEBIT_RECORDED",
      "OUTCOME_RECORDED",
      "SETTLED",
      "CLOSED",
    ]);
    expect(events.some((e) => e.type === "ledger.entry")).toBe(true);
    expect(events.filter((e) => e.type === "request.handled").length).toBeGreaterThanOrEqual(3);
    page.close();
    service.store.close();
  });

  it("isolates two embedded instances by database name", async () => {
    const factory = new IDBFactory();
    const a = await startService({ factory, dbName: "game-a", entropy: fixedEntropy(BASE_SEED) });
    const b = await startService({ factory, dbName: "game-b", entropy: fixedEntropy(BASE_SEED) });
    const pageA = connectPage(a);
    const pageB = connectPage(b);
    await pageA.controller.start();
    await pageB.controller.start();
    await pageA.controller.spin();
    const { rounds } = await pageB.client.history(pageB.controller.snapshot.session?.id ?? "");
    expect(rounds).toHaveLength(0);
    pageA.close();
    pageB.close();
    a.store.close();
    b.store.close();
  });
});
