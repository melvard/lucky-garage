import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FeatureStateError, applyFreeSpin, startFreeSpins } from "../src/index.js";
import type { FreeSpinsState, SpinEvaluation } from "../src/index.js";
import { model } from "./helpers.js";

/** A minimal free-spin evaluation with the given win and retrigger award. */
function freeSpin(totalWin: number, award = 0, mode: "free" | "base" = "free"): SpinEvaluation {
  return {
    mode,
    window: [],
    lineWins: [],
    scatter: { count: award > 0 ? 3 : 0, positions: [], pay: 0, freeSpinsAwarded: award },
    multiplier: 2,
    totalWin,
  };
}

describe("free-spins state machine", () => {
  it("starts active with the awarded spins", () => {
    expect(startFreeSpins(8)).toEqual({
      phase: "active",
      awarded: 8,
      played: 0,
      remaining: 8,
      retriggers: 0,
      totalWin: 0,
      sticky: [],
    });
    expect(() => startFreeSpins(0)).toThrow(FeatureStateError);
  });

  it("consumes one spin per step and accumulates wins", () => {
    const step = applyFreeSpin(model, startFreeSpins(2), freeSpin(40));
    expect(step).toMatchObject({ retrigger: "none", added: 0 });
    expect(step.state).toMatchObject({ phase: "active", played: 1, remaining: 1, totalWin: 40 });
  });

  it("reaches the terminal state when no spins remain", () => {
    const step = applyFreeSpin(model, startFreeSpins(1), freeSpin(10));
    expect(step.state.phase).toBe("complete");
    expect(() => applyFreeSpin(model, step.state, freeSpin(0))).toThrow(/complete/);
  });

  it("applies a retrigger", () => {
    const step = applyFreeSpin(model, startFreeSpins(8), freeSpin(0, 12));
    expect(step).toMatchObject({ retrigger: "applied", added: 12 });
    expect(step.state).toMatchObject({ awarded: 20, remaining: 19, retriggers: 1 });
  });

  it("caps retriggers at maxRetriggers (3) and keeps the spin's win", () => {
    let state: FreeSpinsState = startFreeSpins(8);
    for (let i = 0; i < 3; i += 1) state = applyFreeSpin(model, state, freeSpin(0, 8)).state;
    expect(state.retriggers).toBe(3);
    const capped = applyFreeSpin(model, state, freeSpin(50, 8));
    expect(capped).toMatchObject({ retrigger: "capped", added: 0 });
    expect(capped.state).toMatchObject({
      retriggers: 3,
      remaining: state.remaining - 1,
      totalWin: 50,
    });
  });

  it("rejects base-game spins", () => {
    expect(() => applyFreeSpin(model, startFreeSpins(8), freeSpin(0, 0, "base"))).toThrow(
      /free reel set/,
    );
  });

  it("always terminates with played = awarded and retriggers ≤ cap (property)", () => {
    const award = fc.constantFrom(0, 0, 0, 0, 8, 12, 20);
    fc.assert(
      fc.property(fc.constantFrom(8, 12, 20), fc.infiniteStream(award), (initial, awards) => {
        let state = startFreeSpins(initial);
        const iterator = awards[Symbol.iterator]();
        let steps = 0;
        while (state.phase === "active") {
          state = applyFreeSpin(model, state, freeSpin(1, iterator.next().value ?? 0)).state;
          steps += 1;
          expect(steps).toBeLessThanOrEqual(80);
        }
        expect(state.played).toBe(state.awarded);
        expect(state.remaining).toBe(0);
        expect(state.retriggers).toBeLessThanOrEqual(model.freeSpins.maxRetriggers);
        expect(state.totalWin).toBe(steps);
      }),
      { numRuns: 500 },
    );
  });
});
