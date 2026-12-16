import { NORMAL_TIMING, REDUCED_MOTION_TIMING, TURBO_TIMING } from "./reel-motion.js";
import type { SpinTiming } from "./reel-motion.js";

/**
 * Presentation pace. Every duration here is a constant of the pace alone:
 * none depends on the outcome, the stake or the player's history, so turbo
 * and reduced motion shorten everything uniformly and the normal pace never
 * slows down for a "close" result (ADR-0031).
 */

export type Pace = "normal" | "turbo" | "reduced";

export interface PaceSettings {
  readonly reel: SpinTiming;
  /** Pause after a spin with any win (lines or scatter pay). */
  readonly winHoldMs: number;
  /** Pause after a spin without a win. */
  readonly noWinHoldMs: number;
  /** Win lines drawing in. */
  readonly lineDrawMs: number;
  /** Feature banner hold, and its fade in and out. */
  readonly bannerMs: number;
  readonly fadeMs: number;
  /** Feature total counting up (it always ends on the exact amount). */
  readonly countUpMs: number;
  /** Free-spin intro: push-in on the reels with the wind gust, and the change of scene (ADR-0064). */
  readonly introMs: number;
  /** Particles, symbol win clips, mascot animation and blinking. */
  readonly motion: boolean;
}

export const PACES: Readonly<Record<Pace, PaceSettings>> = {
  normal: {
    reel: NORMAL_TIMING,
    winHoldMs: 1100,
    noWinHoldMs: 150,
    lineDrawMs: 280,
    bannerMs: 1600,
    fadeMs: 250,
    countUpMs: 900,
    introMs: 1300,
    motion: true,
  },
  turbo: {
    reel: TURBO_TIMING,
    winHoldMs: 550,
    noWinHoldMs: 60,
    lineDrawMs: 140,
    bannerMs: 900,
    fadeMs: 150,
    countUpMs: 450,
    introMs: 650,
    motion: true,
  },
  reduced: {
    reel: REDUCED_MOTION_TIMING,
    winHoldMs: 500,
    noWinHoldMs: 150,
    lineDrawMs: 0,
    bannerMs: 700,
    fadeMs: 0,
    countUpMs: 0,
    introMs: 0,
    motion: false,
  },
};

/** Reduced motion wins over turbo. */
export function paceFor(reducedMotion: boolean, turbo: boolean): Pace {
  if (reducedMotion) return "reduced";
  return turbo ? "turbo" : "normal";
}
