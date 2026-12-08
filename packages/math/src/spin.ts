import type { GameMode, SymbolId } from "@lucky-garage/domain";
import { evaluateLines } from "./lines.js";
import type { LineWin, Position } from "./lines.js";
import type { Model } from "./model.js";
import { gridToIds, windowAt } from "./window.js";
import type { Grid } from "./window.js";

/**
 * Spin evaluation: line wins + scatter evaluation + mode multiplier.
 *
 * Scatter rules (docs/GAME_RULES.md §Scatter):
 * - Scatters count anywhere in the window, independently of paylines.
 * - Scatter pay = scatterPays[count] × total bet, in coins.
 * - `triggerCount` or more scatters award free spins (`awards[count]`). In free
 *   spins this is a retrigger; whether it is applied is decided by the feature
 *   state machine (retrigger cap), not here.
 * - Counts above the number of reels are evaluated as the number of reels (only
 *   possible in hand-built windows; strip validation guarantees ≤ 1 scatter per
 *   reel in real spins).
 *
 * Multiplier: in free spins every win (lines and scatter) is multiplied.
 *
 * Sticky wilds (ADR-0060): in free spins a held cell shows the wild whatever
 * its reel stopped on. The window, and therefore every win and the scatter
 * count, is evaluated after the held wilds are placed.
 */

export interface ScatterResult {
  readonly count: number;
  readonly positions: readonly Position[];
  /** Pay in coins, before the multiplier. */
  readonly pay: number;
  /** Free spins this window awards (0 if below the trigger count). */
  readonly freeSpinsAwarded: number;
}

export interface SpinEvaluation {
  readonly mode: GameMode;
  readonly window: readonly (readonly SymbolId[])[];
  readonly lineWins: readonly LineWin[];
  readonly scatter: ScatterResult;
  readonly multiplier: number;
  /** Total win in coins after the multiplier. */
  readonly totalWin: number;
}

export interface SpinResult extends SpinEvaluation {
  readonly stops: readonly number[];
  /** Cells held as wilds during this spin (sticky wilds); absent when none. */
  readonly sticky?: readonly Position[];
}

export function evaluateScatter(model: Model, grid: Grid): ScatterResult {
  const positions: Position[] = [];
  grid.forEach((column, reel) => {
    column.forEach((symbol, row) => {
      if (symbol === model.scatter) positions.push([reel, row]);
    });
  });
  const count = positions.length;
  const capped = Math.min(count, model.reels);
  const { triggerCount, awards } = model.freeSpins;
  return {
    count,
    positions,
    pay: (model.scatterPays[capped] ?? 0) * model.lineCount,
    freeSpinsAwarded: count >= triggerCount ? (awards[capped] ?? 0) : 0,
  };
}

export function multiplierFor(model: Model, mode: GameMode): number {
  return mode === "free" ? model.freeSpins.multiplier : 1;
}

/** Evaluates an explicit window (no reel stops involved). */
export function evaluateGrid(model: Model, mode: GameMode, grid: Grid): SpinEvaluation {
  const lineWins = evaluateLines(model, grid);
  const scatter = evaluateScatter(model, grid);
  const multiplier = multiplierFor(model, mode);
  const base = lineWins.reduce((total, win) => total + win.pay, 0) + scatter.pay;
  return {
    mode,
    window: gridToIds(model, grid),
    lineWins,
    scatter,
    multiplier,
    totalWin: base * multiplier,
  };
}

/**
 * Evaluates the window produced by one stop per reel on the mode's reel set,
 * with the wilds held at `sticky` placed over it (free spins only).
 */
export function evaluateSpin(
  model: Model,
  mode: GameMode,
  stops: readonly number[],
  sticky: readonly Position[] = [],
): SpinResult {
  const grid = windowAt(model, mode, stops);
  if (sticky.length === 0) return { ...evaluateGrid(model, mode, grid), stops: [...stops] };
  if (mode !== "free") throw new RangeError("Wilds are held only during free spins");
  const held = grid.map((column) => [...column]);
  for (const [reel, row] of sticky) {
    const column = held[reel];
    if (column === undefined || row < 0 || row >= model.rows || !Number.isInteger(row)) {
      throw new RangeError(`Held wild at (${reel}, ${row}) is outside the window`);
    }
    column[row] = model.wild;
  }
  return {
    ...evaluateGrid(model, mode, held),
    stops: [...stops],
    sticky: sticky.map(([reel, row]) => [reel, row] as const),
  };
}

/** Cells of the window that show the wild, reel by reel, top row first. */
export function wildPositions(model: Model, window: readonly (readonly SymbolId[])[]): Position[] {
  const wild = model.symbols[model.wild]?.id;
  const out: Position[] = [];
  window.forEach((column, reel) => {
    column.forEach((id, row) => {
      if (id === wild) out.push([reel, row]);
    });
  });
  return out;
}
