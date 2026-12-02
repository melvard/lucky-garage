import { minCircularGap } from "@lucky-garage/domain";
import type { GameConfig, SymbolId } from "@lucky-garage/domain";

/** Reel strip statistics and window preview for the reel editor. */

export interface Occurrence {
  readonly id: SymbolId;
  readonly count: number;
  /** count / strip length: the probability of the symbol in any one row. */
  readonly share: number;
}

export function occurrences(config: GameConfig, strip: readonly SymbolId[]): Occurrence[] {
  return config.symbols.map((symbol) => {
    const count = strip.filter((id) => id === symbol.id).length;
    return { id: symbol.id, count, share: strip.length === 0 ? 0 : count / strip.length };
  });
}

/** Normalises a stop into [0, length) (circular). */
export const wrap = (position: number, length: number): number =>
  ((position % length) + length) % length;

/** The `rows` symbols shown when the reel stops at `stop` (top row first), wrapping around. */
export function windowAt(strip: readonly SymbolId[], stop: number, rows: number): SymbolId[] {
  if (strip.length === 0) return [];
  return Array.from({ length: rows }, (_, r) => strip[wrap(stop + r, strip.length)] as SymbolId);
}

/** Smallest circular gap between scatters on a strip (null if fewer than two). */
export function scatterGap(config: GameConfig, strip: readonly SymbolId[]): number | null {
  const scatter = config.symbols.find((s) => s.kind === "scatter");
  return scatter === undefined ? null : minCircularGap(strip, scatter.id);
}
