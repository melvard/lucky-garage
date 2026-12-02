import type { GameMode } from "@lucky-garage/domain";
import type { Model } from "../model.js";
import { rational } from "../rational.js";
import type { Rational } from "../rational.js";
import { buildTables, lineWinOf } from "./tables.js";

/**
 * Analytical (non-enumerative) expectation of a single spin.
 *
 * Because each reel stops uniformly on a circular strip, the symbol shown in
 * ANY fixed row of reel r has the same distribution: P(x) = c_r(x) / L_r. Reels
 * are independent, so the expected win of one payline is
 *
 *   E[line] = Σ_{x₁…x₅} lineWin(x₁…x₅) · Π_r c_r(x_r) / L_r
 *
 * which is identical for every payline. By linearity of expectation (which
 * holds even though lines share positions):
 *
 *   E[spin] = m · ( lineCount · E[line] + Σ_k P(K = k) · scatterPay(k) · B )
 *
 * where K, the number of visible scatters, is a sum of independent per-reel
 * indicators with P(scatter on reel r) = rows · c_r(scatter) / L_r (scatters
 * are at least `rows` apart, so a window never holds two). Its distribution is
 * computed by convolution over the reels.
 *
 * This takes 11⁵ weighted symbol tuples instead of 36⁵ stop vectors, and is an
 * independent cross-check of exhaustive enumeration: both must agree exactly.
 */

export interface AnalyticExpectation {
  readonly mode: GameMode;
  /** Expected win of one payline (before multiplier), coins. */
  readonly perLine: Rational;
  /** P(K = k) for k = 0..reels. */
  readonly scatterDistribution: readonly Rational[];
  /** Expected scatter win (before multiplier), coins. */
  readonly scatterWin: Rational;
  /** Expected total spin win (multiplier applied), coins. */
  readonly spin: Rational;
}

export function analyticExpectation(model: Model, mode: GameMode): AnalyticExpectation {
  const t = buildTables(model, mode);
  const strips = model.strips[mode];
  const symbolCount = model.symbols.length;
  const stride = model.reels + 1;

  // Occurrence counts per reel.
  const counts = strips.map((strip) => {
    const c = new Array<number>(symbolCount).fill(0);
    for (const s of strip) c[s] = (c[s] ?? 0) + 1;
    return c;
  });
  const present = counts.map((c) => c.flatMap((n, s) => (n > 0 ? [s] : [])));
  const [p0 = [], p1 = [], p2 = [], p3 = [], p4 = []] = present;
  const [c0 = [], c1 = [], c2 = [], c3 = [], c4 = []] = counts;

  // Σ lineWin · Π counts. Max ≈ 36⁵ · 4000 ≈ 2.4·10¹¹ < 2⁵³, so Number is exact.
  let weighted = 0;
  for (const x0 of p0) {
    const w0 = c0[x0] ?? 0;
    for (const x1 of p1) {
      const w1 = w0 * (c1[x1] ?? 0);
      for (const x2 of p2) {
        const w2 = w1 * (c2[x2] ?? 0);
        for (const x3 of p3) {
          const w3 = w2 * (c3[x3] ?? 0);
          for (const x4 of p4) {
            const pay = lineWinOf(x0, x1, x2, x3, x4, t.wild, t.isRegular, t.pays, stride);
            if (pay > 0) weighted += w3 * (c4[x4] ?? 0) * pay;
          }
        }
      }
    }
  }
  if (!Number.isSafeInteger(weighted))
    throw new RangeError("Line expectation exceeded exact range");
  const combinations = strips.reduce((product, s) => product * BigInt(s.length), 1n);
  const perLine = rational(BigInt(weighted), combinations);

  // Distribution of the scatter count: convolution of per-reel Bernoulli indicators.
  // Kept as integer weights over Π L to stay exact.
  let dist: bigint[] = [1n];
  strips.forEach((strip, reel) => {
    const visible = BigInt(model.rows * (counts[reel]?.[model.scatter] ?? 0));
    const length = BigInt(strip.length);
    const next = new Array<bigint>(dist.length + 1).fill(0n);
    dist.forEach((weight, k) => {
      next[k] = (next[k] ?? 0n) + weight * (length - visible);
      next[k + 1] = (next[k + 1] ?? 0n) + weight * visible;
    });
    dist = next;
  });
  const scatterDistribution = dist.map((w) => rational(w, combinations));
  const scatterWeighted = dist.reduce(
    (acc, w, k) => acc + w * BigInt(t.scatterCoins[Math.min(k, model.reels)] ?? 0),
    0n,
  );
  const scatterWin = rational(scatterWeighted, combinations);

  const spin = rational(
    BigInt(t.multiplier) * (BigInt(model.lineCount) * BigInt(weighted) + scatterWeighted),
    combinations,
  );
  return { mode, perLine, scatterDistribution, scatterWin, spin };
}
