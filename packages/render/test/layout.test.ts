import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LOGICAL, cellCentre, computeLayout, toLogical } from "../src/index.js";
import type { Rect } from "../src/index.js";

const inside = (inner: Rect, outer: { width: number; height: number }) =>
  inner.x >= 0 &&
  inner.y >= 0 &&
  inner.x + inner.width <= outer.width &&
  inner.y + inner.height <= outer.height;

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe("layout", () => {
  it("chooses orientation from the aspect ratio", () => {
    expect(computeLayout(1280, 720).orientation).toBe("landscape");
    expect(computeLayout(360, 640).orientation).toBe("portrait");
  });

  it("fits the logical scene into any viewport, centred", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 200, max: 4000 }),
        fc.integer({ min: 200, max: 4000 }),
        (w, h) => {
          const L = computeLayout(w, h);
          expect(L.width * L.scale).toBeLessThanOrEqual(w + 1e-6);
          expect(L.height * L.scale).toBeLessThanOrEqual(h + 1e-6);
          expect(L.offsetX).toBeCloseTo((w - L.width * L.scale) / 2);
          expect(L.offsetY).toBeCloseTo((h - L.height * L.scale) / 2);
          // One dimension is filled exactly.
          expect(
            Math.min(Math.abs(L.width * L.scale - w), Math.abs(L.height * L.scale - h)),
          ).toBeLessThan(1e-6);
        },
      ),
    );
  });

  it.each(["landscape", "portrait"] as const)(
    "keeps %s regions inside the scene and apart",
    (o) => {
      const L = o === "landscape" ? computeLayout(1920, 1080) : computeLayout(1080, 1920);
      const scene = LOGICAL[o];
      for (const r of [L.title, L.reels, L.banner, L.hud]) expect(inside(r, scene)).toBe(true);
      expect(overlaps(L.reels, L.hud)).toBe(false);
      expect(overlaps(L.title, L.reels)).toBe(false);
      expect(L.reels.width).toBe(L.cell.width * 5);
      expect(L.reels.height).toBe(L.cell.height * 3);
    },
  );

  it("keeps the spin button area usable at 360 px wide (portrait)", () => {
    const L = computeLayout(360, 640);
    // Spin button is 360×150 logical in portrait: at least 44 CSS px tall.
    expect(150 * L.scale).toBeGreaterThanOrEqual(44);
    expect(L.cell.width * L.scale).toBeGreaterThanOrEqual(60);
    // Bet buttons are 132 logical px in portrait (game-view.ts).
    expect(132 * L.scale).toBeGreaterThanOrEqual(44);
  });

  it("maps cells and screen points consistently", () => {
    const L = computeLayout(1000, 700);
    const c = cellCentre(L, 2, 1);
    const screen = { x: c.x * L.scale + L.offsetX, y: c.y * L.scale + L.offsetY };
    const back = toLogical(L, screen.x, screen.y);
    expect(back.x).toBeCloseTo(c.x);
    expect(back.y).toBeCloseTo(c.y);
  });
});
