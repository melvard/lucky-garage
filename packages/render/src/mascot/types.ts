import type { Container } from "pixi.js";

/** Looping base pose: idle between rounds, spin while the reels turn. */
export type MascotBase = "idle" | "spin";

/**
 * One-shot reactions. The game view alone picks them, from what the service
 * has already decided and the reels have shown (`presentRoundEnd` and the
 * feature banners): none anticipates a result and none reacts to a loss.
 */
export type MascotAction = "win" | "bigWin" | "featureIntro" | "featureOutro" | "nod";

/** Which mascot to show: `rive` (Sparky; the rig if Rive cannot load) or `rig` (Sprocket). */
export type MascotChoice = "rive" | "rig";

/**
 * The mascot as the game view sees it. Two implementations: `RiveMascot`
 * (Sparky, ADR-0059) and `RigMascot` (Sprocket on the in-house rig,
 * ADR-0037), the fallback when Rive cannot load.
 */
export interface MascotView {
  readonly kind: "rive" | "rig";
  /** Display object, positioned by the game view; its origin is between the feet. */
  readonly root: Container;
  setBase(base: MascotBase): void;
  play(action: MascotAction): void;
  /** Called every frame with the game ticker's delta (ms). */
  advance(dtMs: number): void;
  pause(): void;
  resume(): void;
  destroy(): void;
}

/** Placement from the layout: feet position and the scale Sprocket uses there. */
export interface MascotPlacement {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export function placeMascot(view: MascotView, placement: MascotPlacement): void {
  view.root.position.set(placement.x, placement.y);
  view.root.scale.set(placement.scale);
}
