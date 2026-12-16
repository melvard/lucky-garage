import { describe, expect, it } from "vitest";
import { streakPoints, windStreaks, zoomAbout } from "../src/wind.js";

const AREA = { x: -100, y: 0, width: 1200, height: 800 };

describe("wind streaks (free-spin intro, ADR-0064)", () => {
  it("are deterministic for a seed and differ between seeds", () => {
    expect(windStreaks(7, 16)).toEqual(windStreaks(7, 16));
    expect(windStreaks(7, 16)).not.toEqual(windStreaks(8, 16));
    expect(windStreaks(7, 16)).toHaveLength(16);
  });

  it("mostly circle one way, with a few counter-gusts", () => {
    const streaks = windStreaks(3, 20);
    const forward = streaks.filter((s) => s.speed > 0).length;
    expect(forward).toBe(16);
    for (const s of streaks) {
      expect(Math.abs(s.speed)).toBeGreaterThan(2);
      expect(s.arc).toBeGreaterThan(0);
      expect(s.width).toBeGreaterThan(0);
    }
  });

  it("orbit the centre of the area and move with time, tail trailing the head", () => {
    const [streak] = windStreaks(11, 1);
    if (streak === undefined) throw new Error("no streak");
    const cx = AREA.x + AREA.width / 2;
    const cy = AREA.y + AREA.height / 2;
    const now = streakPoints(streak, AREA, 0, 12);
    expect(now).toHaveLength(13);
    const limit = streak.radius * (1 + streak.wobble) + 1e-9;
    for (const p of now) {
      const nx = (p.x - cx) / (AREA.width / 2);
      const ny = (p.y - cy) / (AREA.height / 2);
      expect(Math.hypot(nx, ny)).toBeLessThanOrEqual(limit);
    }
    const later = streakPoints(streak, AREA, 250, 12);
    expect(later[0]).not.toEqual(now[0]);
    // The tail is where the head was a moment ago (same direction of travel).
    const angle = (p: { x: number; y: number }) =>
      Math.atan2((p.y - cy) / AREA.height, (p.x - cx) / AREA.width);
    const step = Math.sign(Math.sin(angle(later[0]!) - angle(now[0]!)));
    const trail = Math.sign(Math.sin(angle(now[0]!) - angle(now[1]!)));
    expect(step).toBe(trail);
  });
});

describe("zoomAbout", () => {
  it("keeps the focus point fixed on screen and scales around it", () => {
    const base = { scale: 0.5, x: 40, y: 10 };
    const focus = { x: 600, y: 400 };
    const camera = zoomAbout(base, focus, 1.14);
    expect(camera.scale).toBeCloseTo(0.57);
    expect(camera.x + focus.x * camera.scale).toBeCloseTo(base.x + focus.x * base.scale);
    expect(camera.y + focus.y * camera.scale).toBeCloseTo(base.y + focus.y * base.scale);
    expect(zoomAbout(base, focus, 1)).toEqual(base);
  });
});
