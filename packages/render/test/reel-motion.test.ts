import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MOTION_BLUR,
  NORMAL_TIMING,
  REDUCED_MOTION_TIMING,
  TURBO_TIMING,
  ease,
  mod,
  motionBlurStrength,
  positionAt,
  reelSpeed,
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

describe("reel motion blur", () => {
  it("is zero below the onset speed and capped at the maximum", () => {
    expect(motionBlurStrength(0, 200)).toBe(0);
    expect(motionBlurStrength(MOTION_BLUR.onset, 200)).toBe(0);
    expect(motionBlurStrength(-MOTION_BLUR.onset / 2, 200)).toBe(0);
    const max = MOTION_BLUR.maxCellFraction * 200;
    expect(motionBlurStrength(MOTION_BLUR.full, 200)).toBeCloseTo(max);
    expect(motionBlurStrength(MOTION_BLUR.full * 10, 200)).toBeCloseTo(max);
    expect(motionBlurStrength(-MOTION_BLUR.full, 200)).toBeCloseTo(max);
  });

  it("grows monotonically with speed", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 100, noNaN: true }),
        fc.double({ min: 0, max: 100, noNaN: true }),
        (a, b) => {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          expect(motionBlurStrength(lo, 170)).toBeLessThanOrEqual(
            motionBlurStrength(hi, 170) + 1e-9,
          );
        },
      ),
    );
  });

  it("measures speed from the eased progress", () => {
    // Linear: 30 symbols in 1 s is 30 symbols per second everywhere.
    expect(reelSpeed((t) => t, 0.5, 30, 1000)).toBeCloseTo(30, 6);
    // outCubic: 3× the mean speed at the start, 0 at the end.
    expect(reelSpeed(ease.outCubic, 0, 18, 900)).toBeCloseTo(3 * 20, 0);
    expect(Math.abs(reelSpeed(ease.outCubic, 1, 18, 900))).toBeLessThan(0.1);
    expect(reelSpeed((t) => t, 0.5, 30, 0)).toBe(0);
  });

  it("fades out towards the stop, whatever the travel distance", () => {
    const max = MOTION_BLUR.maxCellFraction * 200;
    expect(motionBlurStrength(1000, 200, 0.5)).toBeCloseTo(max);
    expect(motionBlurStrength(1000, 200, 1 - MOTION_BLUR.fadeOut / 2)).toBeCloseTo(max / 2);
    expect(motionBlurStrength(1000, 200, 1)).toBe(0);
    fc.assert(
      fc.property(
        fc.integer({ min: 9, max: 18 + 120 }),
        fc.double({ min: 0.995, max: 1, noNaN: true }),
        (distance, t) => {
          const strength = motionBlurStrength(reelSpeed(ease.outBack, t, distance, 420), 170, t);
          expect(strength).toBeLessThan(0.05 * MOTION_BLUR.maxCellFraction * 170);
        },
      ),
    );
  });

  it("blurs fast reels and draws every stop sharp, with every timing", () => {
    for (const timing of [NORMAL_TIMING, TURBO_TIMING]) {
      for (const easing of [ease.outBack, ease.outCubic]) {
        const duration = spinDuration(0, timing);
        const distance = timing.minSymbols;
        expect(
          motionBlurStrength(reelSpeed(easing, 0.05, distance, duration), 170, 0.05),
        ).toBeGreaterThan(0);
        // With the minimum travel, the stop and the settle are already below the onset.
        for (let t = 0.85; t <= 1; t += 0.01)
          expect(motionBlurStrength(reelSpeed(easing, t, distance, duration), 170, t)).toBe(0);
      }
    }
  });
});
