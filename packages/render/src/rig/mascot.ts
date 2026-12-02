import type { ClipDef, Key, RigDef, Track, TransformProp } from "./types.js";

/**
 * Sprocket, the garage mascot: rig and clips. Rig space has its origin
 * between the feet, y down; the standing figure is about 470 units tall.
 * Part anchors match the pivots documented in packages/art/src/sources/mascot.ts.
 *
 * Clips react only to what the service has already decided and the reels
 * have shown: there is no anticipation clip and no reaction to a loss.
 */

/**
 * Resting hands hang from the arms: the glove art points its fingers up from
 * the wrist pivot, so a resting hand is turned about half a turn, with the
 * fingers angled slightly outward along the arm.
 */
const HAND = { x: 105, y: -30, rotation: Math.PI - 0.45 };

export const MASCOT_RIG: RigDef = {
  id: "sprocket",
  parts: [
    { id: "root" },
    { id: "hips", parent: "root", rest: { y: -150 } },
    {
      id: "footL",
      parent: "root",
      rest: { x: -42, scaleX: -1 },
      frame: "mascot/boot",
      anchor: [0.35, 0.18],
      z: 1,
    },
    {
      id: "footR",
      parent: "root",
      rest: { x: 42 },
      frame: "mascot/boot",
      anchor: [0.35, 0.18],
      z: 1,
    },
    { id: "hipL", parent: "hips", rest: { x: -28, y: -5 } },
    { id: "hipR", parent: "hips", rest: { x: 28, y: -5 } },
    { id: "torso", parent: "hips", frame: "mascot/torso", anchor: [0.5, 0.9], z: 2 },
    { id: "shoulderL", parent: "torso", rest: { x: -55, y: -107 } },
    { id: "shoulderR", parent: "torso", rest: { x: 55, y: -107 } },
    {
      id: "handL",
      parent: "torso",
      rest: { x: -HAND.x, y: HAND.y, rotation: -HAND.rotation },
      frame: "mascot/glove",
      anchor: [0.5, 0.8],
      z: 8,
    },
    {
      id: "handR",
      parent: "torso",
      rest: { x: HAND.x, y: HAND.y, rotation: HAND.rotation, scaleX: -1 },
      frame: "mascot/glove",
      anchor: [0.5, 0.8],
      z: 8,
    },
    { id: "neck", parent: "torso", rest: { y: -142 } },
    { id: "head", parent: "neck", frame: "mascot/head", anchor: [0.5, 0.95], z: 5 },
    {
      id: "eyeL",
      parent: "head",
      rest: { x: -22, y: -72 },
      frame: "mascot/eye",
      anchor: [0.5, 0.5],
      z: 6,
    },
    {
      id: "eyeR",
      parent: "head",
      rest: { x: 20, y: -72 },
      frame: "mascot/eye",
      anchor: [0.5, 0.5],
      z: 6,
    },
    {
      id: "lidL",
      parent: "head",
      rest: { x: -22, y: -94, alpha: 0 },
      frame: "mascot/lid",
      anchor: [0.5, 0.05],
      z: 7,
    },
    {
      id: "lidR",
      parent: "head",
      rest: { x: 20, y: -94, alpha: 0 },
      frame: "mascot/lid",
      anchor: [0.5, 0.05],
      z: 7,
    },
    {
      id: "mouthSmile",
      parent: "head",
      rest: { x: 5, y: -31 },
      frame: "mascot/mouth-smile",
      anchor: [0.5, 0.5],
      z: 6,
    },
    {
      id: "mouthOpen",
      parent: "head",
      rest: { x: 5, y: -31, alpha: 0 },
      frame: "mascot/mouth-open",
      anchor: [0.5, 0.5],
      z: 6,
    },
  ],
  limbs: [
    { id: "legL", from: "hipL", to: "footL", length: 162, bend: 1, width: 22, z: 0.5 },
    { id: "legR", from: "hipR", to: "footR", length: 162, bend: -1, width: 22, z: 0.5 },
    { id: "armL", from: "shoulderL", to: "handL", length: 130, bend: 1, width: 18, z: 7.5 },
    { id: "armR", from: "shoulderR", to: "handR", length: 130, bend: -1, width: 18, z: 7.5 },
  ],
};

// ── Clip helpers ──────────────────────────────────────────────────────────

