import { CANONICAL_CONFIG, assertValidConfig } from "@lucky-garage/domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  Xoshiro128StarStar,
  analyticRound,
  applyFreeSpin,
  buildTables,
  cellBit,
  compileModel,
  estimateStickyRound,
  evaluateFastHeld,
  evaluateSpin,
  playRound,
  startFreeSpins,
  toNumber,
  wildPositions,
} from "../src/index.js";
import type { Model, Position } from "../src/index.js";
import { model } from "./helpers.js";

/** The canonical configuration with sticky wilds switched on (ADR-0060). */
const sticky: Model = compileModel(
  assertValidConfig({
    ...CANONICAL_CONFIG,
    features: {
      freeSpins: { ...CANONICAL_CONFIG.features.freeSpins, stickyWilds: true },
    },
  }),
);
const WILD = model.symbols[model.wild]?.id;

describe("sticky wilds: held cells", () => {
  it("is off unless the configuration turns it on", () => {
    expect(model.freeSpins.stickyWilds).toBe(false);
    expect(sticky.freeSpins.stickyWilds).toBe(true);
  });

  it("shows the wild on every held cell, whatever the reel stopped on", () => {
    const held: Position[] = [
      [0, 0],
      [2, 1],
      [4, 2],
    ];
    const spin = evaluateSpin(sticky, "free", [0, 0, 0, 0, 0], held);
    for (const [reel, row] of held) expect(spin.window[reel]?.[row]).toBe(WILD);
    expect(spin.sticky).toEqual(held);
  });

  it("leaves a spin unchanged when nothing is held, and refuses held wilds in the base game", () => {
    const stops = [3, 7, 11, 2, 5];
    expect(evaluateSpin(sticky, "free", stops, [])).toEqual(evaluateSpin(sticky, "free", stops));
    expect(evaluateSpin(sticky, "free", stops).sticky).toBeUndefined();
    expect(() => evaluateSpin(sticky, "base", stops, [[0, 0]])).toThrow(/free spins/);
    expect(() => evaluateSpin(sticky, "free", stops, [[0, 3]])).toThrow(/outside/);
  });

  it("holds every wild that lands during the feature, and never releases one", () => {
    const rng = Xoshiro128StarStar.fromSeed(11);
    let state = startFreeSpins(30);
    let previous: readonly Position[] = [];
    while (state.phase === "active") {
      const stops = sticky.strips.free.map((s) => rng.nextInt(s.length));
      const spin = evaluateSpin(sticky, "free", stops, state.sticky);
      state = applyFreeSpin(sticky, state, spin).state;
      const key = (p: Position) => `${p[0]}:${p[1]}`;
      expect(new Set(state.sticky.map(key))).toEqual(
        new Set([...previous, ...wildPositions(sticky, spin.window)].map(key)),
      );
      previous = state.sticky;
    }
    expect(previous.length).toBeGreaterThan(0);
  });

  it("holds nothing when the option is off", () => {
    const spin = evaluateSpin(model, "free", [0, 1, 2, 3, 4]);
    expect(applyFreeSpin(model, startFreeSpins(5), spin).state.sticky).toEqual([]);
  });

  it("makes later free spins of a round show the earlier wilds", () => {
    for (let seed = 1; seed < 400; seed += 1) {
      const round = playRound(sticky, Xoshiro128StarStar.fromSeed(seed));
      round.freeSpins.forEach(({ spin }, i) => {
        if (i === 0) expect(spin.sticky).toBeUndefined();
        for (const [reel, row] of spin.sticky ?? []) expect(spin.window[reel]?.[row]).toBe(WILD);
      });
    }
  });
});

describe("sticky wilds: fast evaluator", () => {
  const t = buildTables(sticky, "free");
  const out = new Int32Array(2);
  const cells = new Uint8Array(15);

  it("agrees with evaluateSpin on random stops and held cells (property)", () => {
    fc.assert(
      fc.property(
        fc.tuple(...t.lengths.map((n) => fc.integer({ min: 0, max: n - 1 }))),
        fc.integer({ min: 0, max: (1 << 15) - 1 }),
        (stops, mask) => {
          const held: Position[] = [];
          for (let reel = 0; reel < 5; reel += 1)
            for (let row = 0; row < 3; row += 1)
              if (mask & cellBit(3, reel, row)) held.push([reel, row]);
          const reference = evaluateSpin(sticky, "free", stops, held);
          expect(evaluateFastHeld(t, stops, mask, out, cells)).toBe(reference.totalWin);
          expect(out[0]).toBe(reference.scatter.count);
          let wilds = 0;
          for (const [reel, row] of wildPositions(sticky, reference.window))
            wilds |= cellBit(3, reel, row);
          expect(out[1]).toBe(wilds);
        },
      ),
      { numRuns: 400, seed: 20261203 },
    );
  });
});

describe("sticky wilds: RTP estimate", () => {
  it("reproduces the exact RTP when nothing is held (estimator check)", () => {
    const e = estimateStickyRound(model, { features: 20_000 });
    const exact = toNumber(analyticRound(model).rtp);
    expect(e.ci95[0]).toBeLessThan(exact);
    expect(e.ci95[1]).toBeGreaterThan(exact);
    expect(e.rtpBase).toEqual(analyticRound(model).rtpBase);
  });

  it("keeps the base game exact and is reproducible from its seed", () => {
    const a = estimateStickyRound(sticky, { features: 3_000 });
    const b = estimateStickyRound(sticky, { features: 3_000 });
    expect(a).toEqual(b);
    expect(a.rtpBase).toEqual(analyticRound(sticky).rtpBase);
    expect(a.rtpFeature).toBeGreaterThan(toNumber(analyticRound(model).rtpFeature));
  });
});
