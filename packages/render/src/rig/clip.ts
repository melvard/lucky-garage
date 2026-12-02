import type { ClipDef, EaseName, Key, Pose, RigDef, Track, Transform } from "./types.js";
import { TRANSFORM_PROPS } from "./types.js";

const EASES: Record<EaseName, (t: number) => number> = {
  linear: (t) => t,
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  outCubic: (t) => 1 - (1 - t) ** 3,
  inCubic: (t) => t ** 3,
  outBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
  step: () => 0,
};

/** Value of a track at time `t` (ms, already wrapped for looping clips). */
export function sampleTrack(keys: readonly Key[], t: number): number {
  const first = keys[0];
  if (first === undefined) throw new Error("Track without keys");
  if (t <= first.t) return first.v;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const a = keys[i] as Key;
    const b = keys[i + 1] as Key;
    if (t < b.t) {
      const span = b.t - a.t;
      const u = span <= 0 ? 1 : (t - a.t) / span;
      return a.v + (b.v - a.v) * EASES[a.ease ?? "inOutSine"](u);
    }
  }
  return (keys.at(-1) as Key).v;
}

/** Local clip time for an elapsed time: wraps when looping, clamps otherwise. */
export function clipTime(clip: ClipDef, elapsed: number): number {
  if (clip.duration <= 0) return 0;
  if (clip.loop) return ((elapsed % clip.duration) + clip.duration) % clip.duration;
  return Math.min(Math.max(elapsed, 0), clip.duration);
}

export function sampleClip(clip: ClipDef, elapsed: number): Pose {
  const t = clipTime(clip, elapsed);
  const pose = new Map<string, Partial<Record<keyof Transform, number>>>();
  for (const track of clip.tracks) {
    const entry = pose.get(track.part) ?? {};
    entry[track.prop] = sampleTrack(track.keys, t);
    pose.set(track.part, entry);
  }
  return pose;
}

/** Problems with a clip against a rig (unknown parts, unsorted keys, …); empty when valid. */
export function validateClip(rig: RigDef, clip: ClipDef): string[] {
  const parts = new Set(rig.parts.map((p) => p.id));
  const problems: string[] = [];
  const seen = new Set<string>();
  if (!(clip.duration > 0)) problems.push(`${clip.id}: duration must be positive`);
  if (clip.poster < 0 || clip.poster > clip.duration)
    problems.push(`${clip.id}: poster outside the clip`);
  clip.tracks.forEach((track: Track) => {
    const key = `${track.part}.${track.prop}`;
    if (!parts.has(track.part)) problems.push(`${clip.id}: unknown part ${track.part}`);
    if (!TRANSFORM_PROPS.includes(track.prop))
      problems.push(`${clip.id}: unknown prop ${track.prop}`);
    if (seen.has(key)) problems.push(`${clip.id}: duplicate track ${key}`);
    seen.add(key);
    if (track.keys.length === 0) problems.push(`${clip.id}: ${key} has no keys`);
    track.keys.forEach((k, i) => {
      if (k.t < 0 || k.t > clip.duration)
        problems.push(`${clip.id}: ${key} key at ${k.t} outside the clip`);
      const prev = track.keys[i - 1];
      if (prev !== undefined && k.t < prev.t) problems.push(`${clip.id}: ${key} keys not sorted`);
      if (!Number.isFinite(k.v)) problems.push(`${clip.id}: ${key} non-finite value`);
    });
    if (clip.loop && track.keys.length > 1) {
      const a = track.keys[0] as Key;
      const b = track.keys.at(-1) as Key;
      if (a.t !== 0 || b.t !== clip.duration || a.v !== b.v) {
        problems.push(
          `${clip.id}: looping track ${key} must start at 0 and end at duration with the same value`,
        );
      }
    }
  });
  return problems;
}
