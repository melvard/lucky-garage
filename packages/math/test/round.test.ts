import { describe, expect, it } from "vitest";
import { SequenceRng, Xoshiro128StarStar, drawStops, playRound } from "../src/index.js";
import type { RoundOutcome } from "../src/index.js";
import { idx, model } from "./helpers.js";

function checkInvariants(round: RoundOutcome): void {
  expect(round.totalWin).toBe(round.baseWin + round.featureWin);
  expect(round.featureWin).toBe(round.freeSpins.reduce((t, f) => t + f.spin.totalWin, 0));
  if (round.feature === null) {
    expect(round.freeSpins).toHaveLength(0);
  } else {
    expect(round.feature.phase).toBe("complete");
    expect(round.freeSpins).toHaveLength(round.feature.awarded);
    expect(round.feature.retriggers).toBeLessThanOrEqual(model.freeSpins.maxRetriggers);
    expect(round.freeSpins.every((f) => f.spin.mode === "free" && f.spin.multiplier === 2)).toBe(
      true,
    );
  }
}

describe("rounds", () => {
  it("draws one in-range stop per reel", () => {
    const rng = Xoshiro128StarStar.fromSeed(1);
    for (let i = 0; i < 200; i += 1) {
      const stops = drawStops(model, "base", rng);
      expect(stops).toHaveLength(5);
      expect(stops.every((s) => s >= 0 && s < 36)).toBe(true);
    }
  });

  it("is reproducible from a seed", () => {
    const a = playRound(model, Xoshiro128StarStar.fromSeed(99));
    const b = playRound(model, Xoshiro128StarStar.fromSeed(99));
    expect(a).toEqual(b);
  });

  it("satisfies win and feature invariants over many rounds", () => {
    const rng = Xoshiro128StarStar.fromSeed(12345);
    let features = 0;
    for (let i = 0; i < 5000; i += 1) {
      const round = playRound(model, rng);
      checkInvariants(round);
      if (round.feature) features += 1;
    }
    expect(features).toBeGreaterThan(0);
  });

  it("plays a forced free-spins feature to completion", () => {
    const scatter = idx("scatter");
    const strip = (mode: "base" | "free", reel: number) =>
      model.strips[mode][reel] ?? new Uint8Array();
    /** Stop that puts the reel's scatter in the top row. */
    const scatterStop = (reel: number) => strip("base", reel).indexOf(scatter);
    /** First stop whose 3 visible positions contain no scatter. */
    const stopWithout = (mode: "base" | "free", reel: number) => {
      const s = strip(mode, reel);
      return (
        [...s.keys()].find((stop) =>
          [0, 1, 2].every((row) => s[(stop + row) % s.length] !== scatter),
        ) ?? 0
      );
    };
    const base = [
      scatterStop(0),
      scatterStop(1),
      scatterStop(2),
      stopWithout("base", 3),
      stopWithout("base", 4),
    ];
    const freeNoScatter = [0, 1, 2, 3, 4].map((reel) => stopWithout("free", reel));
    const rng = new SequenceRng([
      ...base,
      ...Array.from({ length: 8 }, () => freeNoScatter).flat(),
    ]);

    const round = playRound(model, rng);
    expect(round.baseSpin.scatter).toMatchObject({ count: 3, pay: 80, freeSpinsAwarded: 8 });
    expect(round.feature).toMatchObject({
      phase: "complete",
      awarded: 8,
      played: 8,
      retriggers: 0,
    });
    expect(round.freeSpins).toHaveLength(8);
    checkInvariants(round);
  });
});
