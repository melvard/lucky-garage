/**
 * Random number generation for outcome selection.
 *
 * The engine draws reel stops only through the `Rng` interface, so outcomes
 * are reproducible from a recorded generator state and tests can supply fixed
 * sequences. `Xoshiro128StarStar` is a fast, well-studied non-cryptographic
 * generator (Blackman & Vigna). It is appropriate for an educational demo and
 * statistical simulation; it is NOT a certified gaming RNG.
 */
export interface Rng {
  /** Next uniformly distributed integer in [0, 2³²). */
  nextUint32(): number;
  /** Next uniformly distributed integer in [0, bound), without modulo bias. */
  nextInt(bound: number): number;
}

/** Serializable generator state: four unsigned 32-bit words, not all zero. */
export type RngState = readonly [number, number, number, number];

const TWO_32 = 2 ** 32;

const rotl = (x: number, k: number): number => ((x << k) | (x >>> (32 - k))) >>> 0;

/**
 * Unbiased integer in [0, bound) by rejection sampling: draws that fall in the
 * incomplete top block of size 2³² mod bound are discarded, so every result has
 * probability exactly 1/bound.
 */
export function uniformInt(next: () => number, bound: number): number {
  if (!Number.isInteger(bound) || bound < 1 || bound > TWO_32) {
    throw new RangeError(`bound must be an integer in [1, 2^32], got ${bound}`);
  }
  const limit = TWO_32 - (TWO_32 % bound);
  for (;;) {
    const x = next();
    if (x < limit) return x % bound;
  }
}

export class Xoshiro128StarStar implements Rng {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;
  /** Number of 32-bit words drawn so far (for audit records). */
  draws = 0;

  constructor(state: RngState) {
    if (state.some((w) => !Number.isInteger(w) || w < 0 || w >= TWO_32)) {
      throw new RangeError("RNG state words must be unsigned 32-bit integers");
    }
    if (state.every((w) => w === 0)) {
      throw new RangeError("RNG state must not be all zero");
    }
    [this.s0, this.s1, this.s2, this.s3] = state;
  }

  /** Expands a single 32-bit seed into a full state with SplitMix32. */
  static fromSeed(seed: number): Xoshiro128StarStar {
    const next = splitMix32(seed);
    return new Xoshiro128StarStar([next(), next(), next(), next()]);
  }

  getState(): RngState {
    return [this.s0, this.s1, this.s2, this.s3];
  }

  nextUint32(): number {
    const result = Math.imul(rotl(Math.imul(this.s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;
    this.s2 = (this.s2 ^ this.s0) >>> 0;
    this.s3 = (this.s3 ^ this.s1) >>> 0;
    this.s1 = (this.s1 ^ this.s2) >>> 0;
    this.s0 = (this.s0 ^ this.s3) >>> 0;
    this.s2 = (this.s2 ^ t) >>> 0;
    this.s3 = rotl(this.s3, 11);
    this.draws += 1;
    return result;
  }

  nextInt(bound: number): number {
    return uniformInt(() => this.nextUint32(), bound);
  }
}

/** SplitMix32 sequence used only to expand seeds into generator state. */
export function splitMix32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x9e3779b9) | 0;
    let z = a;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  };
}

/**
 * Deterministic test double: returns the given integers in order (each must be
 * below the requested bound). Used to force specific reel stops in tests.
 */
export class SequenceRng implements Rng {
  private index = 0;
  constructor(private readonly values: readonly number[]) {}

  nextUint32(): number {
    return this.take(TWO_32);
  }

  nextInt(bound: number): number {
    return this.take(bound);
  }

  private take(bound: number): number {
    const value = this.values[this.index];
    if (value === undefined) throw new RangeError("SequenceRng exhausted");
    if (value < 0 || value >= bound) {
      throw new RangeError(`SequenceRng value ${value} outside [0, ${bound})`);
    }
    this.index += 1;
    return value;
  }
}
