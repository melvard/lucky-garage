/** Injectable environment of the service, so tests control time, ids and randomness. */

export interface Clock {
  /** Milliseconds since the epoch. */
  now(): number;
}

export interface IdGenerator {
  /** A new unique identifier, e.g. `round_…`. */
  next(prefix: string): string;
}

export interface Entropy {
  /** Four uniformly random unsigned 32-bit words. */
  words(): [number, number, number, number];
}

export const systemClock: Clock = { now: () => Date.now() };

export const randomIds: IdGenerator = {
  next: (prefix) => `${prefix}_${crypto.randomUUID()}`,
};

/** Seeds from the platform CSPRNG. The game RNG itself is not certified (ADR-0007). */
export const cryptoEntropy: Entropy = {
  words: () => {
    const out = new Uint32Array(4);
    do crypto.getRandomValues(out);
    while (out.every((w) => w === 0));
    return [out[0] ?? 1, out[1] ?? 0, out[2] ?? 0, out[3] ?? 0];
  },
};

/** Deterministic ids for tests: `prefix_1`, `prefix_2`, … */
export function sequentialIds(): IdGenerator {
  let n = 0;
  return {
    next: (prefix) => {
      n += 1;
      return `${prefix}_${n}`;
    },
  };
}

/** Manually advanced clock for tests. */
export class ManualClock implements Clock {
  constructor(private time = 1_700_000_000_000) {}
  now(): number {
    return this.time;
  }
  advance(ms: number): void {
    this.time += ms;
  }
}
