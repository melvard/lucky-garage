import { describe, expect, it } from "vitest";
import {
  blendName,
  captureFrame,
  changedRegion,
  modeName,
  primitiveCount,
  whyNewCall,
} from "../src/frame-capture.js";
import type { CaptureGl, DrawState } from "../src/frame-capture.js";
import { instrumentDrawCalls } from "../src/render-stats.js";

const ONE = 1;
const ONE_MINUS_SRC_ALPHA = 0x0303;

describe("frame-capture helpers (ADR-0062)", () => {
  it("names modes and counts primitives", () => {
    expect(modeName(4)).toBe("triangles");
    expect(modeName(9)).toBe("mode 9");
    expect(primitiveCount(4, 12, 1)).toBe(4);
    expect(primitiveCount(4, 6, 10)).toBe(20);
    expect(primitiveCount(5, 4, 1)).toBe(2);
    expect(primitiveCount(1, 8, 1)).toBe(4);
    expect(primitiveCount(0, 7, 1)).toBe(7);
  });

  it("names Pixi's blend modes", () => {
    expect(blendName(false, ONE, ONE_MINUS_SRC_ALPHA)).toBe("off");
    expect(blendName(true, ONE, ONE_MINUS_SRC_ALPHA)).toBe("normal");
    expect(blendName(true, ONE, ONE)).toBe("add");
    expect(blendName(true, 0x0306, ONE_MINUS_SRC_ALPHA)).toBe("multiply");
    expect(blendName(true, ONE, 0x0301)).toBe("screen");
    expect(blendName(true, 0x0305, 0)).toBe("custom 0x305/0x0");
  });

  it("explains why a draw needed its own call", () => {
    const a: DrawState = {
      program: 1,
      textures: [1, 2],
      blend: "normal",
      target: null,
      masked: false,
    };
    expect(whyNewCall(null, a)).toEqual(["first draw of the frame"]);
    expect(whyNewCall(a, a)).toEqual(["same state: batch full, or geometry or uniforms changed"]);
    expect(
      whyNewCall(a, { program: 2, textures: [3], blend: "add", target: 4, masked: true }),
    ).toEqual([
      "render target changed",
      "shader changed",
      "textures changed",
      "blend mode changed",
      "mask changed",
    ]);
  });

  it("finds the box of changed pixels", () => {
    const w = 4;
    const h = 3;
    const before = new Uint8ClampedArray(w * h * 4);
    expect(changedRegion(before, before, w, h)).toBeNull();
    const after = before.slice();
    after[(1 * w + 1) * 4] = 255; // (1, 1)
    after[(2 * w + 3) * 4 + 3] = 255; // (3, 2), alpha only
    after[(0 * w + 0) * 4 + 1] = 5; // (0, 0), below the threshold
    expect(changedRegion(before, after, w, h)).toEqual({ x: 1, y: 1, width: 3, height: 2 });
  });
});

/**
 * A stand-in WebGL 2 context: just the state the recorder reads, draw and
 * clear methods on the prototype (like a real context) that paint into a
 * tiny 4×2 "screen" when no framebuffer is bound.
 */
class FakeGl {
  readonly canvas = { width: 4, height: 2 } as unknown as CaptureGl["canvas"];
  screen = new Uint8ClampedArray(4 * 2 * 4);
  program: object | null = null;
  framebuffer: object | null = null;
  blend = true;
  src = ONE;
  dst = ONE_MINUS_SRC_ALPHA;
  stencil = false;
  unit = 0;
  readonly bound = new Map<number, object>();
  painted = 0;
  activeTextureCalls = 0;

  getParameter(p: number): unknown {
    switch (p) {
      case 0x8b8d:
        return this.program;
      case 0x8ca6:
        return this.framebuffer;
      case 0x80c9:
        return this.src;
      case 0x80c8:
        return this.dst;
      case 0x84e0:
        return 0x84c0 + this.unit;
      case 0x8069:
        return this.bound.get(this.unit) ?? null;
      default:
        return null;
    }
  }
  isEnabled(cap: number): boolean {
    return cap === 0x0be2 ? this.blend : cap === 0x0b90 ? this.stencil : false;
  }
  getProgramParameter(): number {
    return 1;
  }
  getActiveUniform(): { name: string; type: number; size: number } {
    return { name: "uTextures[0]", type: 0x8b5e, size: 2 };
  }
  getUniformLocation(_program: object, name: string): { name: string } {
    return { name };
  }
  getUniform(_program: object, location: { name: string }): number {
    return Number(/\[(\d+)\]/.exec(location.name)?.[1] ?? 0);
  }
  activeTexture(texture: number): void {
    this.activeTextureCalls += 1;
    this.unit = texture - 0x84c0;
  }
  private paint(): void {
    if (this.framebuffer !== null) return;
    this.screen[this.painted * 4] = 255;
    this.painted += 1;
  }
  clear(..._args: unknown[]): void {
    /* the screen starts clear */
  }
  drawElements(..._args: unknown[]): void {
    this.paint();
  }
  drawArrays(..._args: unknown[]): void {
    this.paint();
  }
  drawElementsInstanced(..._args: unknown[]): void {
    this.paint();
  }
}

