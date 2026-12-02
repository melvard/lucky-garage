import { describe, expect, it } from "vitest";
import { Timeline, TimelineCancelled, ease } from "../src/index.js";

describe("Timeline", () => {
  it("advances tweens only when time is advanced, ending exactly at 1", async () => {
    const t = new Timeline();
    const values: number[] = [];
    let done = false;
    const p = t.tween(100, (v) => values.push(v)).then(() => (done = true));
    t.advance(25);
    t.advance(25);
    expect(values).toEqual([0.25, 0.5]);
    t.advance(1000);
    await p;
    expect(values.at(-1)).toBe(1);
    expect(done).toBe(true);
    expect(t.active).toBe(0);
    expect(t.now).toBe(1050);
  });

  it("is deterministic: the same frames give the same values", () => {
    const run = () => {
      const t = new Timeline();
      const v: number[] = [];
      void t.tween(300, (x) => v.push(x), ease.outBack);
      for (const dt of [16, 17, 16, 50, 100, 200]) t.advance(dt);
      return v;
    };
    expect(run()).toEqual(run());
  });

  it("ignores non-positive steps and completes zero-length tweens on the next frame", async () => {
    const t = new Timeline();
    const v: number[] = [];
    const p = t.tween(0, (x) => v.push(x));
    t.advance(0);
    t.advance(-5);
    expect(v).toEqual([]);
    t.advance(1);
    await p;
    expect(v).toEqual([1]);
  });

  it("cancels running tweens", async () => {
    const t = new Timeline();
    const p = t.wait(100);
    t.cancelAll();
    await expect(p).rejects.toBeInstanceOf(TimelineCancelled);
    expect(t.active).toBe(0);
  });

  it("easings start at 0 and end at 1", () => {
    for (const f of Object.values(ease)) {
      expect(f(0)).toBeCloseTo(0);
      expect(f(1)).toBeCloseTo(1);
    }
  });
});
