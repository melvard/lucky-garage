import type { GameMode, SymbolDef, SymbolId, ValidatedConfig } from "@lucky-garage/domain";

/**
 * Compiled model: the validated configuration translated into small integer
 * symbol indices and typed arrays.
 *
 * Mathematical identity (an index) is separate from presentation (the
 * `SymbolDef` with name and id, and the art the renderer maps it to). All
 * evaluation runs on indices, which keeps it fast enough for exhaustive
 * enumeration of ~10⁸ outcomes; results map back to `SymbolId`s for display.
 */

export const KIND_REGULAR = 0;
export const KIND_WILD = 1;
export const KIND_SCATTER = 2;

export interface CompiledPayline {
  readonly id: number;
  /** Row index per reel, left to right. */
  readonly rows: Uint8Array;
}

export interface Model {
  readonly config: ValidatedConfig;
  readonly reels: number;
  readonly rows: number;
  /** Symbol definitions by index. */
  readonly symbols: readonly SymbolDef[];
  readonly indexOf: ReadonlyMap<SymbolId, number>;
  /** Kind by symbol index: KIND_REGULAR, KIND_WILD or KIND_SCATTER. */
  readonly kinds: Uint8Array;
  readonly wild: number;
  readonly scatter: number;
  readonly strips: Readonly<Record<GameMode, readonly Uint8Array[]>>;
  readonly paylines: readonly CompiledPayline[];
  /** Number of paylines = total bet in coins (1 coin per line). */
  readonly lineCount: number;
  /** `linePays[symbol][count]` in coins (multiples of the line bet); index 0..reels. */
  readonly linePays: readonly Int32Array[];
  /** `scatterPays[count]` as multiples of the total bet; index 0..reels. */
  readonly scatterPays: Int32Array;
  readonly freeSpins: {
    readonly triggerCount: number;
    /** `awards[count]` free spins for `count` scatters; index 0..reels. */
    readonly awards: Int32Array;
    readonly multiplier: number;
    readonly maxRetriggers: number;
    /** Wilds landing in free spins are held until the feature ends (ADR-0060). */
    readonly stickyWilds: boolean;
  };
}

export function compileModel(config: ValidatedConfig): Model {
  const reels = config.grid.reels;
  const symbols = config.symbols;
  const indexOf = new Map<SymbolId, number>(symbols.map((s, i) => [s.id, i]));
  const index = (id: SymbolId): number => {
    const i = indexOf.get(id);
    if (i === undefined) throw new Error(`Unknown symbol "${id}" in a validated config`);
    return i;
  };
  const kinds = Uint8Array.from(symbols, (s) =>
    s.kind === "wild" ? KIND_WILD : s.kind === "scatter" ? KIND_SCATTER : KIND_REGULAR,
  );
  const byCount = (entry: Partial<Record<string, number>> | undefined): Int32Array => {
    const out = new Int32Array(reels + 1);
    for (let n = 1; n <= reels; n += 1) out[n] = entry?.[String(n)] ?? 0;
    return out;
  };
  const fs = config.features.freeSpins;

  return {
    config,
    reels,
    rows: config.grid.rows,
    symbols,
    indexOf,
    kinds,
    wild: kinds.indexOf(KIND_WILD),
    scatter: kinds.indexOf(KIND_SCATTER),
    strips: {
      base: config.reelSets.base.map((strip) => Uint8Array.from(strip, index)),
      free: config.reelSets.free.map((strip) => Uint8Array.from(strip, index)),
    },
    paylines: config.paylines.map((line) => ({ id: line.id, rows: Uint8Array.from(line.rows) })),
    lineCount: config.paylines.length,
    linePays: symbols.map((s) => byCount(config.paytable.lines[s.id])),
    scatterPays: byCount(config.paytable.scatter),
    freeSpins: {
      triggerCount: fs.triggerCount,
      awards: byCount(fs.awards),
      multiplier: fs.multiplier,
      maxRetriggers: fs.maxRetriggers,
      stickyWilds: fs.stickyWilds === true,
    },
  };
}

/** Total bet in coins: one coin per payline. */
export const totalBetCoins = (model: Model): number => model.lineCount;
