import type { ClipDef, Key, Track, TransformProp } from "./rig/types.js";

/**
 * Symbol animation clips, in the same data format as the mascot's, applied
 * to one part ("body", the symbol inside its cell; origin at the cell
 * centre). High symbols hop and wiggle, low symbols squash and stretch,
 * specials spin a little. Only symbols that are part of a paid win animate.
 */

const k = (t: number, v: number, ease?: Key["ease"]): Key =>
  ease === undefined ? { t, v } : { t, v, ease };
const tr = (prop: TransformProp, ...keys: Key[]): Track => ({ part: "body", prop, keys });

export const SYMBOL_CLIPS = {
  /** Living high symbols: hop with a squash on landing, then a wiggle. */
  winHigh: {
    id: "winHigh",
    duration: 900,
    loop: false,
    poster: 0,
    tracks: [
      tr("y", k(0, 0, "outCubic"), k(180, -22, "inCubic"), k(360, 0), k(900, 0)),
      tr("scaleX", k(0, 1), k(360, 1), k(440, 1.12, "outBack"), k(560, 1), k(900, 1)),
      tr("scaleY", k(0, 1), k(180, 1.06), k(360, 1), k(440, 0.88, "outBack"), k(560, 1), k(900, 1)),
      tr("rotation", k(0, 0), k(560, 0), k(640, 0.08), k(720, -0.08), k(800, 0.04), k(900, 0)),
    ],
  },
  /** Low symbols: squash and stretch twice. */
  winLow: {
    id: "winLow",
    duration: 700,
    loop: false,
    poster: 0,
    tracks: [
      tr("scaleX", k(0, 1), k(120, 1.14), k(260, 0.92), k(380, 1.08), k(520, 0.97), k(700, 1)),
      tr("scaleY", k(0, 1), k(120, 0.88), k(260, 1.1), k(380, 0.94), k(520, 1.03), k(700, 1)),
    ],
  },
  /** Wild and scatter: grow and rock. */
  winSpecial: {
    id: "winSpecial",
    duration: 1000,
    loop: false,
    poster: 0,
    tracks: [
      tr("scaleX", k(0, 1), k(250, 1.15, "outBack"), k(750, 1.15), k(1000, 1)),
      tr("scaleY", k(0, 1), k(250, 1.15, "outBack"), k(750, 1.15), k(1000, 1)),
      tr("rotation", k(0, 0), k(250, -0.12), k(500, 0.12), k(750, -0.06), k(1000, 0)),
    ],
  },
} as const satisfies Record<string, ClipDef>;

export type SymbolClipId = keyof typeof SYMBOL_CLIPS;

export function symbolClipFor(
  kind: "regular" | "wild" | "scatter",
  tier: "high" | "low" | "special",
): SymbolClipId {
  if (kind !== "regular") return "winSpecial";
  return tier === "high" ? "winHigh" : "winLow";
}

/**
 * Idle blinking of living symbols. Each cell blinks for `BLINK_MS` once per
 * `BLINK_PERIOD_MS`, offset by its position so the grid never blinks in
 * unison. Depends only on time and position, never on the outcome.
 */
export const BLINK_PERIOD_MS = 3700;
export const BLINK_MS = 140;

export function isBlinking(reel: number, row: number, timeMs: number): boolean {
  const offset = ((reel * 7 + row * 11) % 17) * (BLINK_PERIOD_MS / 17);
  const phase = (((timeMs + offset) % BLINK_PERIOD_MS) + BLINK_PERIOD_MS) % BLINK_PERIOD_MS;
  return phase < BLINK_MS;
}
