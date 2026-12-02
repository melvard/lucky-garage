import type { Model } from "./model.js";
import type { SpinEvaluation } from "./spin.js";

/**
 * Free-spins feature as an explicit, pure state machine.
 *
 *   (base spin with ≥ triggerCount scatters)
 *        │ startFreeSpins(awarded)
 *        ▼
 *   ┌─ active ──applyFreeSpin──► active ─┐   (remaining > 0)
 *   │     ▲                               │
 *   │     └──── retrigger: remaining += awards[count]
 *   │           (only while retriggers < maxRetriggers)
 *   └──────────────► complete              (remaining = 0, terminal)
 *
 * Terminal state: `complete`. Any transition from it is an error. Because each
 * retrigger is capped, the feature always terminates; the number of free spins
 * is at most (1 + maxRetriggers) × max(awards).
 */

export type FreeSpinsPhase = "active" | "complete";

export interface FreeSpinsState {
  readonly phase: FreeSpinsPhase;
  /** Total spins awarded so far, including retriggers. */
  readonly awarded: number;
  readonly played: number;
  readonly remaining: number;
  /** Retriggers applied so far. */
  readonly retriggers: number;
  /** Accumulated feature win in coins (multiplier already applied). */
  readonly totalWin: number;
}

export type RetriggerOutcome = "none" | "applied" | "capped";

export interface FreeSpinStep {
  readonly state: FreeSpinsState;
  readonly retrigger: RetriggerOutcome;
  /** Spins added by this step's retrigger (0 unless applied). */
  readonly added: number;
}

export class FeatureStateError extends Error {
  override readonly name = "FeatureStateError";
}

export function startFreeSpins(awarded: number): FreeSpinsState {
  if (!Number.isInteger(awarded) || awarded < 1) {
    throw new FeatureStateError(`Free spins need a positive award, got ${awarded}`);
  }
  return { phase: "active", awarded, played: 0, remaining: awarded, retriggers: 0, totalWin: 0 };
}

export function applyFreeSpin(
  model: Model,
  state: FreeSpinsState,
  spin: SpinEvaluation,
): FreeSpinStep {
  if (state.phase !== "active") {
    throw new FeatureStateError("Cannot play a free spin: the feature is complete");
  }
  if (spin.mode !== "free") {
    throw new FeatureStateError("Free spins must be evaluated on the free reel set");
  }
  let retrigger: RetriggerOutcome = "none";
  let added = 0;
  if (spin.scatter.freeSpinsAwarded > 0) {
    if (state.retriggers < model.freeSpins.maxRetriggers) {
      retrigger = "applied";
      added = spin.scatter.freeSpinsAwarded;
    } else {
      retrigger = "capped";
    }
  }
  const remaining = state.remaining - 1 + added;
  return {
    retrigger,
    added,
    state: {
      phase: remaining > 0 ? "active" : "complete",
      awarded: state.awarded + added,
      played: state.played + 1,
      remaining,
      retriggers: state.retriggers + (retrigger === "applied" ? 1 : 0),
      totalWin: state.totalWin + spin.totalWin,
    },
  };
}
