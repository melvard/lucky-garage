import fc from "fast-check";
import { assertValidConfig } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import {
  SequenceRng,
  Xoshiro128StarStar,
  analyticExpectation,
  buildTables,
  classMoments,
  compileModel,
  emptyAccumulator,
  emptyHistogram,
  enumerateAll,
  enumerateRange,
  equals,
  evaluateFast,
  evaluateSpin,
  exactStatistics,
  featureMoments,
  mergeAccumulators,
  mergeHistograms,
  monteCarloTables,
  playRound,
  rational,
  simulateRounds,
  summarize,
  toFractionString,
  toNumber,
  wilson,
  zScore,
} from "../src/index.js";
import type { Model, SpinClass } from "../src/index.js";
import { model } from "./helpers.js";
import { toyConfigJson, toyModel } from "./toy.js";

const stopsArb = (m: Model, mode: "base" | "free") =>
  fc.tuple(...m.strips[mode].map((s) => fc.integer({ min: 0, max: s.length - 1 })));

describe("fast evaluator", () => {
  it.each(["base", "free"] as const)(
    "agrees with evaluateSpin on random %s stops (property)",
    (mode) => {
      const t = buildTables(model, mode);
      const out = new Int32Array(1);
      fc.assert(
        fc.property(stopsArb(model, mode), (stops) => {
          const reference = evaluateSpin(model, mode, stops);
          expect(evaluateFast(t, stops, out)).toBe(reference.totalWin);
          expect(out[0]).toBe(reference.scatter.count);
        }),
        { numRuns: 3000 },
      );
    },
  );
});

describe("exhaustive enumeration (toy model)", () => {
  const base = enumerateAll(toyModel, "base");
  const free = enumerateAll(toyModel, "free");

  it("visits every stop vector exactly once", () => {
    expect(base.combinations).toBe(10 ** 5);
    expect(free.combinations).toBe(10 ** 5);
    const total = classMoments(base).reduce((acc, m) => acc + m.count, 0n);
    expect(total).toBe(100_000n);
  });

  it("gives the same histogram when split by reel-1 ranges and merged", () => {
    const t = buildTables(toyModel, "base");
    const merged = mergeHistograms(
      enumerateRange(t, 0, 4),
      enumerateRange(t, 4, 10, emptyHistogram(t)),
    );
    expect(merged.combinations).toBe(base.combinations);
    expect(classMoments(merged)).toEqual(classMoments(base));
    expect(() => enumerateRange(t, 0, 11)).toThrow(RangeError);
  });

  it.each(["base", "free"] as const)(
    "analytic expectation equals enumeration exactly (%s)",
    (mode) => {
      const h = mode === "base" ? base : free;
      const enumerated = rational(
        classMoments(h).reduce((acc, m) => acc + m.sum, 0n),
        BigInt(h.combinations),
      );
      const analytic = analyticExpectation(toyModel, mode);
      expect(toFractionString(analytic.spin)).toBe(toFractionString(enumerated));
    },
  );

  it("scatter-count distribution matches enumeration exactly", () => {
    const analytic = analyticExpectation(toyModel, "base").scatterDistribution;
    classMoments(base).forEach((m, k) => {
      expect(analytic[k]).toEqual(rational(m.count, 100_000n));
    });
  });

  it("exact RTP agrees with Monte Carlo within the 99.9% interval", () => {
    const stats = exactStatistics(toyModel, base, free);
    const acc = simulateRounds(
      toyModel,
      monteCarloTables(toyModel),
      Xoshiro128StarStar.fromSeed(4242),
      300_000,
    );
    const summary = summarize(acc, toyModel.lineCount);
    expect(Math.abs(zScore(summary, toNumber(stats.round.rtp)))).toBeLessThan(3.29);
    expect(stats.round.rtp).toEqual(add3(stats.round.rtpBase, stats.round.rtpFeature));
    // 300,000 simulated rounds: ~1 s alone, several seconds when every test file runs in parallel.
  }, 30_000);

  it("round hit frequency counts base wins and free-spin awards", () => {
    const stats = exactStatistics(toyModel, base, free);
    expect(toNumber(stats.round.hitFrequency)).toBeGreaterThanOrEqual(
      toNumber(stats.base.hitFrequency),
    );
  });
});

function add3(a: { num: bigint; den: bigint }, b: { num: bigint; den: bigint }) {
  return rational(a.num * b.den + b.num * a.den, a.den * b.den);
}

