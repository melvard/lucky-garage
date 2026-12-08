import type { GameMode } from "@lucky-garage/domain";
import type { Model } from "../model.js";

/**
 * Precomputed lookup tables and an allocation-free spin evaluator for
 * exhaustive enumeration and Monte Carlo.
 *
 * `evaluateFast` implements exactly the rules of `evaluateLine` /
 * `evaluateGrid` (docs/MATHEMATICAL_MODEL.md §5–9) but returns only the total
 * win and scatter count, without building result objects. A property test
 * asserts both evaluators agree on random windows.
 */
export interface FastTables {
  readonly mode: GameMode;
  readonly reels: number;
  readonly rows: number;
  /** Strip length per reel. */
  readonly lengths: readonly number[];
  /** `windows[reel][stop * rows + row]` = symbol index visible at that row. */
  readonly windows: readonly Uint8Array[];
  /** `scatters[reel][stop]` = number of scatters visible on the reel (0 or 1). */
  readonly scatters: readonly Uint8Array[];
  /** `lineRows[line * reels + reel]` = row of the payline on that reel. */
  readonly lineRows: Uint8Array;
  readonly lineCount: number;
  /** `pays[symbol * (reels + 1) + count]` line pays in coins. */
  readonly pays: Int32Array;
  readonly isRegular: Uint8Array;
  readonly wild: number;
  readonly scatter: number;
  /** Scatter pay in coins (already × total bet) by scatter count, 0..reels. */
  readonly scatterCoins: Int32Array;
  readonly multiplier: number;
}

export function buildTables(model: Model, mode: GameMode): FastTables {
  const { reels, rows } = model;
  const strips = model.strips[mode];
  const windows = strips.map((strip) => {
    const w = new Uint8Array(strip.length * rows);
    for (let stop = 0; stop < strip.length; stop += 1) {
      for (let row = 0; row < rows; row += 1) {
        w[stop * rows + row] = strip[(stop + row) % strip.length] ?? 0;
      }
    }
    return w;
  });
  const scatters = windows.map((w, reel) => {
    const length = strips[reel]?.length ?? 0;
    const s = new Uint8Array(length);
    for (let stop = 0; stop < length; stop += 1) {
      let count = 0;
      for (let row = 0; row < rows; row += 1)
        if (w[stop * rows + row] === model.scatter) count += 1;
      s[stop] = count;
    }
    return s;
  });
  const lineRows = new Uint8Array(model.lineCount * reels);
  model.paylines.forEach((line, l) => {
    for (let r = 0; r < reels; r += 1) lineRows[l * reels + r] = line.rows[r] ?? 0;
  });
  const pays = new Int32Array(model.symbols.length * (reels + 1));
  model.linePays.forEach((p, s) => {
    pays.set(p, s * (reels + 1));
  });
  const multiplier = mode === "free" ? model.freeSpins.multiplier : 1;
  const scatterCoins = Int32Array.from(model.scatterPays, (p) => p * model.lineCount);
  return {
    mode,
    reels,
    rows,
    lengths: strips.map((s) => s.length),
    windows,
    scatters,
    lineRows,
    lineCount: model.lineCount,
    pays,
    isRegular: Uint8Array.from(model.kinds, (k) => (k === 0 ? 1 : 0)),
    wild: model.wild,
    scatter: model.scatter,
    scatterCoins,
    multiplier,
  };
}

/** Upper bound of a single spin's win in coins (for histogram sizing). */
export function maxSpinWin(t: FastTables): number {
  let maxPay = 0;
  for (const p of t.pays) maxPay = Math.max(maxPay, p);
  let maxScatter = 0;
  for (const p of t.scatterCoins) maxScatter = Math.max(maxScatter, p);
  return t.multiplier * (t.lineCount * maxPay + maxScatter);
}

/**
 * Total win (coins, multiplier applied) of the window at `stops`. Writes the
 * scatter count into `out[0]`. `stops` must be valid positions.
 */
