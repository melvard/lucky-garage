import type { GameMode, SymbolId } from "@lucky-garage/domain";
import type { Model } from "./model.js";

/**
 * Reel stops and visible windows.
 *
 * A *stop* is a position on a circular reel strip. Convention: the stop is the
 * strip index shown in the TOP row; the rows below show the following
 * positions, wrapping from the last position back to 0.
 *
 *   strip = [A, B, C, D, E], rows = 3
 *   stop 0 → [A, B, C]      stop 3 → [D, E, A]      stop 4 → [E, A, B]
 */

/** Symbol indices by reel then row: `grid[reel][row]`, row 0 = top. */
export type Grid = readonly (readonly number[])[];

/** Maps any integer onto a valid position of a circular strip of `length`. */
export const normalizeStop = (stop: number, length: number): number =>
  ((stop % length) + length) % length;

/** The `rows` symbols visible on one reel stopped at `stop`. */
export function stripWindow(strip: ArrayLike<number>, stop: number, rows: number): number[] {
  const out: number[] = [];
  for (let r = 0; r < rows; r += 1) {
    out.push(strip[normalizeStop(stop + r, strip.length)] ?? -1);
  }
  return out;
}

/** The full visible window for one stop per reel. Stops must be in range. */
export function windowAt(model: Model, mode: GameMode, stops: readonly number[]): Grid {
  const strips = model.strips[mode];
  if (stops.length !== model.reels) {
    throw new RangeError(`Expected ${model.reels} stops, got ${stops.length}`);
  }
  return stops.map((stop, reel) => {
    const strip = strips[reel];
    if (strip === undefined || !Number.isInteger(stop) || stop < 0 || stop >= strip.length) {
      throw new RangeError(
        `Stop ${stop} is outside reel ${reel + 1} (length ${strip?.length ?? 0})`,
      );
    }
    return stripWindow(strip, stop, model.rows);
  });
}

export const gridToIds = (model: Model, grid: Grid): SymbolId[][] =>
  grid.map((column) => column.map((i) => symbolIdAt(model, i)));

/** Builds a grid from symbol ids (reel-major). Used for documented examples and tests. */
export function gridFromIds(model: Model, ids: readonly (readonly string[])[]): Grid {
  if (ids.length !== model.reels) throw new RangeError(`Expected ${model.reels} reels`);
  return ids.map((column, reel) => {
    if (column.length !== model.rows) {
      throw new RangeError(`Reel ${reel + 1} must have ${model.rows} rows`);
    }
    return column.map((id) => {
      const i = model.indexOf.get(id as SymbolId);
      if (i === undefined) throw new RangeError(`Unknown symbol "${id}"`);
      return i;
    });
  });
}

export function symbolIdAt(model: Model, index: number): SymbolId {
  const def = model.symbols[index];
  if (def === undefined) throw new RangeError(`No symbol at index ${index}`);
  return def.id;
}
