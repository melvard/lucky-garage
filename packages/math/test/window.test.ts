import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { gridFromIds, gridToIds, normalizeStop, stripWindow, windowAt } from "../src/index.js";
import { model } from "./helpers.js";

describe("circular reel indexing", () => {
  it.each([
    [0, 5, 0],
    [4, 5, 4],
    [5, 5, 0],
    [7, 5, 2],
    [-1, 5, 4],
    [-11, 5, 4],
  ])("normalizeStop(%i, %i) = %i", (stop, length, expected) => {
    expect(normalizeStop(stop, length)).toBe(expected);
  });

  it("shows the stop in the top row and wraps past the end (docs example)", () => {
    const strip = [10, 11, 12, 13, 14]; // A B C D E
    expect(stripWindow(strip, 0, 3)).toEqual([10, 11, 12]);
    expect(stripWindow(strip, 3, 3)).toEqual([13, 14, 10]);
    expect(stripWindow(strip, 4, 3)).toEqual([14, 10, 11]);
  });

  it("is periodic in the strip length (property)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 3, maxLength: 60 }),
        fc.integer({ min: -500, max: 500 }),
        fc.integer({ min: -5, max: 5 }),
        (strip, stop, turns) => {
          expect(stripWindow(strip, stop + turns * strip.length, 3)).toEqual(
            stripWindow(strip, stop, 3),
          );
        },
      ),
    );
  });

  it("shows consecutive strip positions (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 35 }), (stop) => {
        const strip = model.strips.base[0] ?? new Uint8Array();
        const w = stripWindow(strip, stop, 3);
        w.forEach((symbol, row) => {
          expect(symbol).toBe(strip[(stop + row) % strip.length]);
        });
      }),
    );
  });
});

describe("windowAt", () => {
  it("builds a 5×3 window from one stop per reel", () => {
    const grid = windowAt(model, "base", [0, 0, 0, 0, 0]);
    expect(grid).toHaveLength(5);
    grid.forEach((column, reel) => {
      expect(column).toEqual(stripWindow(model.strips.base[reel] ?? [], 0, 3));
    });
  });

  it.each([[[0, 0, 0, 0]], [[0, 0, 0, 0, 36]], [[0, 0, -1, 0, 0]], [[0, 0, 1.5, 0, 0]]])(
    "rejects invalid stops %j",
    (stops) => {
      expect(() => windowAt(model, "base", stops)).toThrow(RangeError);
    },
  );

  it("uses the free reel set in free mode", () => {
    const free = gridToIds(model, windowAt(model, "free", [0, 0, 0, 0, 0]));
    expect(free[0]).toEqual(model.config.reelSets.free[0]?.slice(0, 3));
  });
});

describe("id ↔ index grids", () => {
  it("round-trips", () => {
    const ids = gridToIds(model, windowAt(model, "base", [1, 2, 3, 4, 5]));
    expect(gridToIds(model, gridFromIds(model, ids))).toEqual(ids);
  });

  it("rejects malformed grids", () => {
    expect(() => gridFromIds(model, [["car", "car", "car"]])).toThrow(RangeError);
    expect(() =>
      gridFromIds(
        model,
        Array.from({ length: 5 }, () => ["car", "car"]),
      ),
    ).toThrow(RangeError);
    expect(() =>
      gridFromIds(
        model,
        Array.from({ length: 5 }, () => ["car", "car", "bus"]),
      ),
    ).toThrow(/Unknown symbol/);
  });
});
