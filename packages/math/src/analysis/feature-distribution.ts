import { ONE_R, ZERO_R, add, mul } from "../rational.js";
import type { Rational } from "../rational.js";
import type { SpinClass } from "./feature-chain.js";

/**
 * Exact distribution of the free-spins feature's length: how many free spins
 * are played in total and how many retriggers are used, for an initial award.
 *
 * Forward propagation over the chain states (n remaining, r retriggers used,
 * s played): every step plays one spin and moves to
 * (n − 1 + award_j, r + 1) with probability p_j when award_j > 0 and r < R,
 * else to (n − 1, r). Mass reaching n = 0 is absorbed. The state space is
 * finite (n ≤ (R + 1) · max award, r ≤ R), so the loop ends.
 */
export interface FeatureDistribution {
  /** P(total spins played = s), sorted by s. */
  readonly spins: readonly (readonly [spins: number, probability: Rational])[];
  /** P(retriggers used = r), r = 0..R. */
  readonly retriggers: readonly Rational[];
}

export function featureDistribution(
  classes: readonly SpinClass[],
  maxRetriggers: number,
  initialAward: number,
): FeatureDistribution {
  if (!Number.isInteger(initialAward) || initialAward < 1)
    throw new RangeError("initialAward must be ≥ 1");
  const key = (n: number, r: number, s: number): string => `${n}|${r}|${s}`;
  let frontier = new Map<string, { n: number; r: number; s: number; p: Rational }>([
    [key(initialAward, 0, 0), { n: initialAward, r: 0, s: 0, p: ONE_R }],
  ]);
  const spins = new Map<number, Rational>();
  const retriggers = Array.from({ length: maxRetriggers + 1 }, () => ZERO_R);
  while (frontier.size > 0) {
    const next = new Map<string, { n: number; r: number; s: number; p: Rational }>();
    const push = (n: number, r: number, s: number, p: Rational): void => {
      if (p.num === 0n) return;
      if (n === 0) {
        spins.set(s, add(spins.get(s) ?? ZERO_R, p));
        retriggers[r] = add(retriggers[r] ?? ZERO_R, p);
        return;
      }
      const k = key(n, r, s);
      const existing = next.get(k);
      next.set(k, { n, r, s, p: existing ? add(existing.p, p) : p });
    };
    for (const state of frontier.values()) {
      for (const c of classes) {
        const p = mul(state.p, c.probability);
        if (c.award > 0 && state.r < maxRetriggers)
          push(state.n - 1 + c.award, state.r + 1, state.s + 1, p);
        else push(state.n - 1, state.r, state.s + 1, p);
      }
    }
    frontier = next;
  }
  return {
    spins: [...spins].sort(([a], [b]) => a - b),
    retriggers,
  };
}
