/**
 * Data model of the in-house bone rig (ADR-0037). Everything here is plain
 * data, so rigs and clips can be stored as JSON, validated and tested
 * without Pixi.
 *
 * Coordinates: y grows downwards (screen space); rotation in radians,
 * clockwise. A part's transform is relative to its parent part.
 */

export interface Transform {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly alpha: number;
}

export type TransformProp = keyof Transform;
export const TRANSFORM_PROPS: readonly TransformProp[] = [
  "x",
  "y",
  "rotation",
  "scaleX",
  "scaleY",
  "alpha",
];

export const IDENTITY: Transform = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, alpha: 1 };

export interface PartDef {
  readonly id: string;
  /** Parent part id; omitted for root parts. Parents must be declared before children. */
  readonly parent?: string;
  /** Rest transform relative to the parent. Unspecified props take IDENTITY values. */
  readonly rest?: Partial<Transform>;
  /** Atlas frame drawn at this part's origin, if any (pure pivots have none). */
  readonly frame?: string;
  /** Point of the frame placed at the part's origin, as fractions of its size. */
  readonly anchor?: readonly [number, number];
  /** Draw order among all parts (higher on top); defaults to declaration order. */
  readonly z?: number;
}

/**
 * Rubber-hose limb: a rope from the origin of part `from` to the origin of
 * part `to`. When the ends come closer than `length` the hose bows out
 * sideways (direction `bend`: +1 or -1) so it never looks shorter.
 */
export interface LimbDef {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly length: number;
  readonly bend: 1 | -1;
  readonly width: number;
  /** Draw just below this part's z. */
  readonly z: number;
}

export interface RigDef {
  readonly id: string;
  readonly parts: readonly PartDef[];
  readonly limbs: readonly LimbDef[];
}

export type EaseName = "linear" | "inOutSine" | "outCubic" | "inCubic" | "outBack" | "step";

export interface Key {
  /** Time in ms from the clip start. */
  readonly t: number;
  readonly v: number;
  /** Easing from this key to the next. Default inOutSine. */
  readonly ease?: EaseName;
}

export interface Track {
  readonly part: string;
  readonly prop: TransformProp;
  /** Sorted by `t`, at least one key. Values are absolute (they replace the rest value). */
  readonly keys: readonly Key[];
}

export interface ClipDef {
  readonly id: string;
  readonly duration: number;
  readonly loop: boolean;
  readonly tracks: readonly Track[];
  /**
   * Time whose pose stands for the whole clip with reduced motion: the
   * player holds this pose instead of animating.
   */
  readonly poster: number;
}

/** Sampled overrides: part id → props that differ from rest. */
export type Pose = ReadonlyMap<string, Partial<Transform>>;
