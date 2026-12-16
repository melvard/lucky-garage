import { cosmeticRandom } from "./effects.js";

/**
 * Wind streaks for the free-spin intro and the free-spin ("ultimate") mode
 * (ADR-0064): curved strokes that circle the reels like a gust in an old
 * cartoon. Pure data and geometry; the game view only draws the points.
 * Cosmetic only: nothing here depends on an outcome.
 */

export interface WindStreak {
  /** Orbit radius as a fraction of the half-diagonal of the area. */
  readonly radius: number;
  /** Starting angle of the head (radians). */
  readonly phase: number;
  /** Angular speed (radians per second); the sign is the direction. */
  readonly speed: number;
  /** Arc covered by the streak, head to tail (radians). */
  readonly arc: number;
  /** Stroke width at the head (logical px). */
  readonly width: number;
  /** How much the orbit breathes in and out (fraction of the radius). */
  readonly wobble: number;
}

export interface WindArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Deterministic streaks for a seed: most circle one way, a few the other, like a real gust. */
export function windStreaks(seed: number, count: number): WindStreak[] {
  const rnd = cosmeticRandom(seed);
  const between = (a: number, b: number) => a + (b - a) * rnd();
  return Array.from({ length: count }, (_, i) => {
    const direction = i % 5 === 4 ? -1 : 1;
    return {
      radius: between(0.45, 1.05),
      phase: between(0, Math.PI * 2),
      speed: direction * between(2.2, 4.2),
      arc: between(0.5, 1.2),
      width: between(10, 22),
      wobble: between(0.04, 0.14),
    };
  });
}

/**
 * Points along a streak at time `ms`, head first. The orbit is an ellipse
 * matching the area's aspect, so the gust wraps the whole screen.
 */
export function streakPoints(
  streak: WindStreak,
  area: WindArea,
  ms: number,
  segments = 10,
): Point[] {
  const cx = area.x + area.width / 2;
  const cy = area.y + area.height / 2;
  const rx = (area.width / 2) * streak.radius;
  const ry = (area.height / 2) * streak.radius;
  const head = streak.phase + (streak.speed * ms) / 1000;
  const back = -Math.sign(streak.speed) * streak.arc;
  const points: Point[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const angle = head + (back * i) / segments;
    const breathe = 1 + streak.wobble * Math.sin(3 * angle + streak.phase);
    points.push({
      x: cx + rx * breathe * Math.cos(angle),
      y: cy + ry * breathe * Math.sin(angle),
    });
  }
  return points;
}

/**
 * Camera for the intro push-in: scale and offset that keep `focus` (logical
 * coordinates) at the same place on screen while zooming by `zoom`.
 */
export function zoomAbout(
  base: { readonly scale: number; readonly x: number; readonly y: number },
  focus: Point,
  zoom: number,
): { scale: number; x: number; y: number } {
  const scale = base.scale * zoom;
  const screenX = base.x + focus.x * base.scale;
  const screenY = base.y + focus.y * base.scale;
  return { scale, x: screenX - focus.x * scale, y: screenY - focus.y * scale };
}
