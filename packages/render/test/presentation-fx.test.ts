import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { burst, cosmeticRandom, particleAlpha, seedFrom, stepParticles } from "../src/effects.js";
import { PACES, paceFor } from "../src/pacing.js";
import { validateClip } from "../src/rig/index.js";
import {
  BLINK_MS,
  BLINK_PERIOD_MS,
  SYMBOL_CLIPS,
  isBlinking,
  symbolClipFor,
} from "../src/symbol-clips.js";

describe("pacing", () => {
  it("reduced motion wins over turbo", () => {
    expect(paceFor(true, true)).toBe("reduced");
    expect(paceFor(false, true)).toBe("turbo");
    expect(paceFor(false, false)).toBe("normal");
  });

  it("turbo is shorter than normal everywhere and reduced has no motion", () => {
    const n = PACES.normal;
    const t = PACES.turbo;
    expect(t.reel.baseMs).toBeLessThan(n.reel.baseMs);
    expect(t.reel.staggerMs).toBeLessThan(n.reel.staggerMs);
    expect(t.winHoldMs).toBeLessThan(n.winHoldMs);
    expect(t.bannerMs).toBeLessThan(n.bannerMs);
    expect(PACES.reduced.motion).toBe(false);
  });
});

describe("particles", () => {
  const options = {
    kind: "coin" as const,
    count: 20,
    x: 0,
    y: 0,
    speed: [200, 400] as const,
    angle: [-2.5, -0.6] as const,
    life: [600, 900] as const,
  };

  it("are reproducible from a seed and differ between seeds", () => {
    expect(burst(7, options)).toEqual(burst(7, options));
    expect(burst(7, options)).not.toEqual(burst(8, options));
    expect(seedFrom("round-1")).toBe(seedFrom("round-1"));
  });

  it("all expire after their life, frame-rate independently of count", () => {
    let ps = burst(1, options);
    for (let i = 0; i < 60 && ps.length > 0; i += 1) ps = stepParticles(ps, 16);
    expect(ps).toEqual([]);
  });

  it("fade out near the end", () => {
    const [p] = burst(3, { ...options, count: 1 });
    if (p === undefined) throw new Error("no particle");
    expect(particleAlpha(p)).toBe(1);
    p.age = p.life * 0.85;
    expect(particleAlpha(p)).toBeCloseTo(0.5);
  });

  it("random values lie in [0, 1)", () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const r = cosmeticRandom(seed);
        for (let i = 0; i < 20; i += 1) {
          const v = r();
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThan(1);
        }
      }),
    );
  });
});

describe("symbol clips", () => {
  const bodyRig = { id: "symbol", parts: [{ id: "body" }], limbs: [] };

  it("are valid and end at rest", () => {
    for (const clip of Object.values(SYMBOL_CLIPS)) {
      expect(validateClip(bodyRig, clip), clip.id).toEqual([]);
      for (const track of clip.tracks) {
        const rest = track.prop.startsWith("scale") ? 1 : 0;
        expect(track.keys.at(-1)?.v, `${clip.id}.${track.prop}`).toBe(rest);
      }
    }
  });

  it("maps symbol kinds to clips", () => {
    expect(symbolClipFor("regular", "high")).toBe("winHigh");
    expect(symbolClipFor("regular", "low")).toBe("winLow");
    expect(symbolClipFor("wild", "special")).toBe("winSpecial");
  });

  it("blinks each cell once per period and never the whole grid together", () => {
    for (let reel = 0; reel < 5; reel += 1) {
      for (let row = 0; row < 3; row += 1) {
        let blinking = 0;
        for (let t = 0; t < BLINK_PERIOD_MS; t += 10) if (isBlinking(reel, row, t)) blinking += 10;
        expect(blinking).toBe(BLINK_MS);
      }
    }
    for (let t = 0; t < BLINK_PERIOD_MS; t += 10) {
      let count = 0;
      for (let reel = 0; reel < 5; reel += 1)
        for (let row = 0; row < 3; row += 1) if (isBlinking(reel, row, t)) count += 1;
      expect(count).toBeLessThan(15);
    }
  });
});
