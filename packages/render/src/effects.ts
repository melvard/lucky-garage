/**
 * Particle effects as a pure simulation (rendering lives in GameView).
 * Randomness comes from a small seeded generator, so a burst is
 * reproducible in tests. It is cosmetic only and never touches the outcome;
 * the seed is the round id, so the same round always looks the same.
 */

export type ParticleKind = "star" | "coin";

export interface Particle {
  readonly kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  readonly spin: number;
  readonly scale: number;
  age: number;
  readonly life: number;
}

/** mulberry32: tiny, fast, good enough for cosmetics. */
export function cosmeticRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a hash of a string, as a seed. */
export function seedFrom(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export interface BurstOptions {
  readonly kind: ParticleKind;
  readonly count: number;
  readonly x: number;
  readonly y: number;
  /** Initial speed range (logical px per second). */
  readonly speed: readonly [number, number];
  /** Launch angle range in radians (0 = right, -π/2 = up). */
  readonly angle: readonly [number, number];
  readonly life: readonly [number, number];
}

export function burst(seed: number, o: BurstOptions): Particle[] {
  const rand = cosmeticRandom(seed);
  const between = ([a, b]: readonly [number, number]) => a + (b - a) * rand();
  return Array.from({ length: o.count }, () => {
    const angle = between(o.angle);
    const speed = between(o.speed);
    return {
      kind: o.kind,
      x: o.x,
      y: o.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      rotation: rand() * Math.PI * 2,
      spin: (rand() - 0.5) * 8,
      scale: 0.7 + rand() * 0.6,
      age: 0,
      life: between(o.life),
    };
  });
}

export const GRAVITY = 1400;

/** Advances particles by `dtMs`; returns the ones still alive. */
export function stepParticles(particles: readonly Particle[], dtMs: number): Particle[] {
  const dt = dtMs / 1000;
  const alive: Particle[] = [];
  for (const p of particles) {
    p.age += dtMs;
    if (p.age >= p.life) continue;
    p.vy += GRAVITY * dt * (p.kind === "coin" ? 1 : 0.25);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rotation += p.spin * dt;
    alive.push(p);
  }
  return alive;
}

/** Fade-out alpha over the last 30 % of a particle's life. */
export const particleAlpha = (p: Particle): number => Math.min(1, (1 - p.age / p.life) / 0.3);
