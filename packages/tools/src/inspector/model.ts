import type { ControllerSnapshot, TraceEntry } from "@lucky-garage/client";
import { ServiceError } from "@lucky-garage/domain";
import type {
  ConfigVersionSummary,
  FaultKind,
  FaultSpec,
  FaultStatus,
  LedgerEntry,
  Minor,
  RoundView,
} from "@lucky-garage/domain";
import type { ConsistencyReport } from "./consistency.js";
import { InspectorLog } from "./log.js";
import { SCENARIOS, checkTarget, runScenario } from "./scenarios.js";
import type { ScenarioResult } from "./scenarios.js";
import type { DrawCallStats, FrameCaptureData, InspectorTarget } from "./target.js";

/**
 * Headless architecture inspector. Observes the game through its trace
 * (client transitions, transport diagnostics, service events) and reads the
 * service's records (ledger, history, configurations) after changes. It acts
 * only through debug requests (faults, void) and the scenario runner; normal
 * play never depends on it.
 */

export interface InspectorState {
  readonly snapshot: ControllerSnapshot;
  /** Increments whenever the log changed (the log itself is mutable). */
  readonly logVersion: number;
  readonly ledger: { readonly entries: readonly LedgerEntry[]; readonly balance: Minor } | null;
  readonly history: readonly RoundView[] | null;
  readonly configs: {
    readonly versions: readonly ConfigVersionSummary[];
    readonly activeHash: string;
  } | null;
  readonly faults: FaultStatus;
  readonly consistency: { readonly report: ConsistencyReport; readonly at: number } | null;
  readonly scenario: {
    readonly running: string | null;
    readonly steps: readonly string[];
    readonly results: Readonly<Record<string, ScenarioResult>>;
  };
  readonly message: { readonly kind: "info" | "error"; readonly text: string } | null;
  readonly busy: boolean;
}

export interface InspectorModelOptions {
  readonly target: InspectorTarget;
  /** Batches notifications (default: 100 ms timer). Returns a cancel function. */
  readonly schedule?: (run: () => void) => () => void;
  readonly now?: () => number;
  readonly log?: InspectorLog;
}

const defaultSchedule = (run: () => void): (() => void) => {
  const id = setTimeout(run, 100);
  return () => {
    clearTimeout(id);
  };
};

const describe = (error: unknown): string =>
  error instanceof ServiceError
    ? `${error.code}: ${error.message}`
    : error instanceof Error
      ? error.message
      : String(error);

/** Service events after which the records are re-read. */
const REFRESH_ON = new Set(["ledger.entry", "config.activated"]);
const TERMINAL = new Set(["CLOSED", "REJECTED", "VOIDED", "SETTLED", "FEATURE_ACTIVE"]);

export class InspectorModel {
  readonly log: InspectorLog;
  private current: InspectorState;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribe: (() => void)[] = [];
  private readonly schedule: (run: () => void) => () => void;
  private readonly now: () => number;
  private pendingNotify: (() => void) | null = null;
  private pendingRefresh: (() => void) | null = null;
  private disposed = false;

  constructor(private readonly options: InspectorModelOptions) {
    this.log = options.log ?? new InspectorLog();
    this.schedule = options.schedule ?? defaultSchedule;
    this.now = options.now ?? (() => Date.now());
    this.current = {
      snapshot: options.target.snapshot,
      logVersion: 0,
      ledger: null,
      history: null,
      configs: null,
      faults: { enabled: true, pending: [] },
      consistency: null,
      scenario: { running: null, steps: [], results: {} },
      message: null,
      busy: false,
    };
    const t = options.target;
    this.unsubscribe.push(
      t.onTrace((entry) => {
        this.onTrace(entry);
      }),
      t.onState((snapshot) => {
        this.patch({ snapshot }, false);
      }),
    );
  }

  get state(): InspectorState {
    return this.current;
  }

