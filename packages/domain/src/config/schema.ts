import { z } from "zod";

/**
 * Game configuration schema (structural rules).
 *
 * This file is the single source for configuration types: TypeScript types are
 * inferred from these schemas, and JSON Schema for the studio is generated from
 * them. Rules that relate several fields to each other (unknown symbols,
 * duplicate paylines, scatter spacing, ...) are checked separately in
 * `validate.ts`, which reports them with stable issue codes.
 *
 * All limits are deliberately bounded (ADR-0008): the studio edits configs
 * within these ranges, it does not search for arbitrary ones.
 */

/** Hard bounds for editable parameters. */
export const LIMITS = {
  reels: 5,
  rows: 3,
  symbols: { min: 3, max: 16 },
  stripLength: { min: 10, max: 120 },
  paylines: { min: 1, max: 50 },
  linePay: { min: 0, max: 10_000 },
  scatterPay: { min: 0, max: 1_000 },
  freeSpinsAward: { min: 1, max: 50 },
  multiplier: { min: 1, max: 10 },
  maxRetriggers: { min: 0, max: 10 },
  coinValue: { min: 1, max: 100_000 },
  coinValues: { min: 1, max: 12 },
  creditDecimals: { min: 0, max: 4 },
} as const;

const intIn = (range: { readonly min: number; readonly max: number }) =>
  z.int().min(range.min).max(range.max);

export const SymbolIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,23}$/, "Symbol ids are lowercase kebab-case, 1–24 characters")
  .brand<"SymbolId">();
export type SymbolId = z.infer<typeof SymbolIdSchema>;

/**
 * - `regular`: pays on paylines, left to right.
 * - `wild`: substitutes for regular symbols on paylines; may also pay on its own.
 * - `scatter`: pays anywhere in the window and triggers free spins; never part of a line.
 */
export const SymbolKindSchema = z.enum(["regular", "wild", "scatter"]);
export type SymbolKind = z.infer<typeof SymbolKindSchema>;

/** Presentation grouping only; it has no mathematical effect. */
export const SymbolTierSchema = z.enum(["high", "low", "special"]);
export type SymbolTier = z.infer<typeof SymbolTierSchema>;

export const SymbolDefSchema = z.strictObject({
  id: SymbolIdSchema,
  name: z.string().min(1).max(40),
  kind: SymbolKindSchema,
  tier: SymbolTierSchema,
  description: z.string().max(500),
});
export type SymbolDef = z.infer<typeof SymbolDefSchema>;

/** A reel strip: an ordered, circular sequence of symbols (position 0 follows the last). */
export const ReelStripSchema = z
  .array(SymbolIdSchema)
  .min(LIMITS.stripLength.min)
  .max(LIMITS.stripLength.max);
export type ReelStrip = z.infer<typeof ReelStripSchema>;

/** One strip per reel, left to right. */
export const ReelSetSchema = z.array(ReelStripSchema).length(LIMITS.reels);
export type ReelSet = z.infer<typeof ReelSetSchema>;

/**
 * A payline is the row index (0 = top) it passes through on each reel, left to right.
 * Example: `[1, 1, 1, 1, 1]` is the middle row.
 */
export const PaylineSchema = z.strictObject({
  id: z.int().min(1).max(LIMITS.paylines.max),
  rows: z
    .array(
      z
        .int()
        .min(0)
        .max(LIMITS.rows - 1),
    )
    .length(LIMITS.reels),
});
export type Payline = z.infer<typeof PaylineSchema>;

/** Match counts that can appear as pay keys ("3" = three of a kind). */
export const MatchCountSchema = z.enum(["1", "2", "3", "4", "5"]);
export type MatchCount = z.infer<typeof MatchCountSchema>;

/** Pays keyed by match count; missing counts pay nothing. */
const payEntry = (range: { readonly min: number; readonly max: number }) =>
  z.partialRecord(MatchCountSchema, intIn(range));

export const LinePayEntrySchema = payEntry(LIMITS.linePay);
export type LinePayEntry = z.infer<typeof LinePayEntrySchema>;

export const ScatterPayEntrySchema = payEntry(LIMITS.scatterPay);
export type ScatterPayEntry = z.infer<typeof ScatterPayEntrySchema>;

export const PaytableSchema = z.strictObject({
  /** Line pays, as multiples of the line bet (1 coin). */
  lines: z.record(SymbolIdSchema, LinePayEntrySchema),
  /** Scatter pays by scatter count, as multiples of the total bet. */
  scatter: ScatterPayEntrySchema,
});
export type Paytable = z.infer<typeof PaytableSchema>;

export const FreeSpinsRulesSchema = z.strictObject({
  /** Minimum number of scatters that awards free spins. */
  triggerCount: z.int().min(2).max(LIMITS.reels),
  /** Free spins awarded by scatter count. */
  awards: z.partialRecord(MatchCountSchema, intIn(LIMITS.freeSpinsAward)),
  /** Multiplier applied to every win during free spins. */
  multiplier: intIn(LIMITS.multiplier),
  /** Maximum number of retriggers per feature; further triggers award nothing. */
  maxRetriggers: intIn(LIMITS.maxRetriggers),
  /**
   * Wilds that land during free spins stay in place until the feature ends
   * (ADR-0060). Absent means off, so earlier configurations keep their hash.
   * With sticky wilds free spins are no longer independent, and the feature's
   * figures are estimated rather than exact.
   */
  stickyWilds: z.boolean().optional(),
});
export type FreeSpinsRules = z.infer<typeof FreeSpinsRulesSchema>;

export const StakeSchema = z.strictObject({
  /** Selectable coin values (line bet) in minor units, strictly ascending. */
  coinValues: z
    .array(intIn(LIMITS.coinValue))
    .min(LIMITS.coinValues.min)
    .max(LIMITS.coinValues.max),
  defaultCoinValue: intIn(LIMITS.coinValue),
  /** Decimal places used to display minor units as credits. */
  creditDecimals: intIn(LIMITS.creditDecimals),
});
export type Stake = z.infer<typeof StakeSchema>;

export const GameConfigSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.string().regex(/^[a-z0-9][a-z0-9.-]{2,63}$/, "Lowercase id, 3–64 characters"),
  version: z.int().min(1),
  title: z.string().min(1).max(60),
  description: z.string().max(2000),
  grid: z.strictObject({ reels: z.literal(LIMITS.reels), rows: z.literal(LIMITS.rows) }),
  symbols: z.array(SymbolDefSchema).min(LIMITS.symbols.min).max(LIMITS.symbols.max),
  reelSets: z.strictObject({ base: ReelSetSchema, free: ReelSetSchema }),
  paylines: z.array(PaylineSchema).min(LIMITS.paylines.min).max(LIMITS.paylines.max),
  paytable: PaytableSchema,
  features: z.strictObject({ freeSpins: FreeSpinsRulesSchema }),
  stake: StakeSchema,
});
/** A structurally valid game configuration (cross-field rules not yet checked). */
export type GameConfig = z.infer<typeof GameConfigSchema>;

/** Reel set used for a spin: base game or free spins. */
export type GameMode = "base" | "free";
