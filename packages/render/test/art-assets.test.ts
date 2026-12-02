import { describe, expect, it } from "vitest";
import { chooseAtlasScale } from "../src/art-assets.js";

describe("chooseAtlasScale", () => {
  it("uses the 1x atlas up to 1.1 device pixels per logical pixel, else 2x", () => {
    expect(chooseAtlasScale(0.4)).toBe(1);
    expect(chooseAtlasScale(1.1)).toBe(1);
    expect(chooseAtlasScale(1.2)).toBe(2);
    expect(chooseAtlasScale(3)).toBe(2);
  });
});
