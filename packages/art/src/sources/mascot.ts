import { C, circle, cogPath, ellipse, filterDefs, inked, path, rect, shine } from "./kit.js";

/**
 * "Sprocket", the garage mascot: an original rubber-hose mechanic, drawn as
 * separate parts for the bone rig (packages/render/src/rig). Limbs are not
 * drawn here; the renderer bends a rope mesh using the `hose` texture.
 *
 * Each part's pivot is documented next to it; the rig definition in
 * render/src/rig/mascot.ts uses the same numbers as anchors.
 */

export interface PartArt {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  /** Wobble strength (pixels); small parts use less. */
  readonly wobble?: number;
  readonly draw: () => string;
}

/** Head, 180×180. Pivot: base of the neck (90, 171). Eyes and mouth are separate parts. */
const head = (): string =>
  [
    // ears
    ellipse(30, 108, 13, 17, { fill: C.skin }),
    ellipse(150, 108, 13, 17, { fill: C.skin }),
    // neck
    rect(76, 150, 28, 24, 6, { fill: C.skinDark }),
    // face
    ellipse(90, 108, 60, 58, { fill: C.skin }),
    path("M128 140 Q146 120 148 96 Q150 136 112 160 Z", {
      fill: C.skinDark,
      stroke: null,
      extra: 'opacity="0.55"',
    }),
    // cap dome and band
    path("M32 84 Q32 22 90 22 Q148 22 148 84 Z", { fill: C.red }),
    rect(30, 72, 120, 18, 6, { fill: C.redDark }),
    // brim, to the right
    path("M118 78 Q170 70 176 86 Q160 96 118 92 Z", { fill: C.redDark }),
    // gear badge
    path(cogPath(90, 50, 11, 16, 8), { fill: C.mustard, width: 4 }),
    circle(90, 50, 5, { fill: C.red, width: 3 }),
    // cheeks and nose
    ellipse(52, 128, 10, 7, { fill: C.pink, stroke: null, extra: 'opacity="0.7"' }),
    ellipse(132, 128, 10, 7, { fill: C.pink, stroke: null, extra: 'opacity="0.7"' }),
    ellipse(96, 116, 15, 12, { fill: C.red }),
    shine("M44 70 Q46 40 74 32", 5),
    shine("M90 110 L98 108", 3),
  ].join("");

/** One eye, 36×46. Pivot: centre. Used for both eyes. */
const eye = (): string =>
  [
    ellipse(18, 23, 14, 19, { fill: C.white, width: 5 }),
    ellipse(21, 26, 8, 12, { fill: C.ink, stroke: null }),
    path("M21 26 L24 13 L30 20 Z", { fill: C.white, stroke: null }),
  ].join("");

/** Eyelid for blinking, 40×48. Pivot: top centre (20, 2). */
const lid = (): string =>
  [
    ellipse(20, 24, 16, 21, { fill: C.skin, width: 5 }),
    path("M6 26 Q20 34 34 26", { width: 4 }),
  ].join("");

/** Closed-mouth smile, 72×36. Pivot: centre. */
const mouthSmile = (): string =>
  [
    path("M8 10 Q36 36 64 10", { width: 6 }),
    path("M4 6 Q8 14 14 12 M68 6 Q64 14 58 12", { width: 4 }),
  ].join("");

/** Open cheering mouth, 64×52. Pivot: centre. */
const mouthOpen = (): string =>
  [
    path("M6 12 Q32 6 58 12 Q56 48 32 48 Q8 48 6 12 Z", { fill: C.redDark, width: 5 }),
    ellipse(34, 38, 14, 7, { fill: C.pink, stroke: null }),
    path("M10 14 L54 14 L52 20 L12 20 Z", { fill: C.white, stroke: null }),
  ].join("");

