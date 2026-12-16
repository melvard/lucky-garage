import { ServiceError } from "@lucky-garage/domain";
import type { ConfigSnapshot, ConfigVersionSummary } from "@lucky-garage/domain";
import {
  buildMathReport,
  compileModel,
  renderMathReportMarkdown,
  toNumber,
} from "@lucky-garage/math";
import type {
  ExactStatistics,
  MathReport,
  Model,
  MonteCarloAccumulator,
  MonteCarloSummary,
  WinHistogram,
} from "@lucky-garage/math";
import { validateConfig } from "@lucky-garage/domain";
import { LabCancelled, runPool } from "./pool.js";
import type { LabWorker, PoolRun } from "./pool.js";
import type { AnalyticResult, LabResult } from "./protocol.js";
import {
  ConvergenceTracker,
  HistogramMerger,
  enumerationTasks,
  monteCarloSeeds,
  monteCarloTasks,
} from "./runs.js";
import type { ConvergencePoint } from "./runs.js";

/**
 * Headless laboratory state. The laboratory analyses a saved configuration
 * version (read-only: it never changes the service). Three computations:
 *
 * - analytic (automatic, ~0.5 s): RTP breakdown, feature chain, distributions;
 * - exact (on request): exhaustive enumeration on the worker pool, then the
 *   exact round statistics; the same figures as `pnpm math:report`;
 * - Monte Carlo (on request, up to 10⁸ rounds): convergence of the estimate
 *   and its 95% interval towards the exact value.
 */

export interface LabService {
  configList(): Promise<{
    readonly versions: readonly ConfigVersionSummary[];
    readonly activeHash: string;
  }>;
  configGet(hash: string): Promise<ConfigSnapshot>;
}

export type RunStatus = "idle" | "running" | "done" | "failed" | "cancelled";

export interface AnalyticState {
  readonly status: RunStatus;
  readonly result: AnalyticResult | null;
  readonly error: string | null;
}

export interface ExactState {
  readonly status: RunStatus;
  readonly done: number;
  readonly total: number;
  readonly elapsedMs: number;
  readonly stats: ExactStatistics | null;
  readonly base: WinHistogram | null;
  readonly error: string | null;
}

export interface MonteCarloState {
  readonly status: RunStatus;
  readonly rounds: number;
  readonly streamsDone: number;
  readonly streams: number;
  readonly elapsedMs: number;
  readonly points: readonly ConvergencePoint[];
  readonly summary: MonteCarloSummary | null;
  readonly accumulator: MonteCarloAccumulator | null;
  readonly error: string | null;
}

export interface LabState {
  readonly ready: boolean;
  readonly versions: readonly ConfigVersionSummary[];
  readonly activeHash: string;
  readonly snapshot: ConfigSnapshot | null;
  readonly model: Model | null;
  readonly analytic: AnalyticState;
  readonly exact: ExactState;
  readonly monteCarlo: MonteCarloState;
  readonly error: string | null;
}

export interface LabModelOptions {
  readonly service: LabService;
  readonly createWorker: () => LabWorker;
  readonly poolSize: number;
  readonly now?: () => number;
}

/** While a Monte Carlo run streams results, the view is updated at most this often (ms). */
const PROGRESS_INTERVAL_MS = 50;

const IDLE_ANALYTIC: AnalyticState = { status: "idle", result: null, error: null };
const IDLE_EXACT: ExactState = {
  status: "idle",
  done: 0,
  total: 0,
  elapsedMs: 0,
  stats: null,
  base: null,
  error: null,
};
const IDLE_MC: MonteCarloState = {
  status: "idle",
  rounds: 0,
  streamsDone: 0,
  streams: 0,
  elapsedMs: 0,
  points: [],
  summary: null,
  accumulator: null,
  error: null,
};

const describe = (error: unknown): string =>
  error instanceof ServiceError
    ? `${error.message} (${error.code})`
    : error instanceof Error
      ? error.message
      : String(error);

export class LabModel {
  private current: LabState = {
    ready: false,
    versions: [],
    activeHash: "",
    snapshot: null,
    model: null,
    analytic: IDLE_ANALYTIC,
    exact: IDLE_EXACT,
    monteCarlo: IDLE_MC,
    error: null,
  };
  private readonly listeners = new Set<() => void>();
  private readonly runs: Partial<Record<"analytic" | "exact" | "monteCarlo", PoolRun>> = {};
  private readonly now: () => number;
  private generation = 0;
  private disposed = false;