const k = (t: number, v: number, ease?: Key["ease"]): Key =>
  ease === undefined ? { t, v } : { t, v, ease };
const track = (part: string, prop: TransformProp, ...keys: Key[]): Track => ({ part, prop, keys });
/** Constant over the whole clip (one key). */
const hold = (part: string, prop: TransformProp, v: number): Track => track(part, prop, k(0, v));

/** Eyelids closed for ~130 ms starting at `at`. */
const blink = (at: number, end: number): Track[] =>
  ["lidL", "lidR"].map((part) =>
    track(part, "alpha", k(0, 0, "step"), k(at, 1, "step"), k(at + 130, 0, "step"), k(end, 0)),
  );

/** Open mouth from `from` to `to` (the smile hides meanwhile). */
const shout = (from: number, to: number, end: number): Track[] => [
  track("mouthOpen", "alpha", k(0, 0, "step"), k(from, 1, "step"), k(to, 0, "step"), k(end, 0)),
  track("mouthSmile", "alpha", k(0, 1, "step"), k(from, 0, "step"), k(to, 1, "step"), k(end, 1)),
];

const idle: ClipDef = {
  id: "idle",
  duration: 2400,
  loop: true,
  poster: 0,
  tracks: [
    track("hips", "y", k(0, -150), k(1200, -154), k(2400, -150)),
    track("torso", "scaleY", k(0, 1), k(1200, 1.025), k(2400, 1)),
    track("head", "rotation", k(0, 0), k(1200, 0.04), k(2400, 0)),
    track("handL", "y", k(0, HAND.y), k(1200, HAND.y + 5), k(2400, HAND.y)),
    track("handR", "y", k(0, HAND.y), k(1200, HAND.y + 5), k(2400, HAND.y)),
    ...blink(1900, 2400),
  ],
};

/** While the reels spin: cranks an imaginary handle, watching the reels. */
const crankX = (cx: number, r: number) => [
  k(0, cx + r),
  k(160, cx),
  k(320, cx - r),
  k(480, cx),
  k(640, cx + r),
];
const crankY = (cy: number, r: number) => [
  k(0, cy),
  k(160, cy - r),
  k(320, cy),
  k(480, cy + r),
  k(640, cy),
];
const spin: ClipDef = {
  id: "spin",
  duration: 640,
  loop: true,
  poster: 160,
  tracks: [
    track("handR", "x", ...crankX(110, 22)),
    track("handR", "y", ...crankY(-60, 22)),
    hold("handR", "rotation", 2.3),
    hold("handL", "x", -96),
    hold("handL", "y", -110),
    hold("handL", "rotation", -1.5),
    track("torso", "rotation", k(0, 0.05), k(320, 0.08), k(640, 0.05)),
    track("head", "rotation", k(0, -0.06), k(320, -0.1), k(640, -0.06)),
  ],
};

/** A win: one hop, both arms up. */
const win: ClipDef = {
  id: "win",
  duration: 1200,
  loop: false,
  poster: 400,
  tracks: [
    track(
      "hips",
      "y",
      k(0, -150, "outCubic"),
      k(300, -188, "inCubic"),
      k(600, -150),
      k(1200, -150),
    ),
    track(
      "torso",
      "scaleY",
      k(0, 1),
      k(120, 0.92, "outBack"),
      k(300, 1.04),
      k(600, 0.95),
      k(800, 1),
      k(1200, 1),
    ),
    track("handL", "x", k(0, -HAND.x), k(250, -118), k(950, -118), k(1200, -HAND.x)),
    track("handL", "y", k(0, HAND.y), k(250, -205), k(950, -205), k(1200, HAND.y)),
    track(
      "handL",
      "rotation",
      k(0, -HAND.rotation),
      k(250, -0.15),
      k(950, -0.15),
      k(1200, -HAND.rotation),
    ),
    track("handR", "x", k(0, HAND.x), k(250, 118), k(950, 118), k(1200, HAND.x)),
    track("handR", "y", k(0, HAND.y), k(250, -205), k(950, -205), k(1200, HAND.y)),
    track(
      "handR",
      "rotation",
      k(0, HAND.rotation),
      k(250, 0.15),
      k(950, 0.15),
      k(1200, HAND.rotation),
    ),
    ...shout(150, 1000, 1200),
  ],
};

