import { ZERO_R, add, mul, rational } from "../rational.js";
import type { Rational } from "../rational.js";

/**
 * Exact moments of the free-spins feature as a finite Markov chain.
 *
 * State: (n, r) = (spins remaining, retriggers used). Each free spin
 * independently falls into an outcome class j with probability p_j; class j
 * adds `award_j` spins (0 for no retrigger). Let w be the spin's win.
 *
 *   next(n, r, j) = (n − 1 + award_j, r + 1)   if award_j > 0 and r < R
 *                   (n − 1, r)                  otherwise (no or capped retrigger)
 *
 * With F(n, r) the total remaining feature win and S1_j = E[w · 1{j}],
 * S2_j = E[w² · 1{j}] (unconditional, so classes need not be divided out):
 *
 *   E[F(n,r)]  = Σ_j S1_j + p_j · E[F(next)]
 *   E[F(n,r)²] = Σ_j S2_j + 2 · S1_j · E[F(next)] + p_j · E[F(next)²]
 *
 * The second line uses that, given the class j, the spin's win and the rest of
 * the feature are independent (later spins use fresh reel stops). E[F(0, r)] =
 * E[F(0, r)²] = 0. Every transition decreases n or increases r, and r ≤ R, so
 * the chain terminates and the recursion is evaluated bottom-up: r from R down
 * to 0, n upwards. The expected number of spins is the same recursion with w = 1.
 */

export interface SpinClass {
  /** Free spins this outcome adds (0 = no retrigger). */
  readonly award: number;
  /** p_j = P(class j). */
  readonly probability: Rational;
  /** S1_j = E[w · 1{class j}]. */
  readonly winMoment1: Rational;
  /** S2_j = E[w² · 1{class j}]. */
  readonly winMoment2: Rational;
}

export interface FeatureMoments {
  /** E[number of free spins played]. */
  readonly spins: Rational;
  /** E[F], total feature win in coins. */
  readonly win: Rational;
  /** E[F²]. */
  readonly winSquared: Rational;
}

export function featureMoments(
  classes: readonly SpinClass[],
  maxRetriggers: number,
  initialAward: number,
): FeatureMoments {
  if (!Number.isInteger(initialAward) || initialAward < 1)
    throw new RangeError("initialAward must be ≥ 1");
  const maxAward = Math.max(initialAward, ...classes.map((c) => c.award));
  const R = maxRetriggers;
  // Reachable remaining counts at retrigger level r are ≤ (r + 1) · maxAward.
  const limit = (r: number): number => (r + 1) * maxAward;

  type Row = { spins: Rational; m1: Rational; m2: Rational }[];
  const table: Row[] = new Array<Row>(R + 1);

  for (let r = R; r >= 0; r -= 1) {
    const row: Row = [{ spins: ZERO_R, m1: ZERO_R, m2: ZERO_R }];
    for (let n = 1; n <= limit(r); n += 1) {
      let spins = ZERO_R;
      let m1 = ZERO_R;
      let m2 = ZERO_R;
      for (const c of classes) {
        const retrigger = c.award > 0 && r < R;
        const next = retrigger ? table[r + 1]?.[n - 1 + c.award] : row[n - 1];
        if (next === undefined) throw new Error(`Unreachable state (${n}, ${r})`);
        spins = add(spins, add(c.probability, mul(c.probability, next.spins)));
        m1 = add(m1, add(c.winMoment1, mul(c.probability, next.m1)));
        m2 = add(
          m2,
          add(
            c.winMoment2,
            add(mul(rational(2n), mul(c.winMoment1, next.m1)), mul(c.probability, next.m2)),
          ),
        );
      }
      row.push({ spins, m1, m2 });
    }
    table[r] = row;
  }

  const start = table[0]?.[initialAward];
  if (start === undefined) throw new Error("Initial state out of range");
  return { spins: start.spins, win: start.m1, winSquared: start.m2 };
}
