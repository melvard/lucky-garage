import type { Model } from "../model.js";
import type { Rng } from "../rng.js";
import { buildTables, evaluateFast, evaluateFastHeld } from "./tables.js";
import type { FastTables } from "./tables.js";

/**
 * Monte Carlo simulation of complete rounds.
 *
 * Plays rounds with the same rules as `playRound` (base spin, then the
 * free-spins feature with capped retriggers) using the fast evaluator, and
 * accumulates sufficient statistics. Results are ESTIMATES: with N rounds the
 * sample mean of W/B has standard error s/√N, and its 95% confidence interval
 * is mean ± 1.96·SE. Simulation is a cross-check of the exact figures, not a
 * substitute for them.
 *
 * Accumulators from independent runs (different seeds) can be merged, so the
 * work parallelises across workers.
 *
 * With sticky wilds (ADR-0060) free spins carry the held-wild mask from spin
 * to spin; simulation is then the only source of the feature's figures.
 */
export interface MonteCarloAccumulator {
  rounds: number;
  /** Σ W (coins). */
  sum: number;
  /** Σ W² (coins², floating point: estimate only). */
  sumSquares: number;
  /** Rounds that paid or awarded free spins. */
  hits: number;
  /** Rounds that triggered free spins. */
  triggers: number;
  freeSpins: number;
  /** Σ base-spin wins (coins). */
  baseSum: number;
  /** Σ base-spin wins² (coins²). */
  baseSumSquares: number;
  maxWin: number;
  /** Rounds per `ROUND_WIN_BUCKETS` range of the round win (× total bet). */
  winBuckets: number[];
}

/**
 * Ranges of the round win as a multiple of the total bet, for the simulated
 * payout distribution: [label, lower bound inclusive]. "0" is exactly zero.
 */
export const ROUND_WIN_BUCKETS: readonly (readonly [label: string, from: number])[] = [
  ["0", 0],
  ["(0, 1)", Number.MIN_VALUE],
  ["[1, 2)", 1],
  ["[2, 5)", 2],
  ["[5, 10)", 5],
  ["[10, 25)", 10],
  ["[25, 100)", 25],
  ["[100, ∞)", 100],
];

export const emptyAccumulator = (): MonteCarloAccumulator => ({
  rounds: 0,
  sum: 0,
  sumSquares: 0,
  hits: 0,
  triggers: 0,
  freeSpins: 0,
  baseSum: 0,
  baseSumSquares: 0,
  maxWin: 0,
  winBuckets: ROUND_WIN_BUCKETS.map(() => 0),
});

export interface MonteCarloTables {
  readonly base: FastTables;
  readonly free: FastTables;
}

export const monteCarloTables = (model: Model): MonteCarloTables => ({
  base: buildTables(model, "base"),
  free: buildTables(model, "free"),
});

/** Plays `rounds` rounds, adding to `acc`. Draws exactly as `drawStops`: reel by reel. */
export function simulateRounds(
  model: Model,
  tables: MonteCarloTables,
  rng: Rng,
  rounds: number,
  acc: MonteCarloAccumulator = emptyAccumulator(),
): MonteCarloAccumulator {
  const stops = new Int32Array(model.reels);
  const out = new Int32Array(2);
  const cells = new Uint8Array(model.reels * model.rows);
  const { triggerCount, awards, maxRetriggers, stickyWilds } = model.freeSpins;
  const award = (scatters: number): number =>
    scatters >= triggerCount ? (awards[Math.min(scatters, model.reels)] ?? 0) : 0;
  const draw = (t: FastTables): void => {
    for (let r = 0; r < t.reels; r += 1) stops[r] = rng.nextInt(t.lengths[r] ?? 1);
  };

  // Bucket lower bounds in coins (bucket 1 starts just above zero).
  const bounds = ROUND_WIN_BUCKETS.map(([, from]) =>
    from === Number.MIN_VALUE ? 1 : from * model.lineCount,
  );
  const lastBucket = bounds.length - 1;
  const buckets = acc.winBuckets;

  for (let i = 0; i < rounds; i += 1) {
    draw(tables.base);
    const baseWin = evaluateFast(tables.base, stops, out);
    let win = baseWin;
    const initial = award(out[0] ?? 0);
    if (initial > 0) {
      acc.triggers += 1;
      let remaining = initial;
      let retriggers = 0;
      let held = 0;
      while (remaining > 0) {
        draw(tables.free);
        if (stickyWilds) {
          win += evaluateFastHeld(tables.free, stops, held, out, cells);
          held = out[1] ?? 0;
        } else {
          win += evaluateFast(tables.free, stops, out);
        }
        acc.freeSpins += 1;
        remaining -= 1;
        const added = award(out[0] ?? 0);
        if (added > 0 && retriggers < maxRetriggers) {
          remaining += added;
          retriggers += 1;
        }
      }
    }
    acc.rounds += 1;
    acc.sum += win;
    acc.sumSquares += win * win;
    acc.baseSum += baseWin;
    acc.baseSumSquares += baseWin * baseWin;
    if (win > 0 || initial > 0) acc.hits += 1;
    if (win > acc.maxWin) acc.maxWin = win;
    let b = lastBucket;
    while (b > 0 && win < (bounds[b] as number)) b -= 1;
    buckets[b] = (buckets[b] ?? 0) + 1;
  }
  return acc;
}

