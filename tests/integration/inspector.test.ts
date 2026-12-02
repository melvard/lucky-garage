/**
 * M9: every inspector fault scenario, run through the real boundary
 * (controller → client → transport → MessageChannel → service host →
 * service → IndexedDB). A "page refresh" closes the page and the service and
 * starts both again on the same database and resume token. Each scenario
 * must meet its own expectations and leave wallet and rounds consistent.
 */
import { RequestDuplicator, memoryTokenStore } from "@lucky-garage/client";
import type { ControllerSnapshot, TraceEntry } from "@lucky-garage/client";
import type { RoundView, SpinRecord } from "@lucky-garage/domain";
import { SCENARIOS, checkTarget, runScenario } from "@lucky-garage/tools";
import type { InspectorService, InspectorTarget } from "@lucky-garage/tools";
import { afterEach, describe, expect, it } from "vitest";
import {
  BASE_SEED,
  IDBFactory,
  RecordingPresenter,
  connectPage,
  fixedEntropy,
  startService,
} from "./harness.js";
import type { ServiceSide } from "./harness.js";

const TIMEOUT_MS = 300;

/** Presents each spin over a few milliseconds, so a refresh can land mid-round. */
class SlowPresenter extends RecordingPresenter {
  override presentSpin(spin: SpinRecord, round: RoundView): Promise<void> {
    return super.presentSpin(spin, round).then(() => new Promise((r) => setTimeout(r, 40)));
  }
}

class TestTarget implements InspectorTarget {
  private readonly factory = new IDBFactory();
  private readonly tokens = memoryTokenStore();
  private side: ServiceSide | null = null;
  private page: ReturnType<typeof connectPage> | null = null;
  private duplicator: RequestDuplicator | null = null;
  private readonly stateListeners = new Set<(s: ControllerSnapshot) => void>();
  private readonly traceListeners = new Set<(e: TraceEntry) => void>();
  readonly requestTimeoutMs = TIMEOUT_MS;
  restarts = 0;

  async boot(): Promise<void> {
    this.side = await startService({ factory: this.factory, entropy: fixedEntropy(BASE_SEED) });
    const page = connectPage(this.side, {
      tokens: this.tokens,
      timeoutMs: TIMEOUT_MS,
      presenter: new SlowPresenter(),
      wrapPort: (port) => (this.duplicator = new RequestDuplicator(port)),
    });
    this.page = page;
    const trace = (e: TraceEntry) => {
      for (const l of this.traceListeners) l(e);
    };
    page.controller.snapshots.subscribe((s) => {
      for (const l of this.stateListeners) l(s);
    });
    page.controller.machine.transitions.subscribe((transition) => {
      trace({ source: "client", at: Date.now(), transition });
    });
    page.transport.diagnostics.subscribe((diagnostic) => {
      trace({ source: "transport", at: Date.now(), diagnostic });
    });
    page.transport.events.subscribe((event) => {
      trace({ source: "service", at: Date.now(), event });
    });
    await page.controller.start();
  }

  private get current() {
    if (this.page === null) throw new Error("not booted");
    return this.page;
  }

  get snapshot(): ControllerSnapshot {
    return this.current.controller.snapshot;
  }

  get service(): InspectorService {
    return this.current.client;
  }

  onState(listener: (s: ControllerSnapshot) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  onTrace(listener: (e: TraceEntry) => void): () => void {
    this.traceListeners.add(listener);
    return () => this.traceListeners.delete(listener);
  }

  spin(): Promise<boolean> {
    return this.current.controller.spin();
  }

  duplicateNextRequest(): void {
    this.duplicator?.arm(["round.play"]);
  }

  async restart(): Promise<void> {
    this.restarts += 1;
    this.close();
    await this.boot();
  }

  close(): void {
    this.page?.close();
    this.side?.store.close();
    this.page = null;
  }
}

let target: TestTarget | null = null;
afterEach(() => {
  target?.close();
  target = null;
});

describe("inspector fault scenarios", () => {
  it.each(SCENARIOS.map((s) => [s.id, s] as const))(
    "%s ends consistent",
    async (_id, scenario) => {
      target = new TestTarget();
      await target.boot();
      // A normal round first, so the history is not empty.
      await target.spin();
      const result = await runScenario(target, scenario);
      expect(result.error, result.steps.join("\n")).toBeNull();
      expect(
        result.expectations.filter((e) => !e.ok),
        result.steps.join("\n"),
      ).toEqual([]);
      expect(result.consistency?.checks.filter((c) => !c.ok)).toEqual([]);
      expect(result.ok).toBe(true);
      if (scenario.id === "refresh-mid-round" || scenario.id === "session-restore")
        expect(target.restarts).toBe(1);
      // Nothing stays armed for normal play.
      const status = await target.service.clearFaults();
      expect(status.pending).toEqual([]);
    },
    20_000,
  );

  it("refuses to start unless the game is idle", async () => {
    target = new TestTarget();
    await target.boot();
    void target.spin();
    const scenario = SCENARIOS[0];
    if (scenario === undefined) throw new Error("no scenarios");
    const result = await runScenario(target, scenario);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/must be idle/);
  });

  it("a plain session is consistent and the check sees the client", async () => {
    target = new TestTarget();
    await target.boot();
    for (let i = 0; i < 3; i += 1) await target.spin();
    const report = await checkTarget(target);
    expect(report.ok).toBe(true);
    expect(report.checks.map((c) => c.id)).toEqual([
      "ledger-chain",
      "ledger-balance",
      "round-ledger",
      "single-open-round",
      "client-agrees",
    ]);
  });
});