const snapshotOf = (gl: FakeGl) => (): ImageData =>
  ({ width: 4, height: 2, data: gl.screen.slice() }) as unknown as ImageData;

describe("captureFrame", () => {
  it("records each call's state and the screen after it, then unwraps", () => {
    const gl = new FakeGl();
    const shaderA = {};
    const shaderB = {};
    const fbo = {};
    const [t1, t2, t3] = [{}, {}, {}];
    let time = 100;
    const capture = captureFrame(
      gl,
      () => {
        gl.clear();
        gl.program = shaderA;
        gl.bound.set(0, t1);
        gl.bound.set(1, t2);
        gl.unit = 3;
        gl.drawElements(4, 6, 0x1403, 0);
        gl.drawElements(4, 12, 0x1403, 12);
        gl.framebuffer = fbo;
        gl.program = shaderB;
        gl.dst = ONE;
        gl.drawArrays(5, 0, 4);
        gl.framebuffer = null;
        gl.program = shaderA;
        gl.dst = ONE_MINUS_SRC_ALPHA;
        gl.stencil = true;
        gl.bound.set(0, t3);
        gl.drawElementsInstanced(4, 6, 0x1403, 0, 10);
        time = 142;
      },
      { snapshot: snapshotOf(gl), now: () => time },
    );

    expect(capture.width).toBe(4);
    expect(capture.height).toBe(2);
    expect(capture.captureMs).toBe(42);
    expect(capture.drawCalls).toBe(4);
    expect(capture.shaders).toBe(2);
    expect(capture.textures).toBe(3);
    expect(capture.offscreenTargets).toBe(1);
    expect(capture.calls.map((c) => [c.kind, c.method, c.primitives, c.target])).toEqual([
      ["clear", "clear", 0, null],
      ["draw", "drawElements", 2, null],
      ["draw", "drawElements", 4, null],
      ["draw", "drawArrays", 2, 1],
      ["draw", "drawElementsInstanced", 20, null],
    ]);
    const [clear, first, second, offscreen, last] = capture.calls;
    expect(clear?.snapshot).toBe(0);
    expect(first?.textures).toEqual([1, 2]);
    expect(first?.reasons).toEqual(["first draw of the frame"]);
    expect(first?.changed).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(second?.reasons).toEqual(["same state: batch full, or geometry or uniforms changed"]);
    expect(second?.changed).toEqual({ x: 1, y: 0, width: 1, height: 1 });
    expect(offscreen?.blend).toBe("add");
    expect(offscreen?.changed).toBeNull();
    expect(offscreen?.snapshot).toBe(second?.snapshot);
    expect(last?.instances).toBe(10);
    expect(last?.masked).toBe(true);
    expect(last?.textures).toEqual([3, 2]);
    expect(last?.reasons).toEqual([
      "render target changed",
      "shader changed",
      "textures changed",
      "blend mode changed",
      "mask changed",
    ]);
    expect(capture.snapshots).toHaveLength(4);
    // The active texture unit is put back after the recorder reads the bindings.
    expect(gl.unit).toBe(3);
    // The wrappers are gone: the methods come from the prototype again.
    for (const name of ["clear", "drawElements", "drawArrays", "drawElementsInstanced"])
      expect(Object.hasOwn(gl, name)).toBe(false);
  });

  it("leaves an earlier draw-call counter in place", () => {
    const gl = new FakeGl();
    let counted = 0;
    const uninstall = instrumentDrawCalls(gl, () => {
      counted += 1;
    });
    captureFrame(
      gl,
      () => {
        gl.drawElements(4, 6, 0x1403, 0);
      },
      { snapshot: snapshotOf(gl) },
    );
    expect(counted).toBe(1);
    gl.drawElements(4, 6, 0x1403, 0);
    expect(counted).toBe(2);
    uninstall();
    gl.drawElements(4, 6, 0x1403, 0);
    expect(counted).toBe(2);
  });
});
