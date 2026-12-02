import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { KIND_REGULAR, evaluateLine, evaluateLines } from "../src/index.js";
import type { Grid } from "../src/index.js";
import { idx, model, payline, rows } from "./helpers.js";

/** Rows 0 and 2 are fillers chosen so that only payline 1 (middle row) can win. */
const TOP = ["plug", "oilcan", "wrench", "tyre", "nut"];
const BOTTOM = ["nut", "tyre", "oilcan", "wrench", "gear"];
const middle = (...symbols: string[]) =>
  evaluateLine(model, rows(TOP, symbols, BOTTOM), payline(1));

describe("payline evaluation rules", () => {
  it("pays consecutive matches from the leftmost reel", () => {
    expect(middle("car", "car", "car", "gear", "plug")).toMatchObject({
      paylineId: 1,
      symbol: "car",
      count: 3,
      pay: 100,
      withWild: false,
    });
    expect(middle("car", "car", "car", "car", "car")).toMatchObject({ count: 5, pay: 2000 });
  });

  it("reports the winning positions along the payline", () => {
    expect(middle("car", "car", "car", "gear", "plug")?.positions).toEqual([
      [0, 1],
      [1, 1],
      [2, 1],
    ]);
  });

  it("does not pay non-consecutive or right-aligned matches", () => {
    expect(middle("gear", "car", "car", "car", "car")).toBeNull();
    expect(middle("car", "gear", "car", "car", "car")).toBeNull();
  });

  it("does not pay fewer matches than the paytable defines", () => {
    expect(middle("car", "car", "gear", "plug", "nut")).toBeNull();
  });

  it("substitutes wilds anywhere in the run", () => {
    expect(middle("car", "wild", "car", "gear", "plug")).toMatchObject({
      symbol: "car",
      count: 3,
      withWild: true,
    });
    expect(middle("wild", "car", "wild", "wild", "gear")).toMatchObject({
      symbol: "car",
      count: 4,
      pay: 400,
    });
  });

  it("takes the first non-wild symbol as the paying symbol", () => {
    expect(middle("wild", "wild", "nut", "car", "car")).toMatchObject({
      symbol: "nut",
      count: 3,
      pay: 10,
    });
  });

  it("pays a wild run when it beats the substituted symbol", () => {
    expect(middle("wild", "wild", "wild", "nut", "nut")).toMatchObject({
      symbol: "wild",
      count: 3,
      pay: 100,
    });
    expect(middle("wild", "wild", "wild", "wild", "wild")).toMatchObject({
      symbol: "wild",
      count: 5,
      pay: 4000,
    });
  });

  it("pays the substituted symbol when it beats the wild run", () => {
    expect(middle("wild", "wild", "wild", "car", "car")).toMatchObject({
      symbol: "car",
      count: 5,
      pay: 2000,
    });
  });

  it("reports the substituted symbol on a tie", () => {
    // Wild run ×3 = 100 and substituted gear ×4 = 100.
    expect(middle("wild", "wild", "wild", "gear", "plug")).toMatchObject({
      symbol: "gear",
      count: 4,
      pay: 100,
    });
  });

  it("treats the scatter as a line breaker that wilds cannot replace", () => {
    expect(middle("car", "car", "scatter", "car", "car")).toBeNull();
    expect(middle("scatter", "car", "car", "car", "car")).toBeNull();
    expect(middle("wild", "wild", "scatter", "car", "car")).toBeNull();
  });

  it("evaluates every payline independently", () => {
    const wins = evaluateLines(model, rows(TOP, ["car", "car", "car", "gear", "plug"], BOTTOM));
    expect(wins.map((w) => w.paylineId)).toEqual([1]);
  });
});

describe("payline evaluation properties", () => {
  const symbol = fc.integer({ min: 0, max: model.symbols.length - 1 });
  const grid: fc.Arbitrary<Grid> = fc.array(fc.array(symbol, { minLength: 3, maxLength: 3 }), {
    minLength: 5,
    maxLength: 5,
  });
  const line = fc.constantFrom(...model.paylines);

  it("never pays negative amounts and pays only defined paytable values", () => {
    fc.assert(
      fc.property(grid, line, (g, l) => {
        const win = evaluateLine(model, g, l);
        if (win === null) return;
        expect(win.pay).toBeGreaterThan(0);
        expect(win.count).toBe(win.positions.length);
        expect(model.linePays[idx(win.symbol)]?.[win.count]).toBe(win.pay);
      }),
      { numRuns: 2000 },
    );
  });

  it("in the canonical paytable, replacing a regular symbol with a wild never lowers a line win", () => {
    // Holds because the wild pays at least as much as any regular symbol for each
    // count ≥ 3 in this paytable (docs/MATHEMATICAL_MODEL.md §7). Not a general rule.
    fc.assert(
      fc.property(grid, line, fc.integer({ min: 0, max: 4 }), (g, l, reel) => {
        const row = l.rows[reel] ?? 0;
        const original = g[reel]?.[row] ?? -1;
        if (model.kinds[original] !== KIND_REGULAR) return;
        const replaced = g.map((column, r) =>
          r === reel ? column.map((s, i) => (i === row ? model.wild : s)) : column,
        );
        const before = evaluateLine(model, g, l)?.pay ?? 0;
        const after = evaluateLine(model, replaced, l)?.pay ?? 0;
        expect(after).toBeGreaterThanOrEqual(before);
      }),
      { numRuns: 5000 },
    );
  });
});