export function evaluateFast(t: FastTables, stops: ArrayLike<number>, out: Int32Array): number {
  const { reels, rows, windows, lineRows, pays, isRegular, wild } = t;
  const stride = reels + 1;
  // Base offsets of each reel's visible window.
  const b0 = (stops[0] ?? 0) * rows;
  const b1 = (stops[1] ?? 0) * rows;
  const b2 = (stops[2] ?? 0) * rows;
  const b3 = (stops[3] ?? 0) * rows;
  const b4 = (stops[4] ?? 0) * rows;
  const w0 = windows[0] as Uint8Array;
  const w1 = windows[1] as Uint8Array;
  const w2 = windows[2] as Uint8Array;
  const w3 = windows[3] as Uint8Array;
  const w4 = windows[4] as Uint8Array;

  let total = 0;
  for (let l = 0, o = 0; l < t.lineCount; l += 1, o += reels) {
    const x0 = w0[b0 + (lineRows[o] as number)] as number;
    const x1 = w1[b1 + (lineRows[o + 1] as number)] as number;
    const x2 = w2[b2 + (lineRows[o + 2] as number)] as number;
    const x3 = w3[b3 + (lineRows[o + 3] as number)] as number;
    const x4 = w4[b4 + (lineRows[o + 4] as number)] as number;
    total += lineWinOf(x0, x1, x2, x3, x4, wild, isRegular, pays, stride);
  }

  const scatterCount =
    (t.scatters[0]?.[stops[0] ?? 0] ?? 0) +
    (t.scatters[1]?.[stops[1] ?? 0] ?? 0) +
    (t.scatters[2]?.[stops[2] ?? 0] ?? 0) +
    (t.scatters[3]?.[stops[3] ?? 0] ?? 0) +
    (t.scatters[4]?.[stops[4] ?? 0] ?? 0);
  out[0] = scatterCount;
  total += t.scatterCoins[Math.min(scatterCount, reels)] ?? 0;
  return total * t.multiplier;
}

/**
 * Bit of a window cell in a held-wild mask: `1 << (reel * rows + row)`.
 * Five reels of three rows fit in 15 bits.
 */
export const cellBit = (rows: number, reel: number, row: number): number =>
  1 << (reel * rows + row);

/**
 * `evaluateFast` with the wilds of `held` placed over the window (sticky
 * wilds, ADR-0060). Writes the scatter count into `out[0]` and the mask of
 * every cell showing a wild afterwards (held or landed) into `out[1]`.
 * `cells` is scratch space of at least reels × rows entries.
 */
export function evaluateFastHeld(
  t: FastTables,
  stops: ArrayLike<number>,
  held: number,
  out: Int32Array,
  cells: Uint8Array,
): number {
  const { reels, rows, windows, lineRows, pays, isRegular, wild, scatter } = t;
  const stride = reels + 1;
  let scatterCount = 0;
  let wilds = 0;
  for (let reel = 0, i = 0; reel < reels; reel += 1) {
    const w = windows[reel] as Uint8Array;
    const b = (stops[reel] ?? 0) * rows;
    for (let row = 0; row < rows; row += 1, i += 1) {
      const symbol = (held >> i) & 1 ? wild : (w[b + row] as number);
      cells[i] = symbol;
      if (symbol === wild) wilds |= 1 << i;
      else if (symbol === scatter) scatterCount += 1;
    }
  }
  let total = 0;
  for (let l = 0, o = 0; l < t.lineCount; l += 1, o += reels) {
    total += lineWinOf(
      cells[lineRows[o] as number] as number,
      cells[rows + (lineRows[o + 1] as number)] as number,
      cells[2 * rows + (lineRows[o + 2] as number)] as number,
      cells[3 * rows + (lineRows[o + 3] as number)] as number,
      cells[4 * rows + (lineRows[o + 4] as number)] as number,
      wild,
      isRegular,
      pays,
      stride,
    );
  }
  out[0] = scatterCount;
  out[1] = wilds;
  total += t.scatterCoins[Math.min(scatterCount, reels)] ?? 0;
  return total * t.multiplier;
}

/** Line win of five symbols (rules of `evaluateLine`). Exported for analytic use. */
export function lineWinOf(
  x0: number,
  x1: number,
  x2: number,
  x3: number,
  x4: number,
  wild: number,
  isRegular: Uint8Array,
  pays: Int32Array,
  stride: number,
): number {
  // Wild run from reel 1.
  let wildRun = 0;
  if (x0 === wild) {
    wildRun = 1;
    if (x1 === wild) {
      wildRun = 2;
      if (x2 === wild) {
        wildRun = 3;
        if (x3 === wild) {
          wildRun = 4;
          if (x4 === wild) wildRun = 5;
        }
      }
    }
  }
  const wildPay = wildRun > 0 ? (pays[wild * stride + wildRun] as number) : 0;
  if (wildRun === 5) return wildPay;

  const target =
    wildRun === 0 ? x0 : wildRun === 1 ? x1 : wildRun === 2 ? x2 : wildRun === 3 ? x3 : x4;
  if (isRegular[target] !== 1) return wildPay;
  let count = wildRun + 1;
  if (count === 1) {
    if (x1 === target || x1 === wild) count = 2;
  }
  if (count === 2) {
    if (x2 === target || x2 === wild) count = 3;
  }
  if (count === 3) {
    if (x3 === target || x3 === wild) count = 4;
  }
  if (count === 4) {
    if (x4 === target || x4 === wild) count = 5;
  }
  const symbolPay = pays[target * stride + count] as number;
  return symbolPay >= wildPay ? symbolPay : wildPay;
}
