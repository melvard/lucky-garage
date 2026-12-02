import { describe, expect, it } from "vitest";
import {
  ONE_R,
  combinationCount,
  rational,
  stopProbability,
  stopVectorProbability,
  sum,
  symbolCounts,
  symbolProbability,
} from "../src/index.js";
import type { SymbolId } from "@lucky-garage/domain";
import { model } from "./helpers.js";

describe("reel probability", () => {
  it("counts every strip position exactly once", () => {
    for (const mode of ["base", "free"] as const) {
      model.strips[mode].forEach((strip, reel) => {
        const total = [...symbolCounts(model, mode, reel).values()].reduce((a, b) => a + b, 0);
        expect(total).toBe(strip.length);
      });
    }
  });

  it("symbol probabilities on each reel sum to exactly 1", () => {
    for (const mode of ["base", "free"] as const) {
      for (let reel = 0; reel < 5; reel += 1) {
        const total = sum(model.symbols.map((s) => symbolProbability(model, mode, reel, s.id)));
        expect(total).toEqual(ONE_R);
      }
    }
  });

  it("matches the documented examples", () => {
    expect(symbolProbability(model, "base", 0, "car" as SymbolId)).toEqual(rational(1n, 18n));
    expect(stopProbability(model, "base", 0)).toEqual(rational(1n, 36n));
    expect(combinationCount(model, "base")).toBe(60_466_176n);
    expect(combinationCount(model, "free")).toBe(33_554_432n);
    expect(stopVectorProbability(model, "base")).toEqual(rational(1n, 60_466_176n));
  });

  it("gives zero probability to a symbol absent from a reel", () => {
    expect(symbolProbability(model, "base", 0, "missing" as SymbolId)).toEqual(rational(0n));
  });
});
