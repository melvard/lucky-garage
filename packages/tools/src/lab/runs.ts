import type { GameMode } from "@lucky-garage/domain";
import { emptyAccumulator, mergeAccumulators, summarize, zScore } from "@lucky-garage/math";
import type {
  Model,
  MonteCarloAccumulator,
  MonteCarloSummary,
  WinHistogram,
} from "@lucky-garage/math";
import type { LabResult, LabTask } from "./protocol.js";

/**
 * Task lists and result merging for the two long runs.
 *
 * Exact: one enumeration task per stop of the first reel, for each reel set
 * (the same split as `pnpm math:report`).
 *
 * Monte Carlo: `MC_STREAMS` independent streams with seeds 1000, 1001, …
 * (the report tool's scheme), so a 10⁸-round lab run reproduces the committed
 * report's simulation exactly. Streams are merged in seed order, which makes
 * the convergence curve deterministic regardless of which worker finishes
 * first.
 */
export const MC_STREAMS = 40;
export const MC_SEED_BASE = 1000;

export function enumerationTasks(model: Model, firstId = 0): LabTask[] {
  const tasks: LabTask[] = [];
  for (const mode of ["base", "free"] as const) {
    const length = model.strips[mode][0]?.length ?? 0;
    for (let s = 0; s < length; s += 1)
      tasks.push({ kind: "enumerate", id: firstId + tasks.length, mode, start: s, end: s + 1 });
  }
  return tasks;
}

/** Merges enumeration results into one histogram per reel set. */
export class HistogramMerger {
  private readonly parts: Record<GameMode, WinHistogram | null> = { base: null, free: null };

  add(result: Extract<LabResult, { kind: "enumerate" }>): void {
    const h = this.parts[result.mode];
    if (h === null) {
      this.parts[result.mode] = {
        mode: result.mode,
        maxWin: (result.counts[0]?.length ?? 1) - 1,
        counts: result.counts,
        combinations: result.combinations,
      };
      return;
    }
    h.counts.forEach((bucket, k) => {
      const other = result.counts[k];
      if (other === undefined) return;
      for (let w = 0; w < bucket.length; w += 1) bucket[w] = (bucket[w] ?? 0) + (other[w] ?? 0);
    });
    h.combinations += result.combinations;
  }

  histograms(): { base: WinHistogram; free: WinHistogram } {
    const { base, free } = this.parts;
    if (base === null || free === null) throw new Error("Enumeration incomplete");
    return { base, free };
  }
}

export function monteCarloTasks(rounds: number, firstId = 0): LabTask[] {
  const perStream = Math.ceil(rounds / MC_STREAMS);
  return Array.from({ length: MC_STREAMS }, (_, c) => ({
    kind: "simulate" as const,
    id: firstId + c,
    seed: MC_SEED_BASE + c,
    rounds: perStream,
  }));
}

export const monteCarloSeeds = (): string =>
  `${MC_STREAMS} streams, Xoshiro128** seeds ${MC_SEED_BASE}–${MC_SEED_BASE + MC_STREAMS - 1}`;

export interface ConvergencePoint {
  readonly rounds: number;
  readonly rtp: number;
  readonly lo: number;
  readonly hi: number;
}

/**
 * Merges stream results in seed order and records a convergence point
 * (estimate and 95% interval) after each stream.
 */
export class ConvergenceTracker {
  private readonly pending = new Map<number, MonteCarloAccumulator>();
  private nextIndex = 0;
  private acc = emptyAccumulator();
  readonly points: ConvergencePoint[] = [];

  constructor(
    private readonly totalBet: number,
    private readonly firstId = 0,
  ) {}

  /** Adds a stream; returns true if new points were recorded. */
  add(result: Extract<LabResult, { kind: "simulate" }>): boolean {
    this.pending.set(result.id - this.firstId, result.accumulator);
    let advanced = false;
    for (;;) {
      const next = this.pending.get(this.nextIndex);
      if (next === undefined) break;
      this.pending.delete(this.nextIndex);
      this.nextIndex += 1;
      this.acc = mergeAccumulators(this.acc, next);
      if (this.acc.rounds >= 2) {
        const s = summarize(this.acc, this.totalBet);
        this.points.push({ rounds: s.rounds, rtp: s.rtp, lo: s.ci95[0], hi: s.ci95[1] });
        advanced = true;
      }
    }
    return advanced;
  }

  get streamsMerged(): number {
    return this.nextIndex;
  }

  get accumulator(): MonteCarloAccumulator {
    return this.acc;
  }

  summary(): MonteCarloSummary | null {
    return this.acc.rounds >= 2 ? summarize(this.acc, this.totalBet) : null;
  }

  /** z-score of an exact RTP under the current estimate. */
  zOf(exactRtp: number): number | null {
    const s = this.summary();
    return s === null ? null : zScore(s, exactRtp);
  }
}
