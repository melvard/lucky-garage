import { describe, expect, it } from "vitest";
import { DrawCallMeter, GL_DRAW_METHODS, instrumentDrawCalls } from "../src/render-stats.js";

describe("draw-call meter (ADR-0061)", () => {
  it("reports zero before any frame", () => {
    expect(new DrawCallMeter().stats("webgl")).toEqual({
      backend: "webgl",
      frames: 0,
      history: [],
      drawCalls: { last: 0, average: 0, max: 0 },
    });
  });

  it("counts calls per frame, with mean and peak over the window", () => {
    const meter = new DrawCallMeter(3);
    for (const calls of [2, 8, 5, 3]) {
      for (let i = 0; i < calls; i += 1) meter.draw();
      meter.endFrame();
    }
    // The window keeps the last three frames: 8, 5, 3.
    expect(meter.stats("webgl")).toEqual({
      backend: "webgl",
      frames: 3,
      history: [8, 5, 3],
      drawCalls: { last: 3, average: 16 / 3, max: 8 },
    });
  });
});

/** A stand-in for a WebGL context: draw methods on the prototype, like a real one. */
class FakeGl {
  readonly calls: string[] = [];
  drawArrays(...args: unknown[]): string {
    this.calls.push(`drawArrays ${args.join(",")}`);
    return "arrays";
  }
  drawElements(): void {
    this.calls.push("drawElements");
  }
  drawElementsInstanced(): void {
    this.calls.push("drawElementsInstanced");
  }
  clear(): void {
    this.calls.push("clear");
  }
}

describe("draw-call window", () => {
  it("keeps the last 1000 frames by default", () => {
    const meter = new DrawCallMeter();
    for (let f = 0; f < 1200; f += 1) {
      for (let i = 0; i < f % 7; i += 1) meter.draw();
      meter.endFrame();
    }
    const stats = meter.stats("webgl");
    expect(stats.frames).toBe(1000);
    expect(stats.history).toHaveLength(1000);
    expect(stats.history[0]).toBe(200 % 7);
    expect(stats.history.at(-1)).toBe(1199 % 7);
  });
});

describe("instrumentDrawCalls", () => {
  it("counts every draw method, passes calls through, and uninstalls cleanly", () => {
    const gl = new FakeGl();
    let draws = 0;
    const uninstall = instrumentDrawCalls(gl, () => {
      draws += 1;
    });
    expect(gl.drawArrays(4, 0, 6)).toBe("arrays");
    gl.drawElements();
    gl.drawElementsInstanced();
    gl.clear();
    expect(draws).toBe(3);
    expect(gl.calls).toEqual([
      "drawArrays 4,0,6",
      "drawElements",
      "drawElementsInstanced",
      "clear",
    ]);

    uninstall();
    for (const name of GL_DRAW_METHODS) expect(Object.hasOwn(gl, name)).toBe(false);
    gl.drawElements();
    expect(draws).toBe(3);
  });
});