  constructor(private readonly options: LabModelOptions) {
    this.now = options.now ?? (() => performance.now());
  }

  get state(): LabState {
    return this.current;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.cancelAll();
    this.disposed = true;
    this.listeners.clear();
  }

  /** Lists versions and selects the active one. */
  async load(): Promise<void> {
    try {
      const list = await this.options.service.configList();
      this.set({ versions: list.versions, activeHash: list.activeHash });
      await this.select(list.activeHash);
      this.set({ ready: true });
    } catch (error) {
      this.set({ error: `Could not load configurations: ${describe(error)}` });
    }
  }

  /** Refreshes the version list (e.g. after the studio saved one). */
  async refreshVersions(): Promise<void> {
    const list = await this.options.service.configList();
    this.set({ versions: list.versions, activeHash: list.activeHash });
  }

  /** Selects a version: cancels running work, clears results, starts the analytic pass. */
  async select(hash: string): Promise<void> {
    this.cancelAll();
    this.generation += 1;
    const snapshot = await this.options.service.configGet(hash);
    const validation = validateConfig(snapshot.config);
    if (!validation.ok) {
      this.set({ error: "The selected configuration is not valid." });
      return;
    }
    this.set({
      snapshot,
      model: compileModel(validation.config),
      analytic: IDLE_ANALYTIC,
      exact: IDLE_EXACT,
      monteCarlo: IDLE_MC,
      error: null,
    });
    void this.runAnalytic();
  }

  private async runAnalytic(): Promise<void> {
    const snapshot = this.current.snapshot;
    if (snapshot === null) return;
    const gen = this.generation;
    this.set({ analytic: { status: "running", result: null, error: null } });
    let result: AnalyticResult | null = null;
    const run = runPool({
      createWorker: this.options.createWorker,
      size: 1,
      config: snapshot.config,
      tasks: [{ kind: "analytic", id: 0 }],
      onResult: (r: LabResult) => {
        if (r.kind === "analytic") result = r.result;
      },
    });
    this.runs.analytic = run;
    try {
      await run.done;
      if (gen === this.generation) this.set({ analytic: { status: "done", result, error: null } });
    } catch (error) {
      if (gen === this.generation) this.set({ analytic: this.failed(IDLE_ANALYTIC, error) });
    }
  }

  /** Exhaustive enumeration on the pool, then exact statistics in a worker. */
  async runExact(): Promise<void> {
    const { snapshot, model } = this.current;
    if (snapshot === null || model === null || this.current.exact.status === "running") return;
    const gen = this.generation;
    const tasks = enumerationTasks(model);
    const merger = new HistogramMerger();
    const started = this.now();
    let done = 0;
    this.set({ exact: { ...IDLE_EXACT, status: "running", total: tasks.length + 1 } });
    const enumerate = runPool({
      createWorker: this.options.createWorker,
      size: this.options.poolSize,
      config: snapshot.config,
      tasks,
      onResult: (r) => {
        if (r.kind !== "enumerate") return;
        merger.add(r);
        done += 1;
        this.set({ exact: { ...this.current.exact, done, elapsedMs: this.now() - started } });
      },
    });
    this.runs.exact = enumerate;
    try {
      await enumerate.done;
      const { base, free } = merger.histograms();
      let stats: ExactStatistics | null = null;
      // The histograms are copied to the finalising worker; keep `base` for the report.
      const finalize = runPool({
        createWorker: this.options.createWorker,
        size: 1,
        config: snapshot.config,
        tasks: [{ kind: "finalize", id: 0, base, free }],
        onResult: (r) => {
          if (r.kind === "finalize") stats = r.stats;
        },
      });
      this.runs.exact = finalize;
      await finalize.done;
      if (gen !== this.generation) return;
      this.set({
        exact: {
          status: "done",
          done: tasks.length + 1,
          total: tasks.length + 1,
          elapsedMs: this.now() - started,
          stats,
          base,
          error: null,
        },
      });
    } catch (error) {
      if (gen === this.generation) this.set({ exact: this.failed(this.current.exact, error) });
    }
  }

