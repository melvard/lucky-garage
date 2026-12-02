import type { Brand } from "./brand.js";

/**
 * An amount of fictional credits in integer minor units (e.g. 1 credit with
 * two decimals = 100 minor units). Always a `bigint`: monetary arithmetic never
 * uses floating point (ADR-0012).
 */
export type Minor = Brand<bigint, "Minor">;

/** Creates a `Minor` amount. Numbers must be safe integers. */
export function minor(value: bigint | number): Minor {
  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    throw new RangeError(`Minor amounts must be safe integers, got ${value}`);
  }
  return BigInt(value) as Minor;
}

export const ZERO: Minor = minor(0n);

export const addMinor = (a: Minor, b: Minor): Minor => (a + b) as Minor;
export const subMinor = (a: Minor, b: Minor): Minor => (a - b) as Minor;

/** Multiplies an amount by an integer count, e.g. a coin value by a win in coins. */
export function scaleMinor(amount: Minor, factor: bigint | number): Minor {
  if (typeof factor === "number" && !Number.isSafeInteger(factor)) {
    throw new RangeError(`Scale factor must be a safe integer, got ${factor}`);
  }
  return (amount * BigInt(factor)) as Minor;
}

/**
 * Formats minor units as a decimal credit string, e.g. `formatCredits(12345n, 2)`
 * → `"123.45"`. Exact: no floating-point conversion is involved.
 */
export function formatCredits(amount: Minor, decimals: number): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 8) {
    throw new RangeError(`decimals must be an integer in [0, 8], got ${decimals}`);
  }
  const value: bigint = amount;
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const digits = abs.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = decimals > 0 ? `.${digits.slice(digits.length - decimals)}` : "";
  return `${negative ? "-" : ""}${whole}${fraction}`;
}
