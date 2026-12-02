import type { Model } from "../model.js";
import { ZERO_R, add, div, mul, rational, sub, toFractionString, toNumber } from "../rational.js";
import type { Rational } from "../rational.js";
import { classMoments, winDistribution, winningCombinations } from "./enumerate.js";
import type { ClassMoments, WinHistogram } from "./enumerate.js";
import { featureMoments } from "./feature-chain.js";
import type { FeatureMoments, SpinClass } from "./feature-chain.js";

/**
 * Exact round statistics from the two exhaustive enumerations.
 *
 * A round's win is W = W_base + F, where F is the feature win if the base spin
 * shows k ≥ triggerCount scatters (award a_k), else 0. Given k, W_base and F
 * are independent, so with N base stop vectors and per-class sums from the
 * enumeration:
 *
 *   E[W]  = (1/N) Σ_k [ ΣW_b,k + n_k · E[F_{a_k}] ]
 *   E[W²] = (1/N) Σ_k [ ΣW_b,k² + 2 · ΣW_b,k · E[F_{a_k}] + n_k · E[F_{a_k}²] ]
 *
 * RTP = E[W] / B, Var(W/B) = (E[W²] − E[W]²) / B². Round hit frequency is
 * P(W_base > 0 or free spins awarded): "the round pays something or awards
 * free spins". It is exact without assuming anything about the paytable.
 */

export interface ExactStatistics {
  readonly totalBet: number;
  readonly base: {
    readonly combinations: bigint;
    readonly expectedWin: Rational;
    readonly hitFrequency: Rational;
    /** P(base spin awards free spins) by award value. */
    readonly triggerProbability: Rational;
    readonly triggerByAward: ReadonlyMap<number, Rational>;
    readonly maxWin: number;
  };
  readonly free: {
    readonly combinations: bigint;
    readonly expectedSpinWin: Rational;
    readonly retriggerProbability: Rational;
    readonly maxSpinWin: number;
  };
  /** Feature moments by initial award. */
  readonly feature: ReadonlyMap<number, FeatureMoments>;
  readonly round: {
    readonly expectedWin: Rational;
    readonly rtp: Rational;
    readonly rtpBase: Rational;
    readonly rtpFeature: Rational;
    readonly variance: Rational;
    /** σ of W/B (floating point: square root of an exact rational). */
    readonly standardDeviation: number;
    readonly hitFrequency: Rational;
    readonly expectedFreeSpinsPerTrigger: Rational;
  };
  /** Exact distribution of the base spin win: [win in coins, stop vectors]. */
  readonly baseDistribution: readonly [number, number][];
}

/** Award value for a scatter count (0 below the trigger). */
function awardFor(model: Model, scatterCount: number): number {
  return scatterCount >= model.freeSpins.triggerCount
    ? (model.freeSpins.awards[Math.min(scatterCount, model.reels)] ?? 0)
    : 0;
}

/** Groups scatter-count classes by the award they produce. */
function byAward(model: Model, moments: readonly ClassMoments[]): Map<number, ClassMoments> {
  const groups = new Map<number, ClassMoments>();
  moments.forEach((m, k) => {
    const award = awardFor(model, k);
    const g = groups.get(award) ?? { count: 0n, sum: 0n, sumSquares: 0n };
    groups.set(award, {
      count: g.count + m.count,
      sum: g.sum + m.sum,
      sumSquares: g.sumSquares + m.sumSquares,
    });
  });
  return groups;
}

export function freeSpinClasses(model: Model, free: WinHistogram): SpinClass[] {
  const n = BigInt(free.combinations);
  return [...byAward(model, classMoments(free))].map(([award, m]) => ({
    award,
    probability: rational(m.count, n),
    winMoment1: rational(m.sum, n),
    winMoment2: rational(m.sumSquares, n),
  }));
}

export function exactStatistics(
  model: Model,
  base: WinHistogram,
  free: WinHistogram,
): ExactStatistics {
  if (base.mode !== "base" || free.mode !== "free")
    throw new RangeError("Expected base and free histograms");
  const B = model.lineCount;
  const N = BigInt(base.combinations);
  const classes = freeSpinClasses(model, free);
  const baseGroups = byAward(model, classMoments(base));

  const feature = new Map<number, FeatureMoments>();
  for (const award of baseGroups.keys()) {
    if (award > 0)
      feature.set(award, featureMoments(classes, model.freeSpins.maxRetriggers, award));
  }

  let baseSum = 0n;
  let featureSum = ZERO_R;
  let secondMoment = ZERO_R;
  let triggers = 0n;
  let spinsSum = ZERO_R;
  const triggerByAward = new Map<number, Rational>();
  for (const [award, g] of baseGroups) {
    baseSum += g.sum;
    secondMoment = add(secondMoment, rational(g.sumSquares));
    const f = feature.get(award);
    if (f === undefined) continue;
    triggers += g.count;
    triggerByAward.set(award, rational(g.count, N));
    featureSum = add(featureSum, mul(rational(g.count), f.win));
    spinsSum = add(spinsSum, mul(rational(g.count), f.spins));
    secondMoment = add(
      secondMoment,
      add(mul(rational(2n * g.sum), f.win), mul(rational(g.count), f.winSquared)),
    );
  }

  // Round hits: every stop vector that wins in the base spin or awards free spins.
  let roundHits = 0n;
  base.counts.forEach((bucket, k) => {
    for (let w = 0; w < bucket.length; w += 1) {
      const c = bucket[w] ?? 0;
      if (c > 0 && (w > 0 || awardFor(model, k) > 0)) roundHits += BigInt(c);
    }
  });

  const nR = rational(N);
  const expectedBase = rational(baseSum, N);
  const expectedFeature = div(featureSum, nR);
  const expectedWin = add(expectedBase, expectedFeature);
  const eW2 = div(secondMoment, nR);
  const bR = rational(B);
  const variance = div(sub(eW2, mul(expectedWin, expectedWin)), mul(bR, bR));

  const freeMoments = classes.reduce((acc, c) => add(acc, c.winMoment1), ZERO_R);
  const retrigger = classes
    .filter((c) => c.award > 0)
    .reduce((acc, c) => add(acc, c.probability), ZERO_R);
  const lastNonZero = (h: WinHistogram): number => {
    for (let w = h.maxWin; w > 0; w -= 1) if (h.counts.some((b) => (b[w] ?? 0) > 0)) return w;
    return 0;
  };

  return {
    totalBet: B,
    base: {
      combinations: N,
      expectedWin: expectedBase,
      hitFrequency: rational(winningCombinations(base), N),
      triggerProbability: rational(triggers, N),
      triggerByAward,
      maxWin: lastNonZero(base),
    },
    free: {
      combinations: BigInt(free.combinations),
      expectedSpinWin: freeMoments,
      retriggerProbability: retrigger,
      maxSpinWin: lastNonZero(free),
    },
    feature,
    round: {
      expectedWin,
      rtp: div(expectedWin, bR),
      rtpBase: div(expectedBase, bR),
      rtpFeature: div(expectedFeature, bR),
      variance,
      standardDeviation: Math.sqrt(toNumber(variance)),
      hitFrequency: rational(roundHits, N),
      expectedFreeSpinsPerTrigger: triggers > 0n ? div(spinsSum, rational(triggers)) : ZERO_R,
    },
    baseDistribution: winDistribution(base),
  };
}

/** Exact fraction plus a rounded decimal, for reports. */
export const describeRational = (r: Rational, digits = 6): { exact: string; approx: number } => ({
  exact: toFractionString(r),
  approx: Number(toNumber(r).toFixed(digits)),
});
