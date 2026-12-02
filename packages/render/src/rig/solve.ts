import type { LimbDef, PartDef, Pose, RigDef, Transform } from "./types.js";
import { IDENTITY } from "./types.js";

/** 2D affine matrix [a b c d tx ty]: x' = a·x + c·y + tx, y' = b·x + d·y + ty. */
export interface Affine {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
}

export const AFFINE_IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

export function localMatrix(t: Transform): Affine {
  const cos = Math.cos(t.rotation);
  const sin = Math.sin(t.rotation);
  return {
    a: cos * t.scaleX,
    b: sin * t.scaleX,
    c: -sin * t.scaleY,
    d: cos * t.scaleY,
    tx: t.x,
    ty: t.y,
  };
}

/** parent ∘ child */
export function multiply(p: Affine, q: Affine): Affine {
  return {
    a: p.a * q.a + p.c * q.b,
    b: p.b * q.a + p.d * q.b,
    c: p.a * q.c + p.c * q.d,
    d: p.b * q.c + p.d * q.d,
    tx: p.a * q.tx + p.c * q.ty + p.tx,
    ty: p.b * q.tx + p.d * q.ty + p.ty,
  };
}

export function apply(m: Affine, x: number, y: number): { x: number; y: number } {
  return { x: m.a * x + m.c * y + m.tx, y: m.b * x + m.d * y + m.ty };
}

export function partTransform(part: PartDef, pose: Pose): Transform {
  return { ...IDENTITY, ...part.rest, ...pose.get(part.id) };
}

export interface Solved {
  /** Local transform of each part (rest + pose). */
  readonly local: ReadonlyMap<string, Transform>;
  /** World matrix of each part (rig space). */
  readonly world: ReadonlyMap<string, Affine>;
  /** Accumulated alpha. */
  readonly alpha: ReadonlyMap<string, number>;
}

export function solveRig(rig: RigDef, pose: Pose): Solved {
  const local = new Map<string, Transform>();
  const world = new Map<string, Affine>();
  const alpha = new Map<string, number>();
  for (const part of rig.parts) {
    const t = partTransform(part, pose);
    local.set(part.id, t);
    const parentWorld = part.parent === undefined ? AFFINE_IDENTITY : world.get(part.parent);
    if (parentWorld === undefined)
      throw new Error(`Part ${part.id} declared before its parent ${String(part.parent)}`);
    world.set(part.id, multiply(parentWorld, localMatrix(t)));
    alpha.set(part.id, (part.parent === undefined ? 1 : (alpha.get(part.parent) ?? 1)) * t.alpha);
  }
  return { local, world, alpha };
}

/**
 * Rubber-hose curve between two points: a quadratic Bézier whose control
 * point bows out sideways so the curve's apparent length stays near
 * `length`. Fully stretched (distance ≥ length) it is a straight line.
 * Returns `segments + 1` points, first and last exactly on the ends.
 */
export function hosePoints(
  from: { x: number; y: number },
  to: { x: number; y: number },
  length: number,
  bend: 1 | -1,
  segments: number,
): { x: number; y: number }[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  // Height of an isosceles triangle with legs length/2 and base dist; the
  // Bézier control point sits at twice that (the curve reaches half of it).
  const sag = dist >= length ? 0 : Math.sqrt((length / 2) ** 2 - (dist / 2) ** 2);
  const nx = dist === 0 ? 0 : -dy / dist;
  const ny = dist === 0 ? 1 : dx / dist;
  const cx = (from.x + to.x) / 2 + nx * sag * bend;
  const cy = (from.y + to.y) / 2 + ny * sag * bend;
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const u = i / segments;
    const w0 = (1 - u) ** 2;
    const w1 = 2 * (1 - u) * u;
    const w2 = u ** 2;
    points.push({ x: w0 * from.x + w1 * cx + w2 * to.x, y: w0 * from.y + w1 * cy + w2 * to.y });
  }
  points[0] = { ...from };
  points[segments] = { ...to };
  return points;
}

export function limbPoints(
  limb: LimbDef,
  solved: Solved,
  segments = 12,
): { x: number; y: number }[] {
  const a = solved.world.get(limb.from);
  const b = solved.world.get(limb.to);
  if (a === undefined || b === undefined) throw new Error(`Limb ${limb.id} joins unknown parts`);
  return hosePoints({ x: a.tx, y: a.ty }, { x: b.tx, y: b.ty }, limb.length, limb.bend, segments);
}

/** Problems with a rig definition; empty when valid. */
export function validateRig(rig: RigDef): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const part of rig.parts) {
    if (seen.has(part.id)) problems.push(`duplicate part ${part.id}`);
    if (part.parent !== undefined && !seen.has(part.parent))
      problems.push(`part ${part.id}: parent ${part.parent} not declared before it`);
    seen.add(part.id);
  }
  for (const limb of rig.limbs) {
    if (!seen.has(limb.from) || !seen.has(limb.to)) problems.push(`limb ${limb.id}: unknown end`);
    if (!(limb.length > 0)) problems.push(`limb ${limb.id}: length must be positive`);
  }
  return problems;
}