  get scenarios() {
    return SCENARIOS;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const u of this.unsubscribe.splice(0)) u();
    this.pendingNotify?.();
    this.pendingRefresh?.();
    this.listeners.clear();
  }

  /** Re-reads ledger, history and configurations from the service. */
  async refresh(): Promise<void> {
    const t = this.options.target;
    const sessionId = t.snapshot.session?.id;
    try {
      const [configs, ledger, history] = await Promise.all([
        t.service.configList(),
        sessionId === undefined ? Promise.resolve(null) : t.service.ledger(sessionId, 200),
        sessionId === undefined ? Promise.resolve(null) : t.service.history(sessionId, 50),
      ]);
      this.patch({
        configs,
        ledger: ledger === null ? null : { entries: ledger.entries, balance: ledger.balance },
        history: history?.rounds ?? null,
      });
    } catch (error) {
      // The game may be restarting; the next event triggers another refresh.
      this.patch({
        message: { kind: "error", text: `Could not read records: ${describe(error)}` },
      });
    }
  }

  async armFault(spec: FaultSpec): Promise<void> {
    await this.act(async () => {
      const faults = await this.options.target.service.injectFault(spec);
      this.patch({
        faults,
        message: { kind: "info", text: `Armed ${spec.kind} ×${String(spec.times)}` },
      });
    });
  }

  async clearFaults(): Promise<void> {
    await this.act(async () => {
      const faults = await this.options.target.service.clearFaults();
      this.patch({ faults, message: { kind: "info", text: "Faults cleared" } });
    });
  }

  /** The game's draw calls per frame now; null when it does not measure them. */
  renderStats(): DrawCallStats | null {
    return this.options.target.renderStats?.() ?? null;
  }

  /** The last frame captured, kept while the inspector is open. */
  lastCapture: FrameCaptureData | null = null;

  /** Renders one frame now and records its draw calls; null when the game cannot. */
  captureFrame(): FrameCaptureData | null {
    const capture = this.options.target.captureFrame?.() ?? null;
    if (capture !== null) this.lastCapture = capture;
    return capture;
  }

  duplicateNextRequest(): void {
    this.options.target.duplicateNextRequest();
    this.patch({ message: { kind: "info", text: "The next round request will be sent twice" } });
  }

  /** Operator action: void an open round (refunds the stake). */
  async voidRound(roundId: string): Promise<void> {
    const sessionId = this.options.target.snapshot.session?.id;
    if (sessionId === undefined) return;
    await this.act(async () => {
      await this.options.target.service.voidRound(sessionId, roundId);
      this.patch({
        message: { kind: "info", text: `Round ${roundId.slice(0, 10)} voided; stake refunded` },
      });
      await this.refresh();
    });
  }

  async checkConsistency(): Promise<void> {
    await this.act(async () => {
      const report = await checkTarget(this.options.target);
      this.patch({ consistency: { report, at: this.now() } });
    });
  }

  async runScenario(id: string): Promise<void> {
    const scenario = SCENARIOS.find((s) => s.id === id);
    if (scenario === undefined || this.current.scenario.running !== null) return;
    this.patch({ scenario: { ...this.current.scenario, running: id, steps: [] }, message: null });
    const result = await runScenario(this.options.target, scenario, {
      onProgress: (steps) => {
        this.patch({ scenario: { ...this.current.scenario, steps: [...steps] } });
      },
    });
    this.patch({
      scenario: {
        running: null,
        steps: result.steps,
        results: { ...this.current.scenario.results, [id]: result },
      },
      faults: { enabled: true, pending: [] },
      ...(result.consistency === null
        ? {}
        : { consistency: { report: result.consistency, at: this.now() } }),
    });
    await this.refresh();
  }

  clearLog(): void {
    this.log.clear();
    this.patch({ logVersion: this.current.logVersion + 1 });
  }

  private async act(run: () => Promise<void>): Promise<void> {
    this.patch({ busy: true, message: null });
    try {
      await run();
    } catch (error) {
      this.patch({ message: { kind: "error", text: describe(error) } });
    } finally {
      this.patch({ busy: false });
    }
  }

  private onTrace(entry: TraceEntry): void {
    this.log.add(entry);
    if (entry.source === "service") {
      const e = entry.event;
      if (e.type === "fault.triggered") this.consumeFault(e.kind);
      if (REFRESH_ON.has(e.type) || (e.type === "round.transition" && TERMINAL.has(e.to)))
        this.refreshSoon();
    }
    if (entry.source === "client" && entry.transition.to === "IDLE") this.refreshSoon();
    this.current = { ...this.current, logVersion: this.current.logVersion + 1 };
    this.notifySoon();
  }

  /** Mirrors the service's fault counter locally (there is no status request). */
  private consumeFault(kind: FaultKind): void {
    const pending = this.current.faults.pending.flatMap((f) =>
      f.kind !== kind ? [f] : f.times > 1 ? [{ ...f, times: f.times - 1 }] : [],
    );
    this.current = { ...this.current, faults: { ...this.current.faults, pending } };
  }

  private refreshSoon(): void {
    if (this.pendingRefresh !== null || this.disposed) return;
    const run = { fired: false };
    const cancel = this.schedule(() => {
      run.fired = true;
      this.pendingRefresh = null;
      void this.refresh();
    });
    if (!run.fired) this.pendingRefresh = cancel;
  }

  private notifySoon(): void {
    if (this.pendingNotify !== null || this.disposed) return;
    const run = { fired: false };
    const cancel = this.schedule(() => {
      run.fired = true;
      this.pendingNotify = null;
      this.notify();
    });
    if (!run.fired) this.pendingNotify = cancel;
  }

  private patch(patch: Partial<InspectorState>, immediate = true): void {
    if (this.disposed) return;
    this.current = { ...this.current, ...patch };
    if (immediate) this.notify();
    else this.notifySoon();
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }
}
