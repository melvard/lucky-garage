import type { Model } from "../model.js";
import { ZERO_R, add, div, mul, rational } from "../rational.js";
import type { Rational } from "../rational.js";
import { analyticExpectation } from "./analytic.js";
import { featureMoments } from "./feature-chain.js";
import type { SpinClass } from "./feature-chain.js";

/**
 * Exact round RTP without enumeration, fast enough to recompute on every
 * studio edit (milliseconds, independent of strip length).
 *
 * The base spin's expectation and the distribution of its scatter count K come
 * from {@link analyticExpectation}. A trigger with award a starts the feature;
 * the number of free spins played, N_a, is a stopping time for the i.i.d.
 * sequence of free spins (whether spin i+1 happens depends only on spins
 * 1…i), so by Wald's identity
 *
 *   E[F_a] = E[N_a] · E[free spin win]
 *
 * E[N_a] is the free-spins Markov chain ({@link featureMoments}) evaluated with
 * the free-mode scatter classes and w = 1. Then
 *
 *   E[W] = E[base spin] + Σ_k P(K = k) · E[F_{a_k}],   RTP = E[W] / B.
 *
 * It needs no joint win/scatter distribution, so it does not give variance or
 * hit frequency; those need the enumeration (`exactStatistics`). The two agree
 * exactly on RTP (tested).
 */
export interface AnalyticRound {
  readonly totalBet: number;
  readonly rtp: Rational;
  readonly rtpBase: Rational;
  readonly rtpFeature: Rational;
  /** P(a base spin awards free spins). */
  readonly triggerProbability: Rational;
  /** E[free spins played | feature triggered]. */
  readonly expectedFreeSpinsPerTrigger: Rational;
  /** Expected win of one free spin, coins (multiplier applied). */
  readonly expectedFreeSpinWin: Rational;
  /** E[free spins played per round] = P(trigger) · E[spins | trigger]. */
  readonly expectedFreeSpinsPerRound: Rational;
  /** E[N_a] by initial award a. */
  readonly spinsByAward: ReadonlyMap<number, Rational>;
}

function awardFor(model: Model, scatterCount: number): number {
  return scatterCount >= model.freeSpins.triggerCount
    ? (model.freeSpins.awards[Math.min(scatterCount, model.reels)] ?? 0)
    : 0;
}

/**
 * Free-spin outcome classes by the spins they add, from the analytic scatter
 * distribution. Win moments are zero: enough for the chain's spin counts
 * and length distribution, not for win moments.
 */
export function analyticFreeSpinClasses(
  model: Model,
  free = analyticExpectation(model, "free"),
): SpinClass[] {
  const byAward = new Map<number, Rational>();
  free.scatterDistribution.forEach((p, k) => {
    const award = awardFor(model, k);
    byAward.set(award, add(byAward.get(award) ?? ZERO_R, p));
  });
  return [...byAward]
    .sort(([a], [b]) => a - b)
    .map(([award, probability]) => ({
      award,
      probability,
      winMoment1: ZERO_R,
      winMoment2: ZERO_R,
    }));
}

export function analyticRound(model: Model): AnalyticRound {
  const base = analyticExpectation(model, "base");
  const free = analyticExpectation(model, "free");
  const classes = analyticFreeSpinClasses(model, free);

  const spinsByAward = new Map<number, Rational>();
  let featureWin = ZERO_R;
  let triggerProbability = ZERO_R;
  let spinsSum = ZERO_R;
  base.scatterDistribution.forEach((p, k) => {
    const award = awardFor(model, k);
    if (award === 0 || p.num === 0n) return;
    let spins = spinsByAward.get(award);
    if (spins === undefined) {
      spins = featureMoments(classes, model.freeSpins.maxRetriggers, award).spins;
      spinsByAward.set(award, spins);
    }
    triggerProbability = add(triggerProbability, p);
    spinsSum = add(spinsSum, mul(p, spins));
    featureWin = add(featureWin, mul(p, mul(spins, free.spin)));
  });

  const B = rational(model.lineCount);
  const rtpBase = div(base.spin, B);
  const rtpFeature = div(featureWin, B);
  return {
    totalBet: model.lineCount,
    rtp: add(rtpBase, rtpFeature),
    rtpBase,
    rtpFeature,
    triggerProbability,
    expectedFreeSpinsPerTrigger:
      triggerProbability.num === 0n ? ZERO_R : div(spinsSum, triggerProbability),
    expectedFreeSpinWin: free.spin,
    expectedFreeSpinsPerRound: spinsSum,
    spinsByAward,
  };
}