export function mergeAccumulators(
  a: MonteCarloAccumulator,
  b: MonteCarloAccumulator,
): MonteCarloAccumulator {
  return {
    rounds: a.rounds + b.rounds,
    sum: a.sum + b.sum,
    sumSquares: a.sumSquares + b.sumSquares,
    hits: a.hits + b.hits,
    triggers: a.triggers + b.triggers,
    freeSpins: a.freeSpins + b.freeSpins,
    baseSum: a.baseSum + b.baseSum,
    baseSumSquares: a.baseSumSquares + b.baseSumSquares,
    maxWin: Math.max(a.maxWin, b.maxWin),
    winBuckets: a.winBuckets.map((n, i) => n + (b.winBuckets[i] ?? 0)),
  };
}

export interface MonteCarloSummary {
  readonly rounds: number;
  /** Estimated RTP (mean of W/B). */
  readonly rtp: number;
  readonly rtpBase: number;
  /** Standard error of the base-game RTP estimate. */
  readonly standardErrorBase: number;
  readonly standardError: number;
  readonly ci95: readonly [number, number];
  /** Sample standard deviation of W/B. */
  readonly standardDeviation: number;
  readonly hitFrequency: number;
  /** 95% Wilson interval for the hit frequency. */
  readonly hitFrequencyCi95: readonly [number, number];
  readonly triggerFrequency: number;
  readonly averageFreeSpins: number;
  /** Largest observed round win, × total bet. */
  readonly maxWinMultiple: number;
}

export function summarize(acc: MonteCarloAccumulator, totalBet: number): MonteCarloSummary {
  const n = acc.rounds;
  if (n < 2) throw new RangeError("Need at least 2 rounds");
  const mean = acc.sum / n / totalBet;
  const meanSquares = acc.sumSquares / n / (totalBet * totalBet);
  const variance = Math.max(0, ((meanSquares - mean * mean) * n) / (n - 1));
  const sd = Math.sqrt(variance);
  const se = sd / Math.sqrt(n);
  const p = acc.hits / n;
  const meanBase = acc.baseSum / n / totalBet;
  const varianceBase = Math.max(
    0,
    ((acc.baseSumSquares / n / (totalBet * totalBet) - meanBase * meanBase) * n) / (n - 1),
  );
  return {
    rounds: n,
    rtp: mean,
    rtpBase: meanBase,
    standardErrorBase: Math.sqrt(varianceBase / n),
    standardError: se,
    ci95: [mean - 1.96 * se, mean + 1.96 * se],
    standardDeviation: sd,
    hitFrequency: p,
    hitFrequencyCi95: wilson(p, n, 1.96),
    triggerFrequency: acc.triggers / n,
    averageFreeSpins: acc.triggers > 0 ? acc.freeSpins / acc.triggers : 0,
    maxWinMultiple: acc.maxWin / totalBet,
  };
}

/** Wilson score interval for a binomial proportion. */
export function wilson(p: number, n: number, z: number): [number, number] {
  const z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return [centre - half, centre + half];
}

/** Standard score of an exact value against a simulated estimate. */
export const zScore = (summary: MonteCarloSummary, exact: number): number =>
  (summary.rtp - exact) / summary.standardError;
