import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  NORMAL_TIMING,
  REDUCED_MOTION_TIMING,
  mod,
  positionAt,
  spinDuration,
  travelDistance,
  visibleSymbols,
} from "../src/index.js";

describe("reel motion", () => {
  it("always lands exactly on the target stop after at least the minimum travel", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 10, max: 120 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 0, max: 40 }),
        (length, fromRaw, targetRaw, minSymbols) => {
          const from = fromRaw % length;
          const target = targetRaw % length;
          const d = travelDistance(from, target, length, minSymbols);
          expect(d).toBeGreaterThanOrEqual(minSymbols);
          expect(d).toBeLessThan(minSymbols + length);
          expect(mod(positionAt(from, d, 1), length)).toBe(target);
          expect(positionAt(from, d, 0)).toBe(from);
        },
      ),
    );
  });

  it("shows the real strip in order: window at the stop is strip[stop..stop+2]", () => {
    const visible = visibleSymbols(36, 40, 3);
    expect(visible.map((v) => v.index)).toEqual([36, 37, 38, 39]);
    expect(visible.map((v) => v.offset)).toEqual([0, 1, 2, 3]);
    const wrapped = visibleSymbols(-1.25, 40, 3);
    expect(wrapped.map((v) => v.index)).toEqual([38, 39, 0, 1]);
    expect(wrapped[0]?.offset).toBeCloseTo(-0.75);
  });

  it("uses outcome-independent timing: reels stop left to right with a fixed stagger", () => {
    for (const timing of [NORMAL_TIMING, REDUCED_MOTION_TIMING]) {
      const durations = [0, 1, 2, 3, 4].map((r) => spinDuration(r, timing));
      for (let r = 1; r < 5; r += 1) {
        expect((durations[r] ?? 0) - (durations[r - 1] ?? 0)).toBe(timing.staggerMs);
      }
    }
    expect(spinDuration(4, REDUCED_MOTION_TIMING)).toBeLessThan(spinDuration(4, NORMAL_TIMING) / 2);
  });
});