  /** Monte Carlo over `MC_STREAMS` seeded streams (rounds rounded up to a multiple). */
  async runMonteCarlo(rounds: number): Promise<void> {
    const { snapshot, model } = this.current;
    if (snapshot === null || model === null || this.current.monteCarlo.status === "running") return;
    if (!Number.isInteger(rounds) || rounds < 1000 || rounds > 1e9) return;
    const gen = this.generation;
    const tasks = monteCarloTasks(rounds);
    const tracker = new ConvergenceTracker(model.lineCount);
    const started = this.now();
    this.set({
      monteCarlo: { ...IDLE_MC, status: "running", rounds, streams: tasks.length },
    });
    // Merging a stream is cheap; re-rendering the view is not. Streams finish
    // in bursts (one per worker), so progress is published at most every
    // PROGRESS_INTERVAL_MS instead of once per stream, keeping the main thread
    // free between messages.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const progress = () => ({
      streamsDone: tracker.streamsMerged,
      elapsedMs: this.now() - started,
      points: [...tracker.points],
      summary: tracker.summary(),
      accumulator: tracker.accumulator,
    });
    const publish = (): void => {
      timer = null;
      if (gen !== this.generation || this.current.monteCarlo.status !== "running") return;
      this.set({ monteCarlo: { ...this.current.monteCarlo, ...progress() } });
    };
    const stopPublishing = (): void => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
    const run = runPool({
      createWorker: this.options.createWorker,
      size: this.options.poolSize,
      config: snapshot.config,
      tasks,
      onResult: (r) => {
        if (r.kind !== "simulate") return;
        tracker.add(r);
        timer ??= setTimeout(publish, PROGRESS_INTERVAL_MS);
      },
    });
    this.runs.monteCarlo = run;
    try {
      await run.done;
      stopPublishing();
      if (gen === this.generation)
        this.set({
          monteCarlo: {
            ...this.current.monteCarlo,
            ...progress(),
            status: "done",
          },
        });
    } catch (error) {
      stopPublishing();
      if (gen === this.generation)
        this.set({ monteCarlo: this.failed(this.current.monteCarlo, error) });
    }
  }

  cancel(kind: "exact" | "monteCarlo"): void {
    this.runs[kind]?.cancel();
  }

  /** z-score of the exact RTP under the Monte Carlo estimate (needs both). */
  zScore(): number | null {
    const { exact, monteCarlo } = this.current;
    const s = monteCarlo.summary;
    if (exact.stats === null || s === null) return null;
    return (s.rtp - toNumber(exact.stats.round.rtp)) / s.standardError;
  }

  /**
   * The mathematical report (same schema and exact figures as `pnpm
   * math:report`). Needs the exact run; includes Monte Carlo when it finished.
   */
  async report(
    sha256: (text: string) => Promise<string> = webSha256,
  ): Promise<{ report: MathReport; json: string; markdown: string } | null> {
    const { snapshot, model, exact, monteCarlo } = this.current;
    if (snapshot === null || model === null || exact.stats === null || exact.base === null)
      return null;
    const config = snapshot.config;
    const report = buildMathReport({
      config,
      sha256: await sha256(JSON.stringify(config)),
      model,
      stats: exact.stats,
      base: exact.base,
      ...(monteCarlo.status === "done" && monteCarlo.summary !== null
        ? { monteCarlo: { summary: monteCarlo.summary, seeds: monteCarloSeeds() } }
        : {}),
    });
    return {
      report,
      json: `${JSON.stringify(report, null, 2)}\n`,
      markdown: renderMathReportMarkdown(report),
    };
  }

  private cancelAll(): void {
    for (const run of Object.values(this.runs)) run.cancel();
  }

  private failed<T extends { status: RunStatus; error: string | null }>(
    base: T,
    error: unknown,
  ): T {
    return error instanceof LabCancelled
      ? { ...base, status: "cancelled", error: null }
      : { ...base, status: "failed", error: describe(error) };
  }

  private set(patch: Partial<LabState>): void {
    if (this.disposed) return;
    this.current = { ...this.current, ...patch };
    for (const l of this.listeners) l();
  }
}

/** SHA-256 hex with Web Crypto (available in browsers and Node). */
export async function webSha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
