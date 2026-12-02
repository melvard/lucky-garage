import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SequenceRng, Xoshiro128StarStar, splitMix32, uniformInt } from "../src/index.js";

describe("Xoshiro128**", () => {
  it("matches the reference output for state [1, 2, 3, 4]", () => {
    // Derived by hand from the reference algorithm (docs/MATHEMATICAL_MODEL.md §12).
    const rng = new Xoshiro128StarStar([1, 2, 3, 4]);
    expect([rng.nextUint32(), rng.nextUint32(), rng.nextUint32()]).toEqual([11520, 0, 5927040]);
    expect(rng.draws).toBe(3);
  });

  it("is deterministic for a seed and differs between seeds", () => {
    const take = (seed: number) => {
      const rng = Xoshiro128StarStar.fromSeed(seed);
      return Array.from({ length: 8 }, () => rng.nextUint32());
    };
    expect(take(42)).toEqual(take(42));
    expect(take(42)).not.toEqual(take(43));
  });

  it("resumes exactly from a recorded state", () => {
    const rng = Xoshiro128StarStar.fromSeed(7);
    for (let i = 0; i < 100; i += 1) rng.nextUint32();
    const resumed = new Xoshiro128StarStar(rng.getState());
    expect(Array.from({ length: 5 }, () => resumed.nextUint32())).toEqual(
      Array.from({ length: 5 }, () => rng.nextUint32()),
    );
  });

  it("rejects invalid states", () => {
    expect(() => new Xoshiro128StarStar([0, 0, 0, 0])).toThrow(RangeError);
    expect(() => new Xoshiro128StarStar([1, 2, 3, 2 ** 32])).toThrow(RangeError);
    expect(() => new Xoshiro128StarStar([1, 2, 3, -1])).toThrow(RangeError);
  });

  it("produces 32-bit unsigned integers (property)", () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const x = Xoshiro128StarStar.fromSeed(seed).nextUint32();
        expect(Number.isInteger(x) && x >= 0 && x < 2 ** 32).toBe(true);
      }),
    );
  });

  it("draws reel stops roughly uniformly (60,000 draws over 6 values)", () => {
    const rng = Xoshiro128StarStar.fromSeed(2026);
    const counts = new Array<number>(6).fill(0);
    for (let i = 0; i < 60_000; i += 1) {
      const k = rng.nextInt(6);
      counts[k] = (counts[k] ?? 0) + 1;
    }
    // Chi-square with 5 degrees of freedom; 20.5 is the 0.1% critical value.
    const chi2 = counts.reduce((acc, c) => acc + (c - 10_000) ** 2 / 10_000, 0);
    expect(chi2).toBeLessThan(20.5);
  });
});

describe("uniformInt (rejection sampling)", () => {
  it("discards draws in the incomplete top block", () => {
    // 2^32 mod 3 = 1, so the single value 2^32 − 1 must be rejected.
    const values = [2 ** 32 - 1, 7];
    let i = 0;
    expect(uniformInt(() => values[i++] ?? 0, 3)).toBe(1);
    expect(i).toBe(2);
  });

  it("stays in range (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1000 }), fc.integer(), (bound, seed) => {
        const k = Xoshiro128StarStar.fromSeed(seed).nextInt(bound);
        expect(k >= 0 && k < bound && Number.isInteger(k)).toBe(true);
      }),
    );
  });

  it("rejects invalid bounds", () => {
    expect(() => uniformInt(() => 0, 0)).toThrow(RangeError);
    expect(() => uniformInt(() => 0, 2.5)).toThrow(RangeError);
  });
});

describe("splitMix32 and SequenceRng", () => {
  it("splitMix32 is deterministic", () => {
    const a = splitMix32(1);
    const b = splitMix32(1);
    expect([a(), a()]).toEqual([b(), b()]);
  });

  it("SequenceRng replays fixed values and checks bounds", () => {
    const rng = new SequenceRng([3, 0]);
    expect(rng.nextInt(4)).toBe(3);
    expect(rng.nextInt(1)).toBe(0);
    expect(() => rng.nextInt(4)).toThrow(/exhausted/);
    expect(() => new SequenceRng([5]).nextInt(5)).toThrow(/outside/);
  });
});
