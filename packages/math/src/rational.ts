/**
 * Exact rational numbers over `bigint` (ADR-0012).
 *
 * Theoretical quantities (probabilities, expected values, RTP) are computed as
 * exact fractions so that two independent calculation methods can be compared
 * for exact equality, and a golden test can pin the RTP of the canonical model.
 * Conversion to floating point happens only for display.
 *
 * Invariants: `den > 0` and `gcd(|num|, den) = 1`.
 */
export interface Rational {
  readonly num: bigint;
  readonly den: bigint;
}

const abs = (x: bigint): bigint => (x < 0n ? -x : x);

function gcd(a: bigint, b: bigint): bigint {
  let x = abs(a);
  let y = abs(b);
  while (y !== 0n) {
    [x, y] = [y, x % y];
  }
  return x;
}

/** Creates a normalised fraction `num / den`. */
export function rational(num: bigint | number, den: bigint | number = 1n): Rational {
  const n = toBigInt(num);
  const d = toBigInt(den);
  if (d === 0n) throw new RangeError("Rational denominator must not be zero");
  const sign = d < 0n ? -1n : 1n;
  const g = gcd(n, d) || 1n;
  return { num: (sign * n) / g, den: (sign * d) / g };
}

function toBigInt(value: bigint | number): bigint {
  if (typeof value === "bigint") return value;
  if (!Number.isSafeInteger(value)) throw new RangeError(`Expected a safe integer, got ${value}`);
  return BigInt(value);
}

export const ZERO_R: Rational = rational(0n);
export const ONE_R: Rational = rational(1n);

export const add = (a: Rational, b: Rational): Rational =>
  rational(a.num * b.den + b.num * a.den, a.den * b.den);
export const sub = (a: Rational, b: Rational): Rational =>
  rational(a.num * b.den - b.num * a.den, a.den * b.den);
export const mul = (a: Rational, b: Rational): Rational => rational(a.num * b.num, a.den * b.den);
export function div(a: Rational, b: Rational): Rational {
  if (b.num === 0n) throw new RangeError("Division by zero");
  return rational(a.num * b.den, a.den * b.num);
}

/** Sum of many fractions. */
export const sum = (values: Iterable<Rational>): Rational => {
  let total = ZERO_R;
  for (const v of values) total = add(total, v);
  return total;
};

/** -1, 0 or 1. */
export function compare(a: Rational, b: Rational): -1 | 0 | 1 {
  const diff = a.num * b.den - b.num * a.den;
  return diff < 0n ? -1 : diff > 0n ? 1 : 0;
}

export const equals = (a: Rational, b: Rational): boolean => a.num === b.num && a.den === b.den;

const SCALE = 10n ** 18n;

/** Nearest floating-point value. For display and charts only. */
export function toNumber(r: Rational): number {
  const whole = r.num / r.den;
  const fraction = ((r.num % r.den) * SCALE) / r.den;
  return Number(whole) + Number(fraction) / 1e18;
}

/** `"num/den"`, the exact textual form used in reports and golden tests. */
export const toFractionString = (r: Rational): string =>
  r.den === 1n ? r.num.toString() : `${r.num}/${r.den}`;
