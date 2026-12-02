import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ClipPlayer,
  MASCOT_CLIPS,
  MASCOT_RIG,
  apply,
  clipTime,
  hosePoints,
  localMatrix,
  multiply,
  sampleClip,
  sampleTrack,
  solveRig,
  validateClip,
  validateRig,
} from "../src/rig/index.js";
import type { ClipDef } from "../src/rig/index.js";

const clips = new Map(MASCOT_CLIPS.map((c) => [c.id, c]));

describe("clip sampling", () => {
  it("interpolates between keys, holds before the first and after the last", () => {
    const keys = [
      { t: 100, v: 0, ease: "linear" as const },
      { t: 200, v: 10 },
    ];
    expect(sampleTrack(keys, 0)).toBe(0);
    expect(sampleTrack(keys, 150)).toBe(5);
    expect(sampleTrack(keys, 500)).toBe(10);
  });

  it("step easing holds the value until the next key", () => {
    const keys = [
      { t: 0, v: 0, ease: "step" as const },
      { t: 100, v: 1, ease: "step" as const },
      { t: 200, v: 0 },
    ];
    expect(sampleTrack(keys, 99.9)).toBe(0);
    expect(sampleTrack(keys, 100)).toBe(1);
    expect(sampleTrack(keys, 199)).toBe(1);
    expect(sampleTrack(keys, 200)).toBe(0);
  });

  it("wraps looping clips and clamps one-shots", () => {
    const loop = { duration: 1000, loop: true } as ClipDef;
    const once = { duration: 1000, loop: false } as ClipDef;
    expect(clipTime(loop, 2500)).toBe(500);
    expect(clipTime(once, 2500)).toBe(1000);
  });

  it("is deterministic: same clip and time give the same pose", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...MASCOT_CLIPS),
        fc.double({ min: 0, max: 5000, noNaN: true }),
        (clip, t) => {
          expect(sampleClip(clip, t)).toEqual(sampleClip(clip, t));
        },
      ),
    );
  });
});

describe("mascot data", () => {
  it("has a valid rig and valid clips", () => {
    expect(validateRig(MASCOT_RIG)).toEqual([]);
    for (const clip of MASCOT_CLIPS) expect(validateClip(MASCOT_RIG, clip), clip.id).toEqual([]);
  });

  it("returns to the rest pose at the end of every one-shot clip", () => {
    const loopsAtRest = new Map(
      solveRig(MASCOT_RIG, sampleClip(clips.get("idle") as ClipDef, 0)).world,
    );
    for (const clip of MASCOT_CLIPS.filter((c) => !c.loop)) {
      const end = solveRig(MASCOT_RIG, sampleClip(clip, clip.duration)).world;
      for (const [part, m] of end) {
        const rest = loopsAtRest.get(part);
        expect(m.tx, `${clip.id}/${part}`).toBeCloseTo(rest?.tx ?? NaN, 6);
        expect(m.ty, `${clip.id}/${part}`).toBeCloseTo(rest?.ty ?? NaN, 6);
      }
    }
  });

  it("validation reports unknown parts and broken loops", () => {
    const bad: ClipDef = {
      id: "bad",
      duration: 100,
      loop: true,
      poster: 0,
      tracks: [
        { part: "tail", prop: "x", keys: [{ t: 0, v: 0 }] },
        {
          part: "head",
          prop: "y",
          keys: [
            { t: 0, v: 0 },
            { t: 100, v: 5 },
          ],
        },
      ],
    };
    const problems = validateClip(MASCOT_RIG, bad).join("\n");
    expect(problems).toMatch(/unknown part tail/);
    expect(problems).toMatch(/looping track head\.y/);
  });
});

