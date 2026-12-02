/**
 * Reel motion as pure functions.
 *
 * A reel's position `p` is the (fractional) strip index shown in the top
 * row. Spinning moves `p` downwards through the real strip, in strip order,
 * and stops exactly on the stop decided by the service, so the symbols that
 * pass by are the configured strip and the final window is the authoritative
 * one. There is no anticipation delay or slowdown that depends on the
 * outcome: every spin uses the same timing (docs/GAME_RULES.md, fair play).
 */

export interface SpinTiming {
  /** Duration of reel 1's spin. */
  readonly baseMs: number;
  /** Extra duration for each following reel (left-to-right stop order). */
  readonly staggerMs: number;
  /** Minimum number of symbols a reel travels before stopping. */
  readonly minSymbols: number;
}

export const NORMAL_TIMING: SpinTiming = { baseMs: 900, staggerMs: 180, minSymbols: 18 };
export const REDUCED_MOTION_TIMING: SpinTiming = { baseMs: 250, staggerMs: 60, minSymbols: 3 };
/** Turbo: shorter, but like every timing it never depends on the outcome. */
export const TURBO_TIMING: SpinTiming = { baseMs: 420, staggerMs: 70, minSymbols: 9 };

export const mod = (value: number, length: number): number => ((value % length) + length) % length;

/**
 * Distance in symbols to travel downwards from `from` to land on `target`,
 * at least `minSymbols`. Downwards means the index decreases (earlier strip
 * entries enter from the top).
 */
export function travelDistance(
  from: number,
  target: number,
  length: number,
  minSymbols: number,
): number {
  const base = mod(Math.round(from) - target, length);
  const extraTurns = Math.max(0, Math.ceil((minSymbols - base) / length));
  return base + extraTurns * length;
}

export function spinDuration(reel: number, timing: SpinTiming): number {
  return timing.baseMs + reel * timing.staggerMs;
}

/** Position at progress `t` ∈ [0, 1] (already eased). Ends exactly on `from - distance`. */
export function positionAt(from: number, distance: number, t: number): number {
  return from - distance * t;
}

export interface VisibleSymbol {
  /** Index into the strip. */
  readonly index: number;
  /** Row offset of this symbol's top edge, in cells (can be negative while moving). */
  readonly offset: number;
}

/** The `rows + 1` strip entries that cover the window at position `p`. */
export function visibleSymbols(p: number, length: number, rows: number): VisibleSymbol[] {
  const top = Math.floor(p);
  const fraction = p - top;
  return Array.from({ length: rows + 1 }, (_, i) => ({
    index: mod(top + i, length),
    offset: i - fraction,
  }));
}