/** A big win (≥ 10× stake): two hops, waving arms, head wiggle. */
const bigWin: ClipDef = {
  id: "bigWin",
  duration: 2000,
  loop: false,
  poster: 500,
  tracks: [
    track(
      "hips",
      "y",
      k(0, -150, "outCubic"),
      k(250, -205, "inCubic"),
      k(500, -150, "outCubic"),
      k(750, -205, "inCubic"),
      k(1000, -150),
      k(2000, -150),
    ),
    track(
      "head",
      "rotation",
      k(0, 0),
      k(1100, 0),
      k(1300, 0.15),
      k(1500, -0.15),
      k(1700, 0.1),
      k(2000, 0),
    ),
    track("handL", "x", k(0, -HAND.x), k(200, -125), k(1800, -125), k(2000, -HAND.x)),
    track("handL", "y", k(0, HAND.y), k(200, -215), k(1800, -215), k(2000, HAND.y)),
    track(
      "handL",
      "rotation",
      k(0, -HAND.rotation),
      k(400, -0.6),
      k(800, 0.1),
      k(1200, -0.6),
      k(1600, 0.1),
      k(2000, -HAND.rotation),
    ),
    track("handR", "x", k(0, HAND.x), k(200, 125), k(1800, 125), k(2000, HAND.x)),
    track("handR", "y", k(0, HAND.y), k(200, -215), k(1800, -215), k(2000, HAND.y)),
    track(
      "handR",
      "rotation",
      k(0, HAND.rotation),
      k(400, 0.6),
      k(800, -0.1),
      k(1200, 0.6),
      k(1600, -0.1),
      k(2000, HAND.rotation),
    ),
    ...shout(100, 1850, 2000),
  ],
};

/** Free spins awarded: a little side-to-side dance with a raised fist pump. */
const featureIntro: ClipDef = {
  id: "featureIntro",
  duration: 1600,
  loop: false,
  poster: 600,
  tracks: [
    track(
      "torso",
      "rotation",
      k(0, 0),
      k(200, -0.12),
      k(600, 0.12),
      k(1000, -0.12),
      k(1400, 0.08),
      k(1600, 0),
    ),
    track("hips", "x", k(0, 0), k(200, -10), k(600, 10), k(1000, -10), k(1400, 6), k(1600, 0)),
    track(
      "handR",
      "y",
      k(0, HAND.y),
      k(200, -200),
      k(400, -170),
      k(600, -200),
      k(800, -170),
      k(1000, -200),
      k(1400, -200),
      k(1600, HAND.y),
    ),
    track("handR", "x", k(0, HAND.x), k(200, 112), k(1400, 112), k(1600, HAND.x)),
    track("handR", "rotation", k(0, HAND.rotation), k(200, 0), k(1400, 0), k(1600, HAND.rotation)),
    ...shout(150, 1450, 1600),
  ],
};

/** Free spins over: waves. */
const featureOutro: ClipDef = {
  id: "featureOutro",
  duration: 1400,
  loop: false,
  poster: 300,
  tracks: [
    track("handR", "x", k(0, HAND.x), k(200, 120), k(1200, 120), k(1400, HAND.x)),
    track("handR", "y", k(0, HAND.y), k(200, -190), k(1200, -190), k(1400, HAND.y)),
    track(
      "handR",
      "rotation",
      k(0, HAND.rotation),
      k(200, 0.5),
      k(400, -0.2),
      k(600, 0.5),
      k(800, -0.2),
      k(1000, 0.5),
      k(1200, 0.2),
      k(1400, HAND.rotation),
    ),
    track("head", "rotation", k(0, 0), k(300, 0.08), k(1100, 0.08), k(1400, 0)),
  ],
};

/** Stake returned or a small win below the stake: a neutral nod, no celebration. */
const nod: ClipDef = {
  id: "nod",
  duration: 500,
  loop: false,
  poster: 250,
  tracks: [
    track("head", "y", k(0, 0), k(250, 6), k(500, 0)),
    track("head", "rotation", k(0, 0), k(250, 0.05), k(500, 0)),
  ],
};

export const MASCOT_CLIPS: readonly ClipDef[] = [
  idle,
  spin,
  win,
  bigWin,
  featureIntro,
  featureOutro,
  nod,
];
export type MascotClip =
  "idle" | "spin" | "win" | "bigWin" | "featureIntro" | "featureOutro" | "nod";