describe("solver", () => {
  it("composes parent and child transforms", () => {
    const parent = localMatrix({
      x: 10,
      y: 0,
      rotation: Math.PI / 2,
      scaleX: 2,
      scaleY: 2,
      alpha: 1,
    });
    const child = localMatrix({ x: 5, y: 0, rotation: 0, scaleX: 1, scaleY: 1, alpha: 1 });
    const p = apply(multiply(parent, child), 0, 0);
    expect(p.x).toBeCloseTo(10);
    expect(p.y).toBeCloseTo(10);
  });

  it("places the head above the hips and the feet on the ground", () => {
    const solved = solveRig(MASCOT_RIG, new Map());
    expect(solved.world.get("footL")?.ty).toBe(0);
    expect(solved.world.get("head")?.ty).toBeLessThan(solved.world.get("hips")?.ty ?? 0);
    expect(solved.alpha.get("lidL")).toBe(0);
  });
});

describe("rubber-hose limbs", () => {
  const point = fc.record({
    x: fc.double({ min: -300, max: 300, noNaN: true }),
    y: fc.double({ min: -300, max: 300, noNaN: true }),
  });

  it("starts and ends exactly on the joints and never looks shorter than a straight line", () => {
    fc.assert(
      fc.property(
        point,
        point,
        fc.double({ min: 10, max: 400, noNaN: true }),
        fc.constantFrom(1 as const, -1 as const),
        (a, b, length, bend) => {
          const pts = hosePoints(a, b, length, bend, 12);
          expect(pts).toHaveLength(13);
          expect(pts[0]).toEqual(a);
          expect(pts[12]).toEqual(b);
          let arc = 0;
          for (let i = 1; i < pts.length; i += 1)
            arc += Math.hypot(
              (pts[i]?.x ?? 0) - (pts[i - 1]?.x ?? 0),
              (pts[i]?.y ?? 0) - (pts[i - 1]?.y ?? 0),
            );
          expect(arc).toBeGreaterThanOrEqual(Math.hypot(b.x - a.x, b.y - a.y) - 1e-6);
        },
      ),
    );
  });

  it("is straight when stretched and bows to the bend side when slack", () => {
    const straight = hosePoints({ x: 0, y: 0 }, { x: 100, y: 0 }, 100, 1, 4);
    expect(straight.every((p) => Math.abs(p.y) < 1e-9)).toBe(true);
    const slack = hosePoints({ x: 0, y: 0 }, { x: 60, y: 0 }, 100, 1, 4);
    expect(slack[2]?.y).toBeGreaterThan(0);
    const other = hosePoints({ x: 0, y: 0 }, { x: 60, y: 0 }, 100, -1, 4);
    expect(other[2]?.y).toBeLessThan(0);
  });
});

describe("ClipPlayer", () => {
  it("plays a one-shot over the base loop and resolves when it ends", async () => {
    const player = new ClipPlayer(clips, "idle");
    let done = false;
    const shot = player.play("win").then(() => (done = true));
    expect(player.current).toBe("win");
    player.advance(1199);
    await Promise.resolve();
    expect(done).toBe(false);
    player.advance(1);
    await shot;
    expect(done).toBe(true);
    expect(player.current).toBe("idle");
  });

  it("holds the poster pose with reduced motion and shortens one-shots", async () => {
    const player = new ClipPlayer(clips, "idle", { reducedMotion: true, reducedHoldMs: 300 });
    const shot = player.play("bigWin");
    const posed = player.pose();
    player.advance(100);
    expect(player.pose()).toEqual(posed);
    expect(posed).toEqual(sampleClip(clips.get("bigWin") as ClipDef, 500));
    player.advance(200);
    await shot;
    expect(player.current).toBe("idle");
    expect(player.pose()).toEqual(sampleClip(clips.get("idle") as ClipDef, 0));
  });

  it("is frame-rate independent: one big step equals many small ones", () => {
    const a = new ClipPlayer(clips, "spin");
    const b = new ClipPlayer(clips, "spin");
    a.advance(1000);
    for (let i = 0; i < 60; i += 1) b.advance(1000 / 60);
    const pa = [...a.pose()].flatMap(([, v]) => Object.values(v));
    const pb = [...b.pose()].flatMap(([, v]) => Object.values(v));
    pa.forEach((v, i) => {
      expect(v).toBeCloseTo(pb[i] ?? NaN, 6);
    });
  });
});
