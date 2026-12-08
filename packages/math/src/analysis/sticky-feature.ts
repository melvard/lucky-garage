import type { Model } from "../model.js";
import { toNumber } from "../rational.js";
import type { Rational } from "../rational.js";
import { Xoshiro128StarStar } from "../rng.js";
import { analyticExpectation } from "./analytic.js";
import { analyticRound } from "./analytic-round.js";
import { buildTables, evaluateFastHeld } from "./tables.js";

/**
 * Round RTP for a configuration with sticky wilds (ADR-0060).
 *
 * Held wilds make each free spin depend on the ones before it, so the
 * feature is no longer a chain of i.i.d. spins and Wald's identity (used by
 * `analyticRound`) does not apply. The base game is unchanged and stays
 * exact: its RTP and the probability P(a) that a base spin awards a free
 * spins. The feature win E[F_a] for each award is estimated by simulating
 * features from a fixed seed (stratified by award, so the result is
 * reproducible):
 *
 *   RTP ≈ RTP_base + Σ_a P(a) · mean(F_a) / B
 *   SE  = √( Σ_a P(a)² · s²(F_a) / n_a ) / B
 *
 * Results are ESTIMATES and are labelled as such wherever they are shown.
 */
export interface StickyRoundEstimate {
  readonly totalBet: number;
  /** Exact: the base game does not hold wilds. */
  readonly rtpBase: Rational;
  readonly triggerProbability: Rational;
  /** Estimated feature contribution to RTP. */
  readonly rtpFeature: number;
  readonly rtpFeatureStandardError: number;
  readonly rtp: number;
  readonly ci95: readonly [number, number];
  /** Estimated E[free spins played | feature triggered]. */
  readonly expectedFreeSpinsPerTrigger: number;
  /** Features simulated, over all awards. */
  readonly features: number;
  readonly seed: number;
}

export interface StickyEstimateOptions {
  /** Features to simulate in total (split across awards by P(a | trigger)). */
  readonly features?: number;
  readonly seed?: number;
}

export const STICKY_ESTIMATE_DEFAULTS = { features: 30_000, seed: 0x5717c4 } as const;

/** One feature: total win (coins) and spins played. Exported for tests. */
export function simulateStickyFeature(
  model: Model,
  award: number,
  rng: Xoshiro128StarStar,
  tables = buildTables(model, "free"),
): { win: number; spins: number } {
  const stops = new Int32Array(model.reels);
  const out = new Int32Array(2);
  const cells = new Uint8Array(model.reels * model.rows);
  const { triggerCount, awards, maxRetriggers, stickyWilds } = model.freeSpins;
  let remaining = award;
  let retriggers = 0;
  let held = 0;
  let win = 0;
  let spins = 0;
  while (remaining > 0) {
    for (let r = 0; r < model.reels; r += 1) stops[r] = rng.nextInt(tables.lengths[r] ?? 1);
    win += evaluateFastHeld(tables, stops, held, out, cells);
    if (stickyWilds) held = out[1] ?? 0;
    spins += 1;
    remaining -= 1;
    const scatters = out[0] ?? 0;
    const added = scatters >= triggerCount ? (awards[Math.min(scatters, model.reels)] ?? 0) : 0;
    if (added > 0 && retriggers < maxRetriggers) {
      remaining += added;
      retriggers += 1;
    }
  }
  return { win, spins };
}

export function estimateStickyRound(
  model: Model,
  options: StickyEstimateOptions = {},
): StickyRoundEstimate {
  const total = options.features ?? STICKY_ESTIMATE_DEFAULTS.features;
  const seed = options.seed ?? STICKY_ESTIMATE_DEFAULTS.seed;
  const round = analyticRound(model);
  const base = analyticExpectation(model, "base");
  const B = model.lineCount;

  // P(a) for each award a a base spin can give.
  const byAward = new Map<number, number>();
  base.scatterDistribution.forEach((p, k) => {
    const award =
      k >= model.freeSpins.triggerCount
        ? (model.freeSpins.awards[Math.min(k, model.reels)] ?? 0)
        : 0;
    if (award > 0 && p.num > 0n) byAward.set(award, (byAward.get(award) ?? 0) + toNumber(p));
  });
  const pTrigger = toNumber(round.triggerProbability);
  const tables = buildTables(model, "free");
  const rng = Xoshiro128StarStar.fromSeed(seed);

  let featureWin = 0;
  let variance = 0;
  let spinsPerTrigger = 0;
  let simulated = 0;
  for (const [award, p] of [...byAward].sort(([a], [b]) => a - b)) {
    const n = Math.max(2, Math.round((total * p) / pTrigger));
    let sum = 0;
    let sumSquares = 0;
    let spins = 0;
    for (let i = 0; i < n; i += 1) {
      const f = simulateStickyFeature(model, award, rng, tables);
      sum += f.win;
      sumSquares += f.win * f.win;
      spins += f.spins;
    }
    const mean = sum / n;
    const s2 = Math.max(0, (sumSquares - n * mean * mean) / (n - 1));
    featureWin += p * mean;
    variance += (p * p * s2) / n;
    spinsPerTrigger += (p / pTrigger) * (spins / n);
    simulated += n;
  }

  const rtpBase = round.rtpBase;
  const rtpFeature = featureWin / B;
  const se = Math.sqrt(variance) / B;
  const rtp = toNumber(rtpBase) + rtpFeature;
  return {
    totalBet: B,
    rtpBase,
    triggerProbability: round.triggerProbability,
    rtpFeature,
    rtpFeatureStandardError: se,
    rtp,
    ci95: [rtp - 1.96 * se, rtp + 1.96 * se],
    expectedFreeSpinsPerTrigger: pTrigger > 0 ? spinsPerTrigger : 0,
    features: simulated,
    seed,
  };
}
