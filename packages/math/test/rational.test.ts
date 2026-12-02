import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ONE_R,
  ZERO_R,
  add,
  compare,
  div,
  equals,
  mul,
  rational,
  sub,
  sum,
  toFractionString,
  toNumber,
} from "../src/index.js";

describe("Rational", () => {
  it("normalises sign and common factors", () => {
    expect(rational(2n, 4n)).toEqual({ num: 1n, den: 2n });
    expect(rational(3n, -6n)).toEqual({ num: -1n, den: 2n });
    expect(rational(0n, -5n)).toEqual({ num: 0n, den: 1n });
    expect(rational(6)).toEqual({ num: 6n, den: 1n });
  });

  it("rejects a zero denominator and unsafe numbers", () => {
    expect(() => rational(1n, 0n)).toThrow(RangeError);
    expect(() => rational(0.5)).toThrow(RangeError);
  });

  it("does exact arithmetic", () => {
    const third = rational(1n, 3n);
    const sixth = rational(1n, 6n);
    expect(add(third, sixth)).toEqual(rational(1n, 2n));
    expect(sub(third, sixth)).toEqual(sixth);
    expect(mul(third, sixth)).toEqual(rational(1n, 18n));
    expect(div(third, sixth)).toEqual(rational(2n));
    expect(() => div(third, ZERO_R)).toThrow(RangeError);
    expect(sum([third, third, third])).toEqual(ONE_R);
  });

  it("compares and formats", () => {
    expect(compare(rational(1n, 3n), rational(1n, 2n))).toBe(-1);
    expect(compare(rational(2n, 4n), rational(1n, 2n))).toBe(0);
    expect(equals(rational(2n, 4n), rational(1n, 2n))).toBe(true);
    expect(toFractionString(rational(-3n, 9n))).toBe("-1/3");
    expect(toFractionString(rational(4n, 2n))).toBe("2");
  });

  it("converts to floating point accurately, even for huge terms", () => {
    expect(toNumber(rational(1n, 3n))).toBeCloseTo(1 / 3, 15);
    expect(toNumber(rational(-7n, 2n))).toBe(-3.5);
    const big = 36n ** 25n;
    expect(toNumber(rational(big * 96n, big * 100n))).toBe(0.96);
  });

  const arb = fc
    .tuple(fc.bigInt({ min: -1000n, max: 1000n }), fc.bigInt({ min: 1n, max: 1000n }))
    .map(([n, d]) => rational(n, d));

  it("satisfies field laws (property)", () => {
    fc.assert(
      fc.property(arb, arb, arb, (a, b, c) => {
        expect(add(a, b)).toEqual(add(b, a));
        expect(mul(a, add(b, c))).toEqual(add(mul(a, b), mul(a, c)));
        expect(sub(add(a, b), b)).toEqual(a);
      }),
    );
  });
});
