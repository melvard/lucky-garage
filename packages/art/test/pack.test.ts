import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { framesAreDisjoint, pack } from "../src/atlas/pack.js";

describe("shelf packer", () => {
  it("places items left to right and wraps to a new shelf", () => {
    const r = pack(
      [
        { id: "a", width: 40, height: 30 },
        { id: "b", width: 40, height: 20 },
        { id: "c", width: 40, height: 10 },
      ],
      100,
      4,
    );
    expect(r.frames).toEqual({
      a: { x: 4, y: 4, w: 40, h: 30 },
      b: { x: 48, y: 4, w: 40, h: 20 },
      c: { x: 4, y: 38, w: 40, h: 10 },
    });
    expect(r).toMatchObject({ width: 92, height: 52 });
  });

  it("rejects duplicates, oversize and non-integer items", () => {
    expect(() =>
      pack(
        [
          { id: "a", width: 1, height: 1 },
          { id: "a", width: 1, height: 1 },
        ],
        10,
        0,
      ),
    ).toThrow(/Duplicate/);
    expect(() => pack([{ id: "a", width: 20, height: 1 }], 10, 0)).toThrow(/wider/);
    expect(() => pack([{ id: "a", width: 1.5, height: 1 }], 10, 0)).toThrow(/integer/);
  });

  it("never overlaps frames and is deterministic (property)", () => {
    const item = fc.record({
      width: fc.integer({ min: 1, max: 200 }),
      height: fc.integer({ min: 1, max: 200 }),
    });
    fc.assert(
      fc.property(
        fc.array(item, { maxLength: 40 }),
        fc.integer({ min: 0, max: 8 }),
        (sizes, padding) => {
          const items = sizes.map((s, i) => ({ id: `i${String(i)}`, ...s }));
          const r = pack(items, 256 + 2 * padding, padding);
          expect(framesAreDisjoint(r)).toBe(true);
          expect(pack(items, 256 + 2 * padding, padding)).toEqual(r);
        },
      ),
    );
  });
});