/** Torso, 170×180. Pivot: hips (85, 162). Shoulders at (30, 55) and (140, 55); neck at (85, 20). */
const torso = (): string =>
  [
    // shirt
    path("M32 40 Q34 16 85 16 Q136 16 138 40 L146 120 Q148 172 85 172 Q22 172 24 120 Z", {
      fill: C.white,
    }),
    // overalls body and bib
    path("M28 104 L142 104 Q150 172 85 172 Q20 172 28 104 Z", { fill: C.blue }),
    rect(52, 64, 66, 48, 8, { fill: C.blue }),
    path("M124 112 Q140 140 120 166 Q144 156 144 120 Z", {
      fill: C.blueDark,
      stroke: null,
      extra: 'opacity="0.6"',
    }),
    // straps and buttons
    path("M40 30 L58 70 M130 30 L112 70", { stroke: C.blue, width: 12 }),
    circle(58, 72, 6, { fill: C.brass, width: 4 }),
    circle(112, 72, 6, { fill: C.brass, width: 4 }),
    // bib pocket with a wrench handle sticking out
    rect(70, 80, 30, 22, 4, { fill: C.blueDark, width: 4 }),
    path("M92 82 L104 58", { stroke: C.steel, width: 8 }),
    path("M92 82 L104 58", { width: 3, extra: 'opacity="0.6"' }),
    // collar
    path("M62 18 L85 34 L108 18", { width: 5 }),
    shine("M36 50 L34 96", 5),
  ].join("");

/** Glove, 70×70, fingers up. Pivot: wrist (35, 56). */
const glove = (): string =>
  [
    path(
      "M16 40 Q10 20 18 16 Q24 14 26 30 L26 12 Q28 4 34 4 Q40 4 40 12 L40 28 L42 14 Q44 8 50 9 Q56 11 54 20 L52 34 Q60 26 64 30 Q68 36 56 48 Q48 58 36 58 Q20 58 16 40 Z",
      { fill: C.white, width: 5 },
    ),
    path("M34 28 L34 40 M44 30 L44 40", { width: 3 }),
    rect(20, 52, 32, 14, 6, { fill: C.white, width: 5 }),
  ].join("");

/** Boot, 96×56, toe to the right. Pivot: ankle (34, 10). */
const boot = (): string =>
  [
    path("M18 6 L50 6 L52 24 Q86 22 92 40 L92 50 L8 50 L8 30 Q8 14 18 6 Z", {
      fill: C.brown,
      width: 6,
    }),
    path("M8 44 L92 44", { stroke: C.brownDark, width: 8 }),
    path("M8 50 L92 50", { width: 6 }),
    shine("M60 30 Q74 30 84 36", 4),
  ].join("");

/** Rope texture for rubber-hose limbs, 64×20, along x. */
const hose = (): string =>
  [
    rect(0, 2, 64, 16, 0, { fill: C.ink, stroke: null }),
    path("M0 7 L64 7", { stroke: "#4a443d", width: 3 }),
  ].join("");

/** Four-point sparkle, 48×48. Pivot: centre. */
const star = (): string =>
  path("M24 2 Q27 21 46 24 Q27 27 24 46 Q21 27 2 24 Q21 21 24 2 Z", { fill: C.mustard, width: 4 });

/** Coin, 40×40. Pivot: centre. */
const coin = (): string =>
  [
    circle(20, 20, 17, { fill: C.brass, width: 4 }),
    path(cogPath(20, 20, 7, 10, 6), { fill: C.mustard, width: 3 }),
    shine("M10 14 Q12 8 18 6", 3),
  ].join("");

export const MASCOT_PARTS: readonly PartArt[] = [
  { id: "mascot/head", width: 180, height: 180, seed: 51, draw: head },
  { id: "mascot/torso", width: 170, height: 180, seed: 52, draw: torso },
  { id: "mascot/eye", width: 36, height: 46, seed: 53, wobble: 1, draw: eye },
  { id: "mascot/lid", width: 40, height: 48, seed: 54, wobble: 1, draw: lid },
  { id: "mascot/mouth-smile", width: 72, height: 36, seed: 55, wobble: 1.5, draw: mouthSmile },
  { id: "mascot/mouth-open", width: 64, height: 52, seed: 56, wobble: 1.5, draw: mouthOpen },
  { id: "mascot/glove", width: 70, height: 70, seed: 57, wobble: 1.5, draw: glove },
  { id: "mascot/boot", width: 96, height: 56, seed: 58, wobble: 1.5, draw: boot },
  { id: "rope/hose", width: 64, height: 20, seed: 59, wobble: 0, draw: hose },
  { id: "fx/star", width: 48, height: 48, seed: 60, wobble: 1, draw: star },
  { id: "fx/coin", width: 40, height: 40, seed: 61, wobble: 1, draw: coin },
];

export function partSvg(part: PartArt): string {
  const p = `${part.id.replace(/\W/g, "-")}-`;
  const body = part.wobble === 0 ? part.draw() : inked(p, part.draw());
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${part.width}" height="${part.height}" viewBox="0 0 ${part.width} ${part.height}">${filterDefs(p, part.seed, part.wobble ?? 2.4)}${body}</svg>`;
}
