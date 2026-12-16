import type { GameConfig, GameMode, SymbolId } from "../config/schema.js";
import type { ValidationIssue } from "../config/validate.js";
import type { Minor } from "../money.js";

/**
 * Records the local service exposes to clients and tools. All values are
 * structured-clone safe (money is `bigint`), so they cross `postMessage` and
 * IndexedDB unchanged.
 */

/** Service-side round lifecycle (docs/STATE_MACHINES.md). */
export const ROUND_STATES = [
  "CREATED",
  "VALIDATED",
  "DEBIT_RECORDED",
  "OUTCOME_RECORDED",
  "FEATURE_ACTIVE",
  "SETTLED",
  "CLOSED",
  "REJECTED",
  "VOIDED",
] as const;
export type RoundState = (typeof ROUND_STATES)[number];

/** States in which the round still blocks a new round (not terminal). */
export const OPEN_ROUND_STATES: ReadonlySet<RoundState> = new Set([
  "CREATED",
  "VALIDATED",
  "DEBIT_RECORDED",
  "OUTCOME_RECORDED",
  "FEATURE_ACTIVE",
  "SETTLED",
]);

export const ROUND_EVENTS = [
  "validate",
  "reject",
  "debit",
  "outcome",
  "enterFeature",
  "freeSpin",
  "settle",
  "close",
  "void",
] as const;
export type RoundEvent = (typeof ROUND_EVENTS)[number];

export interface RoundTransition {
  readonly from: RoundState;
  readonly to: RoundState;
  readonly event: RoundEvent;
  /** Milliseconds since the epoch (service clock). */
  readonly at: number;
}

export type Position = readonly [reel: number, row: number];

export interface LineWinView {
  readonly paylineId: number;
  readonly symbol: SymbolId;
  readonly count: number;
  /** Coins, before the multiplier. */
  readonly pay: number;
  readonly withWild: boolean;
  readonly positions: readonly Position[];
}

export interface ScatterView {
  readonly count: number;
  readonly positions: readonly Position[];
  /** Coins, before the multiplier. */
  readonly pay: number;
  readonly freeSpinsAwarded: number;
}

/** One evaluated spin of a round: the base spin (index 0) or a free spin. */
export interface SpinRecord {
  readonly index: number;
  readonly mode: GameMode;
  readonly stops: readonly number[];
  /** `window[reel][row]`, top row first. */
  readonly window: readonly (readonly SymbolId[])[];
  readonly lineWins: readonly LineWinView[];
  readonly scatter: ScatterView;
  readonly multiplier: number;
  /** Spin win in coins, multiplier applied. */
  readonly winCoins: number;
  /** Spin win in credits (minor units). */
  readonly win: Minor;
  /** Free spins only: retrigger outcome and spins added. */
  readonly retrigger: "none" | "applied" | "capped";
  readonly added: number;
  /** Sticky wilds (ADR-0060): cells held as wilds during this spin; absent when none. */
  readonly sticky?: readonly Position[];
}

export interface FeatureView {
  readonly awarded: number;
  readonly played: number;
  readonly remaining: number;
  readonly retriggers: number;
  readonly winCoins: number;
  /**
   * Sticky wilds (ADR-0060): cells held as wilds for the next free spin.
   * Absent when the configuration does not hold wilds (and in rounds stored
   * before the option existed).
   */
  readonly sticky?: readonly Position[];
}

/** A round as seen by clients and tools. The RNG state stays inside the service. */
export interface RoundView {
  readonly id: string;
  readonly sessionId: string;
  readonly configHash: string;
  readonly configVersion: number;
  readonly state: RoundState;
  readonly history: readonly RoundTransition[];
  /** Coin value (line bet) in minor units. */
  readonly coinValue: Minor;
  /** Total bet in minor units = coinValue × stakeCoins. */
  readonly stake: Minor;
  readonly stakeCoins: number;
  readonly spins: readonly SpinRecord[];
  readonly feature: FeatureView | null;
  /** Total round win in coins and credits (base + feature). */
  readonly winCoins: number;
  readonly win: Minor;
  readonly createdAt: number;
  readonly updatedAt: number;
  /** Present when the round was rejected or voided. */
  readonly reason?: { readonly code: string; readonly message: string };
  /**
   * Present when a testing aid chose this round's outcome (educational mode
   * only): "scatter" means its seed was picked so the base spin triggers free
   * spins (`debug.forceScatter`). The outcome is still a real spin of the
   * configured reels, reproducible from its seed.
   */
  readonly forced?: "scatter";
}

export type LedgerKind = "grant" | "debit" | "credit" | "refund";

/** Append-only wallet entry. `amount` is signed: debits are negative. */
export interface LedgerEntry {
  readonly id: string;
  readonly sessionId: string;
  /** Monotonic per session, starting at 1. */
  readonly seq: number;
  readonly kind: LedgerKind;
  readonly amount: Minor;
  readonly balanceAfter: Minor;
  readonly roundId: string | null;
  readonly at: number;
}

export interface SessionView {
  readonly id: string;
  /** Opaque token the client stores to resume this session after a reload. */
  readonly resumeToken: string;
  readonly balance: Minor;
  readonly openRoundId: string | null;
  readonly createdAt: number;
}

export interface ConfigVersionSummary {
  /** SHA-256 of the canonical JSON, lowercase hex. */
  readonly hash: string;
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly savedAt: number;
  readonly source: "bundled" | "studio";
  readonly warnings: readonly ValidationIssue[];
}

/** The active configuration as delivered to a client: immutable and hash-identified. */
export interface ConfigSnapshot {
  readonly summary: ConfigVersionSummary;
  readonly config: GameConfig;
}
