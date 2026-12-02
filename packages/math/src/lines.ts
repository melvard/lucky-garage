import type { SymbolId } from "@lucky-garage/domain";
import { KIND_REGULAR } from "./model.js";
import type { CompiledPayline, Model } from "./model.js";
import { symbolIdAt } from "./window.js";
import type { Grid } from "./window.js";

/**
 * Payline evaluation.
 *
 * Rules (docs/GAME_RULES.md §Paylines):
 * 1. Lines pay left to right from the leftmost reel; matches must be consecutive.
 * 2. The paying symbol is the first non-wild symbol on the line. Wilds before
 *    and after it substitute for it.
 * 3. A scatter is never part of a line win: it ends the run (wilds do not
 *    substitute for it).
 * 4. A run of wilds from reel 1 can also pay as wilds. The line pays the HIGHER
 *    of the wild-run pay and the substituted-symbol pay. On a tie the
 *    substituted symbol is reported.
 * 5. Only the single highest win is paid per line.
 */

/** A grid position: [reel, row]. */
export type Position = readonly [reel: number, row: number];

export interface LineWin {
  readonly paylineId: number;
  readonly symbol: SymbolId;
  /** Consecutive matching symbols from reel 1. */
  readonly count: number;
  /** Pay in coins (multiples of the line bet), before any feature multiplier. */
  readonly pay: number;
  /** Whether at least one wild substituted in this win. */
  readonly withWild: boolean;
  readonly positions: readonly Position[];
}

/** Best win on one payline, or null if it pays nothing. */
export function evaluateLine(model: Model, grid: Grid, line: CompiledPayline): LineWin | null {
  const { reels, wild, kinds, linePays } = model;
  const at = (reel: number): number => grid[reel]?.[line.rows[reel] ?? 0] ?? -1;

  // Wild run from reel 1.
  let wildRun = 0;
  while (wildRun < reels && at(wildRun) === wild) wildRun += 1;
  const wildPay = wildRun > 0 ? (linePays[wild]?.[wildRun] ?? 0) : 0;

  // Substituted run: the first non-wild symbol, extended by matches and wilds.
  let symbolPay = 0;
  let symbolCount = 0;
  let target = -1;
  if (wildRun < reels) {
    target = at(wildRun);
    if (kinds[target] === KIND_REGULAR) {
      symbolCount = wildRun + 1;
      while (symbolCount < reels) {
        const s = at(symbolCount);
        if (s !== target && s !== wild) break;
        symbolCount += 1;
      }
      symbolPay = linePays[target]?.[symbolCount] ?? 0;
    }
  }

  if (wildPay === 0 && symbolPay === 0) return null;
  const useWild = wildPay > symbolPay;
  const count = useWild ? wildRun : symbolCount;
  const positions: Position[] = [];
  let withWild = false;
  for (let reel = 0; reel < count; reel += 1) {
    positions.push([reel, line.rows[reel] ?? 0]);
    if (at(reel) === wild) withWild = true;
  }
  return {
    paylineId: line.id,
    symbol: symbolIdAt(model, useWild ? wild : target),
    count,
    pay: useWild ? wildPay : symbolPay,
    withWild,
    positions,
  };
}

/** All winning lines, in payline order. */
export function evaluateLines(model: Model, grid: Grid): LineWin[] {
  const wins: LineWin[] = [];
  for (const line of model.paylines) {
    const win = evaluateLine(model, grid, line);
    if (win !== null) wins.push(win);
  }
  return wins;
}
