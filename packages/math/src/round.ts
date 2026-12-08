import type { GameMode } from "@lucky-garage/domain";
import { applyFreeSpin, startFreeSpins } from "./feature.js";
import type { FreeSpinsState, RetriggerOutcome } from "./feature.js";
import type { Model } from "./model.js";
import type { Rng } from "./rng.js";
import { evaluateSpin } from "./spin.js";
import type { SpinResult } from "./spin.js";

/**
 * A complete round: one base spin plus, if triggered, the whole free-spins
 * feature. Used by simulation and tests. The local service (M3) drives the
 * same functions step by step so that each spin can be persisted.
 */

/** One uniformly random stop per reel. Each stop vector has probability 1 / ∏ lengths. */
export function drawStops(model: Model, mode: GameMode, rng: Rng): number[] {
  return model.strips[mode].map((strip) => rng.nextInt(strip.length));
}

export interface FreeSpinRecord {
  readonly spin: SpinResult;
  readonly retrigger: RetriggerOutcome;
  readonly added: number;
}

export interface RoundOutcome {
  readonly baseSpin: SpinResult;
  readonly freeSpins: readonly FreeSpinRecord[];
  /** Final feature state, or null if free spins were not triggered. */
  readonly feature: FreeSpinsState | null;
  /** Coins won in the base spin. */
  readonly baseWin: number;
  /** Coins won in free spins. */
  readonly featureWin: number;
  /** Total coins won in the round (stake is `lineCount` coins). */
  readonly totalWin: number;
}

export function playRound(model: Model, rng: Rng): RoundOutcome {
  const baseSpin = evaluateSpin(model, "base", drawStops(model, "base", rng));
  const freeSpins: FreeSpinRecord[] = [];
  let feature: FreeSpinsState | null = null;

  if (baseSpin.scatter.freeSpinsAwarded > 0) {
    feature = startFreeSpins(baseSpin.scatter.freeSpinsAwarded);
    while (feature.phase === "active") {
      const spin = evaluateSpin(model, "free", drawStops(model, "free", rng), feature.sticky);
      const step = applyFreeSpin(model, feature, spin);
      freeSpins.push({ spin, retrigger: step.retrigger, added: step.added });
      feature = step.state;
    }
  }

  const featureWin = feature?.totalWin ?? 0;
  return {
    baseSpin,
    freeSpins,
    feature,
    baseWin: baseSpin.totalWin,
    featureWin,
    totalWin: baseSpin.totalWin + featureWin,
  };
}
