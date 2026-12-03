import type { MascotAction, MascotBase } from "./types.js";

/**
 * Contract between the game and `packages/art/rive/sparky.riv`. The file's
 * `sparky` state machine is driven through data binding: the artboard's
 * `Sparky` view model has two booleans and one trigger per reaction.
 *
 * - Base layer: idle ↔ spin on `spinning`; any → still on `reducedMotion`.
 * - Blink layer: an irregular blink loop.
 * - Actions layer: rest → one-shot on each trigger (blocked while
 *   `reducedMotion` is on), back to rest when the animation ends.
 *
 * Transitions blend over 150–250 ms. Pure data and functions, tested in
 * test/mascot.test.ts.
 */
export const SPARKY = {
  artboard: "Sparky",
  stateMachine: "sparky",
  viewModel: "Sparky",
  booleans: ["spinning", "reducedMotion"],
  triggers: ["win", "bigWin", "featureIntro", "featureOutro", "nod"],
  /** Artboard size and the point between the feet (artboard units). */
  size: { width: 1800, height: 2400 },
  feet: { x: 900, y: 2170 },
  /**
   * Artboard units → Sprocket's rig units. Sparky stands about 600 units
   * tall, a little taller than Sprocket (about 470) in the mascot slot.
   */
  scale: 0.38,
} as const;

export type SparkyBoolean = (typeof SPARKY.booleans)[number];
export type SparkyTrigger = (typeof SPARKY.triggers)[number];

/** Values of the state machine's booleans for a base pose. */
export function sparkyBooleans(
  base: MascotBase,
  reducedMotion: boolean,
): Readonly<Record<SparkyBoolean, boolean>> {
  return { spinning: base === "spin", reducedMotion };
}

const TRIGGERS: Readonly<Record<MascotAction, SparkyTrigger>> = {
  win: "win",
  bigWin: "bigWin",
  featureIntro: "featureIntro",
  featureOutro: "featureOutro",
  nod: "nod",
};

/** The trigger that plays a reaction. */
export function sparkyTrigger(action: MascotAction): SparkyTrigger {
  return TRIGGERS[action];
}
