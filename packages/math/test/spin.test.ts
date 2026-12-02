import { describe, expect, it } from "vitest";
import {
  evaluateGrid,
  evaluateScatter,
  evaluateSpin,
  multiplierFor,
  windowAt,
} from "../src/index.js";
import { model, rows } from "./helpers.js";

const NO_WIN_TOP = ["plug", "oilcan", "wrench", "tyre", "nut"];
const NO_WIN_BOTTOM = ["nut", "tyre", "oilcan", "wrench", "gear"];

describe("scatter evaluation", () => {
  it.each([
    [0, 0, 0],
    [1, 0, 0],
    [2, 0, 0],
    [3, 4 * 20, 8],
    [4, 20 * 20, 12],
    [5, 80 * 20, 20],
  ])("%i scatters pay %i coins and award %i free spins", (count, pay, spins) => {
    const middle = ["gear", "plug", "toolbox", "piston", "plug"].map((s, reel) =>
      reel < count ? "scatter" : s,
    );
    const result = evaluateScatter(model, rows(NO_WIN_TOP, middle, NO_WIN_BOTTOM));
    expect(result).toMatchObject({ count, pay, freeSpinsAwarded: spins });
    expect(result.positions).toHaveLength(count);
  });

  it("counts scatters anywhere, independent of paylines", () => {
    const result = evaluateScatter(
      model,
      rows(
        ["scatter", "oilcan", "wrench", "tyre", "nut"],
        ["gear", "plug", "scatter", "toolbox", "plug"],
        ["nut", "tyre", "oilcan", "wrench", "scatter"],
      ),
    );
    expect(result.positions).toEqual([
      [0, 0],
      [2, 1],
      [4, 2],
    ]);
  });

  it("caps counts above the reel count (hand-built windows only)", () => {
    const all = Array.from({ length: 5 }, () => "scatter");
    const result = evaluateScatter(model, rows(all, all, all));
    expect(result).toMatchObject({ count: 15, pay: 80 * 20, freeSpinsAwarded: 20 });
  });
});

describe("spin evaluation", () => {
  const window = rows(NO_WIN_TOP, ["car", "car", "car", "gear", "plug"], NO_WIN_BOTTOM);

  it("sums line and scatter wins in the base game", () => {
    const result = evaluateGrid(model, "base", window);
    expect(result.multiplier).toBe(1);
    expect(result.totalWin).toBe(100);
    expect(result.window[0]).toEqual(["plug", "car", "nut"]);
  });

  it("applies the free-spins multiplier to every win", () => {
    expect(multiplierFor(model, "free")).toBe(2);
    const result = evaluateGrid(model, "free", window);
    expect(result.lineWins[0]?.pay).toBe(100);
    expect(result.totalWin).toBe(200);

    const scatters = rows(
      ["scatter", "oilcan", "wrench", "tyre", "nut"],
      ["gear", "plug", "scatter", "toolbox", "plug"],
      ["nut", "tyre", "oilcan", "wrench", "scatter"],
    );
    expect(evaluateGrid(model, "free", scatters).totalWin).toBe(2 * 80);
  });

  it("evaluateSpin equals evaluating the window at those stops", () => {
    const stops = [3, 14, 15, 9, 26];
    const spin = evaluateSpin(model, "base", stops);
    expect(spin.stops).toEqual(stops);
    expect(spin).toEqual({ ...evaluateGrid(model, "base", windowAt(model, "base", stops)), stops });
  });

  it("total win is always the multiplied sum of its parts", () => {
    for (let a = 0; a < 36; a += 5) {
      for (const mode of ["base", "free"] as const) {
        const stops = [a, (a * 7) % 32, (a * 11) % 32, (a * 13) % 32, (a * 17) % 32];
        const s = evaluateSpin(
          model,
          mode,
          stops.map((x) => x % 32),
        );
        const parts = s.lineWins.reduce((t, w) => t + w.pay, 0) + s.scatter.pay;
        expect(s.totalWin).toBe(parts * s.multiplier);
      }
    }
  });
});
