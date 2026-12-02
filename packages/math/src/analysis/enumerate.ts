import type { GameMode } from "@lucky-garage/domain";
import type { Model } from "../model.js";
import { buildTables, evaluateFast, maxSpinWin } from "./tables.js";
import type { FastTables } from "./tables.js";

/**
 * Exhaustive outcome enumeration.
 *
 * Every stop vector (s₁, …, s₅) is equally likely, so evaluating all
 * L₁·…·L₅ of them gives the exact distribution of a single spin's win. The
 * result is a histogram `counts[scatterCount][win]`, keeping the scatter count
 * because it decides whether free spins are (re)triggered.
 *
 * Work can be split by ranges of reel-1 stops (`enumerateRange`) and merged,
 * which is how the report tool and the laboratory parallelise it.
 */
export interface WinHistogram {
  readonly mode: GameMode;
  /** Largest representable win (array length − 1). */
  readonly maxWin: number;
  /** `counts[k][w]`: stop vectors with k scatters and spin win w coins. */
  readonly counts: Float64Array[];
  /** Number of stop vectors counted. */
  combinations: number;
}

export function emptyHistogram(t: FastTables): WinHistogram {
  const maxWin = maxSpinWin(t);
  return {
    mode: t.mode,
    maxWin,
    counts: Array.from({ length: t.reels + 1 }, () => new Float64Array(maxWin + 1)),
    combinations: 0,
  };
}

/** Enumerates all stop vectors whose reel-1 stop is in [start, end). */
export function enumerateRange(
  t: FastTables,
  start: number,
  end: number,
  into: WinHistogram = emptyHistogram(t),
): WinHistogram {
  const [l0 = 0, l1 = 0, l2 = 0, l3 = 0, l4 = 0] = t.lengths;
  if (start < 0 || end > l0 || start > end)
    throw new RangeError(`Invalid reel-1 range [${start}, ${end})`);
  const stops = new Int32Array(5);
  const out = new Int32Array(1);
  const counts = into.counts;
  for (let s0 = start; s0 < end; s0 += 1) {
    stops[0] = s0;
    for (let s1 = 0; s1 < l1; s1 += 1) {
      stops[1] = s1;
      for (let s2 = 0; s2 < l2; s2 += 1) {
        stops[2] = s2;
        for (let s3 = 0; s3 < l3; s3 += 1) {
          stops[3] = s3;
          for (let s4 = 0; s4 < l4; s4 += 1) {
            stops[4] = s4;
            const win = evaluateFast(t, stops, out);
            const bucket = counts[out[0] ?? 0] as Float64Array;
            bucket[win] = (bucket[win] ?? 0) + 1;
          }
        }
      }
    }
  }
  into.combinations += (end - start) * l1 * l2 * l3 * l4;
  return into;
}

/** Full enumeration of one reel set in the current thread. */
export function enumerateAll(model: Model, mode: GameMode): WinHistogram {
  const t = buildTables(model, mode);
  return enumerateRange(t, 0, t.lengths[0] ?? 0);
}

/** Adds `b` into `a` (same mode and table sizes). */
export function mergeHistograms(a: WinHistogram, b: WinHistogram): WinHistogram {
  if (a.mode !== b.mode || a.maxWin !== b.maxWin || a.counts.length !== b.counts.length) {
    throw new RangeError("Histograms are not compatible");
  }
  a.counts.forEach((bucket, k) => {
    const other = b.counts[k] as Float64Array;
    for (let w = 0; w < bucket.length; w += 1) bucket[w] = (bucket[w] ?? 0) + (other[w] ?? 0);
  });
  a.combinations += b.combinations;
  return a;
}

/** Exact sums for one scatter-count class. */
export interface ClassMoments {
  readonly count: bigint;
  /** Σ win over the class's stop vectors. */
  readonly sum: bigint;
  /** Σ win² over the class's stop vectors. */
  readonly sumSquares: bigint;
}

/** Exact count, Σw and Σw² per scatter count (bigint, no rounding). */
export function classMoments(h: WinHistogram): ClassMoments[] {
  return h.counts.map((bucket) => {
    let count = 0n;
    let sum = 0n;
    let sumSquares = 0n;
    for (let w = 0; w < bucket.length; w += 1) {
      const c = bucket[w] ?? 0;
      if (c === 0) continue;
      const n = BigInt(c);
      const win = BigInt(w);
      count += n;
      sum += n * win;
      sumSquares += n * win * win;
    }
    return { count, sum, sumSquares };
  });
}

/** Stop vectors with a positive win, over all scatter classes. */
export function winningCombinations(h: WinHistogram): bigint {
  let hits = 0n;
  for (const bucket of h.counts) {
    for (let w = 1; w < bucket.length; w += 1) {
      const c = bucket[w] ?? 0;
      if (c > 0) hits += BigInt(c);
    }
  }
  return hits;
}

/** Combined (over scatter counts) sparse distribution: [win, count] pairs, ascending. */
export function winDistribution(h: WinHistogram): [win: number, count: number][] {
  const out: [number, number][] = [];
  for (let w = 0; w <= h.maxWin; w += 1) {
    let c = 0;
    for (const bucket of h.counts) c += bucket[w] ?? 0;
    if (c > 0) out.push([w, c]);
  }
  return out;
}
