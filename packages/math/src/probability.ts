import type { GameMode, SymbolId } from "@lucky-garage/domain";
import type { Model } from "./model.js";
import { rational } from "./rational.js";
import type { Rational } from "./rational.js";

/**
 * Elementary probability of the reel model.
 *
 * Each reel stops independently and uniformly: P(stop = i) = 1 / L, where L is
 * the strip length. A symbol that occupies c of the L positions therefore
 * appears in any given row with probability c / L, and a complete stop vector
 * has probability 1 / (L₁ · L₂ · … · L₅).
 */

function strip(model: Model, mode: GameMode, reel: number): Uint8Array {
  const s = model.strips[mode][reel];
  if (s === undefined) throw new RangeError(`No reel ${reel + 1}`);
  return s;
}

/** Occurrences of each symbol on a strip, by symbol id (absent symbols omitted). */
export function symbolCounts(model: Model, mode: GameMode, reel: number): Map<SymbolId, number> {
  const counts = new Map<SymbolId, number>();
  for (const index of strip(model, mode, reel)) {
    const id = model.symbols[index]?.id;
    if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/** P(stop = i) for any position i of the reel. */
export const stopProbability = (model: Model, mode: GameMode, reel: number): Rational =>
  rational(1n, BigInt(strip(model, mode, reel).length));

/** P(symbol appears in a given row of the reel) = occurrences / length. */
export function symbolProbability(
  model: Model,
  mode: GameMode,
  reel: number,
  symbol: SymbolId,
): Rational {
  const s = strip(model, mode, reel);
  return rational(BigInt(symbolCounts(model, mode, reel).get(symbol) ?? 0), BigInt(s.length));
}

/** Number of distinct, equally likely stop vectors: L₁ · L₂ · … · L₅. */
export function combinationCount(model: Model, mode: GameMode): bigint {
  return model.strips[mode].reduce((product, s) => product * BigInt(s.length), 1n);
}

/** Probability of one specific stop vector. */
export const stopVectorProbability = (model: Model, mode: GameMode): Rational =>
  rational(1n, combinationCount(model, mode));
