import { describe, expect, it } from "vitest";
import { addMinor, formatCredits, minor, scaleMinor, subMinor } from "../src/index.js";

describe("Minor (integer fictional-credit amounts)", () => {
  it("accepts bigints and safe integers", () => {
    expect(minor(5)).toBe(5n);
    expect(minor(12345678901234567890n)).toBe(12345678901234567890n);
  });

  it("rejects fractional and unsafe numbers", () => {
    expect(() => minor(0.1)).toThrow(RangeError);
    expect(() => minor(2 ** 53)).toThrow(RangeError);
  });

  it("adds, subtracts and scales exactly", () => {
    expect(addMinor(minor(100), minor(5))).toBe(105n);
    expect(subMinor(minor(100), minor(105))).toBe(-5n);
    // A 2000-coin win at a coin value of 5 minor units.
    expect(scaleMinor(minor(5), 2000)).toBe(10_000n);
    expect(() => scaleMinor(minor(5), 1.5)).toThrow(RangeError);
  });

  it.each([
    [0n, 2, "0.00"],
    [5n, 2, "0.05"],
    [100n, 2, "1.00"],
    [12345n, 2, "123.45"],
    [-7n, 2, "-0.07"],
    [42n, 0, "42"],
    [10n ** 20n + 1n, 4, "10000000000000000.0001"],
  ])("formats %s with %i decimals as %s", (value, decimals, expected) => {
    expect(formatCredits(minor(value), decimals)).toBe(expected);
  });

  it("rejects invalid decimal counts", () => {
    expect(() => formatCredits(minor(1), -1)).toThrow(RangeError);
    expect(() => formatCredits(minor(1), 1.5)).toThrow(RangeError);
  });
});