describe("free-spins Markov chain", () => {
  // Class A: no retrigger, p = 3/4, win 2. Class B: adds 1 spin, p = 1/4, win 4.
  const classes: SpinClass[] = [
    {
      award: 0,
      probability: rational(3n, 4n),
      winMoment1: rational(3n, 2n),
      winMoment2: rational(3n),
    },
    { award: 1, probability: rational(1n, 4n), winMoment1: rational(1n), winMoment2: rational(4n) },
  ];

  it("matches a hand-computed chain (1 spin, 1 retrigger allowed)", () => {
    // E[F] = 3/4·2 + 1/4·(4 + 5/2) = 25/8;  E[F²] = 3/4·4 + 1/4·(3/4·36 + 1/4·64) = 55/4.
    const m = featureMoments(classes, 1, 1);
    expect(m.win).toEqual(rational(25n, 8n));
    expect(m.winSquared).toEqual(rational(55n, 4n));
    expect(m.spins).toEqual(rational(5n, 4n));
  });

  it("reduces to independent spins when retriggers are disabled", () => {
    // a spins, mean μ = 5/2, second moment 7: E[F] = aμ, E[F²] = a·7 + a(a−1)μ².
    const m = featureMoments(classes, 0, 8);
    expect(m.spins).toEqual(rational(8n));
    expect(m.win).toEqual(rational(20n));
    expect(m.winSquared).toEqual(rational(8n * 7n * 4n + 8n * 7n * 25n, 4n));
  });

  it("rejects an invalid initial award", () => {
    expect(() => featureMoments(classes, 1, 0)).toThrow(RangeError);
  });
});

describe("Monte Carlo", () => {
  it("plays exactly the same rounds as playRound for the same random stream", () => {
    const a = Xoshiro128StarStar.fromSeed(31);
    const b = Xoshiro128StarStar.fromSeed(31);
    let sum = 0;
    let triggers = 0;
    let spins = 0;
    for (let i = 0; i < 3000; i += 1) {
      const r = playRound(model, a);
      sum += r.totalWin;
      if (r.feature) triggers += 1;
      spins += r.freeSpins.length;
    }
    const acc = simulateRounds(model, monteCarloTables(model), b, 3000);
    expect(acc).toMatchObject({ rounds: 3000, sum, triggers, freeSpins: spins });
    expect(a.getState()).toEqual(b.getState());
  });

  it("is deterministic and mergeable", () => {
    const tables = monteCarloTables(toyModel);
    const one = simulateRounds(toyModel, tables, Xoshiro128StarStar.fromSeed(5), 2000);
    const again = simulateRounds(toyModel, tables, Xoshiro128StarStar.fromSeed(5), 2000);
    expect(again).toEqual(one);
    const merged = mergeAccumulators(one, emptyAccumulator());
    expect(merged).toEqual(one);
  });

  it("forces a known round through a SequenceRng", () => {
    const acc = simulateRounds(model, monteCarloTables(model), new SequenceRng([0, 0, 0, 0, 0]), 1);
    expect(acc.sum).toBe(evaluateSpin(model, "base", [0, 0, 0, 0, 0]).totalWin);
  });

  it("summarises with standard errors and intervals", () => {
    const s = summarize(
      {
        ...emptyAccumulator(),
        rounds: 4,
        sum: 80,
        sumSquares: 3200,
        hits: 2,
        baseSum: 80,
        baseSumSquares: 3200,
      },
      20,
    );
    // Wins 0, 0, 40, 40 coins → W/B = 0, 0, 2, 2: mean 1, sample variance 4/3.
    expect(s.rtp).toBe(1);
    expect(s.standardDeviation).toBeCloseTo(Math.sqrt(4 / 3), 12);
    expect(s.standardError).toBeCloseTo(Math.sqrt(4 / 3) / 2, 12);
    expect(s.hitFrequency).toBe(0.5);
    expect(() => summarize(emptyAccumulator(), 20)).toThrow(RangeError);
  });

  it("Wilson interval contains the proportion and stays within [0, 1]", () => {
    const [lo, hi] = wilson(0.3, 1000, 1.96);
    expect(lo).toBeLessThan(0.3);
    expect(hi).toBeGreaterThan(0.3);
    const [lo0, hi0] = wilson(0, 50, 1.96);
    expect(lo0).toBeCloseTo(0, 12);
    expect(hi0).toBeLessThan(0.1);
  });
});

describe("strip order", () => {
  it("does not change expectations, only the joint distribution across rows", () => {
    const json = toyConfigJson();
    const sets = json["reelSets"] as { base: string[][]; free: string[][] };
    json["reelSets"] = { base: sets.base.map((s) => [...s].reverse()), free: sets.free };
    const reversed = compileModel(assertValidConfig(json));
    const sumOf = (m: Model) =>
      classMoments(enumerateAll(m, "base")).reduce((acc, c) => acc + c.sum, 0n);
    expect(sumOf(reversed)).toBe(sumOf(toyModel));
    expect(
      equals(
        analyticExpectation(reversed, "base").spin,
        analyticExpectation(toyModel, "base").spin,
      ),
    ).toBe(true);
  });
});
