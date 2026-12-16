import type { WinPresentation } from "../presentation-rules.js";

/**
 * Sound effects as data, synthesised at runtime with Web Audio: no audio
 * files, so nothing to license or download. Each sound is a list of voices
 * (an oscillator or filtered noise with a short envelope).
 *
 * Fair-play rules for sound (ADR-0039): no sound at all for a spin without a
 * win, a neutral tick (not a jingle) when the win does not exceed the stake,
 * and no sound that anticipates an outcome while reels are moving.
 */

export type Wave = "sine" | "square" | "sawtooth" | "triangle";

export interface Filter {
  readonly type: "lowpass" | "highpass" | "bandpass";
  readonly freq: number;
  readonly freqEnd?: number;
  readonly q?: number;
}

export type Voice =
  | {
      readonly kind: "osc";
      readonly wave: Wave;
      readonly freq: number;
      readonly freqEnd?: number;
      /** Seconds from the sound's start. */
      readonly start: number;
      readonly dur: number;
      readonly gain: number;
      readonly filter?: Filter;
    }
  | {
      readonly kind: "noise";
      readonly start: number;
      readonly dur: number;
      readonly gain: number;
      readonly filter: Filter;
    };

export type SoundId =
  | "click"
  | "spinStart"
  | "reelStop"
  | "returned"
  | "win"
  | "bigWin"
  | "featureIntro"
  | "featureWind"
  | "featureOutro";

const NOTE = {
  C5: 523.25,
  E5: 659.25,
  G5: 783.99,
  C6: 1046.5,
  E6: 1318.51,
  G4: 392.0,
  B4: 493.88,
  D5: 587.33,
} as const;

const note = (
  freq: number,
  start: number,
  dur: number,
  gain = 0.18,
  wave: Wave = "triangle",
): Voice => ({
  kind: "osc",
  wave,
  freq,
  start,
  dur,
  gain,
});

/** One 0.6 s gust of wind: band-passed noise sweeping from one pitch to another. */
const gust = (start: number, from: number, to: number): Voice => ({
  kind: "noise",
  start,
  dur: 0.6,
  gain: 0.16,
  filter: { type: "bandpass", freq: from, freqEnd: to, q: 2.2 },
});

export const SOUNDS: Readonly<Record<SoundId, readonly Voice[]>> = {
  click: [note(1400, 0, 0.03, 0.06, "square")],
  spinStart: [
    {
      kind: "noise",
      start: 0,
      dur: 0.28,
      gain: 0.12,
      filter: { type: "bandpass", freq: 500, freqEnd: 1800, q: 1.2 },
    },
  ],
  reelStop: [
    { kind: "osc", wave: "sine", freq: 150, freqEnd: 70, start: 0, dur: 0.09, gain: 0.22 },
    { kind: "noise", start: 0, dur: 0.04, gain: 0.08, filter: { type: "lowpass", freq: 900 } },
  ],
  returned: [note(660, 0, 0.06, 0.06)],
  win: [note(NOTE.C5, 0, 0.12), note(NOTE.E5, 0.09, 0.12), note(NOTE.G5, 0.18, 0.22)],
  bigWin: [
    note(NOTE.C5, 0, 0.12),
    note(NOTE.E5, 0.09, 0.12),
    note(NOTE.G5, 0.18, 0.12),
    note(NOTE.C6, 0.27, 0.12),
    note(NOTE.E6, 0.36, 0.5, 0.14),
    note(NOTE.C5, 0.36, 0.6, 0.1),
    note(NOTE.G5, 0.36, 0.6, 0.1),
  ],
  featureIntro: [
    ...[0, 0.32].flatMap((t) =>
      [NOTE.G4, NOTE.B4, NOTE.D5].map((f): Voice => ({
        kind: "osc",
        wave: "sawtooth",
        freq: f,
        start: t,
        dur: 0.24,
        gain: 0.07,
        filter: { type: "lowpass", freq: 1800 },
      })),
    ),
  ],
  // Free-spin intro (ADR-0064): three gusts of band-passed noise that sweep up
  // and down, over a low swell that rises into the fanfare.
  featureWind: [
    gust(0, 300, 1400),
    gust(0.3, 1600, 500),
    gust(0.55, 450, 2200),
    {
      kind: "osc",
      wave: "sawtooth",
      freq: 70,
      freqEnd: 196,
      start: 0,
      dur: 1.15,
      gain: 0.06,
      filter: { type: "lowpass", freq: 600 },
    },
  ],
  featureOutro: [
    note(NOTE.G5, 0, 0.14, 0.14),
    note(NOTE.E5, 0.12, 0.14, 0.14),
    note(NOTE.C5, 0.24, 0.3, 0.14),
  ],
};

/** Round-end sound for a win presentation; null means silence. */
export function soundForOutcome(kind: WinPresentation): SoundId | null {
  switch (kind) {
    case "none":
      return null;
    case "returned":
      return "returned";
    case "win":
      return "win";
    case "big":
      return "bigWin";
  }
}

/** Length of a sound in seconds. */
export const soundLength = (voices: readonly Voice[]): number =>
  Math.max(0, ...voices.map((v) => v.start + v.dur));
