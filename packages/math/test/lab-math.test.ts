import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ONE_R,
  ZERO_R,
  add,
  analyticFreeSpinClasses,
  analyticRound,
  attributedLineWin,
  buildTables,
  enumerateAll,
  equals,
  exactStatistics,
  featureDistribution,
  featureMoments,
  lineWinOf,
  mul,
  rational,
  rtpBreakdown,
  toNumber,
} from "../src/index.js";
import { model } from "./helpers.js";
import { toyModel } from "./toy.js";

describe("attributedLineWin", () => {
  it("pays exactly what lineWinOf pays (property)", () => {
    const t = buildTables(model, "base");
    const stride = model.reels + 1;
    const sym = fc.integer({ min: 0, max: model.symbols.length - 1 });
    fc.assert(
      fc.property(fc.tuple(sym, sym, sym, sym, sym), (xs) => {
        const [a, b, c, d, e] = xs;
        const expected = lineWinOf(a, b, c, d, e, t.wild, t.isRegular, t.pays, stride);
        const got = attributedLineWin(xs, t.wild, t.isRegular, t.pays, stride);
        expect(got.pay).toBe(expected);
        if (got.pay > 0) expect(t.pays[got.symbol * stride + got.count]).toBe(got.pay);
      }),
      { numRuns: 5000 },
    );
  });
});

describe("rtpBreakdown", () => {
  it.each([
    ["toy", toyModel],
    ["canonical", model],
  ] as const)("components sum exactly to the round RTP (%s)", (_name, m) => {
    const b = rtpBreakdown(m);
    expect(equals(b.rtp, analyticRound(m).rtp)).toBe(true);
    const base = b.components
      .filter((c) => c.mode === "base")
      .reduce((s, c) => add(s, c.rtp), ZERO_R);
    expect(equals(base, analyticRound(m).rtpBase)).toBe(true);
    for (const c of b.components) expect(c.rtp.num > 0n).toBe(true);
  });

  it("equals the enumeration on the toy model", () => {
    const exact = exactStatistics(
      toyModel,
      enumerateAll(toyModel, "base"),
      enumerateAll(toyModel, "free"),
    );
    expect(equals(rtpBreakdown(toyModel).rtp, exact.round.rtp)).toBe(true);
  });
});

describe("featureDistribution", () => {
  it("is a probability distribution whose mean equals E[N] from the chain", () => {
    const classes = analyticFreeSpinClasses(toyModel);
    const R = toyModel.freeSpins.maxRetriggers;
    for (const award of [...new Set(classes.map((c) => c.award))].filter((a) => a > 0)) {
      const d = featureDistribution(classes, R, award);
      const total = d.spins.reduce((s, [, p]) => add(s, p), ZERO_R);
      expect(equals(total, ONE_R)).toBe(true);
      expect(
        equals(
          d.retriggers.reduce((s, p) => add(s, p), ZERO_R),
          ONE_R,
        ),
      ).toBe(true);
      const mean = d.spins.reduce((s, [n, p]) => add(s, mul(rational(n), p)), ZERO_R);
      expect(equals(mean, featureMoments(classes, R, award).spins)).toBe(true);
      expect(d.spins[0]?.[0]).toBe(award);
    }
  });

  it("without retriggers plays exactly the award", () => {
    const classes = [
      { award: 0, probability: rational(9, 10), winMoment1: ZERO_R, winMoment2: ZERO_R },
      { award: 5, probability: rational(1, 10), winMoment1: ZERO_R, winMoment2: ZERO_R },
    ];
    const d = featureDistribution(classes, 0, 8);
    expect(d.spins).toHaveLength(1);
    expect(d.spins[0]?.[0]).toBe(8);
    const one = featureDistribution(classes, 1, 2);
    // P(no retrigger in 2 spins) = 0.81
    expect(toNumber(one.retriggers[0] ?? ZERO_R)).toBeCloseTo(0.81, 12);
  });

  it("runs on the canonical feature in reasonable time", () => {
    const classes = analyticFreeSpinClasses(model);
    const t = performance.now();
    const d = featureDistribution(classes, model.freeSpins.maxRetriggers, 8);
    expect(performance.now() - t).toBeLessThan(5000);
    const mean = d.spins.reduce((s, [n, p]) => s + n * toNumber(p), 0);
    expect(mean).toBeCloseTo(toNumber(analyticRound(model).spinsByAward.get(8) ?? ZERO_R), 9);
  });
});

describe("Monte Carlo round-win buckets", () => {
  it("count every round once and merge by addition", async () => {
    const {
      Xoshiro128StarStar,
      ROUND_WIN_BUCKETS,
      mergeAccumulators,
      monteCarloTables,
      simulateRounds,
    } = await import("../src/index.js");
    const tables = monteCarloTables(toyModel);
    const a = simulateRounds(toyModel, tables, Xoshiro128StarStar.fromSeed(1), 3000);
    const b = simulateRounds(toyModel, tables, Xoshiro128StarStar.fromSeed(2), 2000);
    expect(a.winBuckets).toHaveLength(ROUND_WIN_BUCKETS.length);
    expect(a.winBuckets.reduce((s, n) => s + n, 0)).toBe(3000);
    const m = mergeAccumulators(a, b);
    expect(m.winBuckets.reduce((s, n) => s + n, 0)).toBe(5000);
    // Rounds with a zero win are exactly those that did not hit (or hit only via free spins awarding 0).
    expect(a.winBuckets[0]).toBeLessThanOrEqual(3000 - a.hits + a.triggers);
  });
});
