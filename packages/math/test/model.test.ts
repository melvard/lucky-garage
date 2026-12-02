import { describe, expect, it } from "vitest";
import { KIND_REGULAR, KIND_SCATTER, KIND_WILD, totalBetCoins } from "../src/index.js";
import { idx, model } from "./helpers.js";

describe("compiled model", () => {
  it("separates mathematical indices from symbol definitions", () => {
    expect(model.symbols.map((s) => s.id)).toEqual([
      "car",
      "toolbox",
      "piston",
      "gear",
      "plug",
      "oilcan",
      "wrench",
      "tyre",
      "nut",
      "wild",
      "scatter",
    ]);
    expect(model.indexOf.get(model.symbols[3]?.id ?? ("" as never))).toBe(3);
  });

  it("classifies symbol kinds", () => {
    expect(model.kinds[idx("car")]).toBe(KIND_REGULAR);
    expect(model.wild).toBe(idx("wild"));
    expect(model.kinds[model.wild]).toBe(KIND_WILD);
    expect(model.kinds[model.scatter]).toBe(KIND_SCATTER);
  });

  it("compiles strips to indices preserving order", () => {
    const ids = model.config.reelSets.base[2] ?? [];
    expect([...(model.strips.base[2] ?? [])]).toEqual(ids.map((id) => idx(id)));
    expect(model.strips.base.map((s) => s.length)).toEqual([36, 36, 36, 36, 36]);
    expect(model.strips.free.map((s) => s.length)).toEqual([32, 32, 32, 32, 32]);
  });

  it("indexes pays by match count with zeros for undefined counts", () => {
    expect([...(model.linePays[idx("car")] ?? [])]).toEqual([0, 0, 0, 100, 400, 2000]);
    expect([...(model.linePays[idx("scatter")] ?? [])]).toEqual([0, 0, 0, 0, 0, 0]);
    expect([...model.scatterPays]).toEqual([0, 0, 0, 4, 20, 80]);
    expect([...model.freeSpins.awards]).toEqual([0, 0, 0, 8, 12, 20]);
  });

  it("bets one coin per payline", () => {
    expect(totalBetCoins(model)).toBe(20);
    expect(model.paylines[3]?.rows).toEqual(Uint8Array.from([0, 1, 2, 1, 0]));
  });
});
