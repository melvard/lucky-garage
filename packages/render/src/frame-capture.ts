import { wrapMethods } from "./render-stats.js";

/**
 * Frame capture for the inspector's draw-call debugger (ADR-0062). While one
 * frame renders, every WebGL draw and clear is recorded with the state it
 * used (shader, textures, blend, render target, masks), and after each call
 * that reaches the screen a small copy of the canvas is kept, so the frame
 * can be stepped through call by call. Development tooling only: the game
 * captures in educational mode, on request.
 */

export interface Region {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CapturedCall {
  /** Position in the frame, from 0. */
  readonly index: number;
  readonly kind: "draw" | "clear";
  /** The WebGL method, e.g. `drawElements`. */
  readonly method: string;
  /** Primitive mode (`triangles`, …); null for a clear. */
  readonly mode: string | null;
  readonly vertices: number;
  readonly instances: number;
  /** Triangles (or lines, points) drawn, over all instances. */
  readonly primitives: number;
  /** Shader program id within this capture; null for a clear. */
  readonly program: number | null;
  /** Ids of the textures bound to the program's samplers, in unit order. */
  readonly textures: readonly number[];
  readonly blend: string;
  /** Null when drawing to the screen, else the offscreen framebuffer's id. */
  readonly target: number | null;
  /** A stencil mask or scissor rectangle was active. */
  readonly masked: boolean;
  /** Why this draw could not join the previous one (draws only). */
  readonly reasons: readonly string[];
  /** Area of the preview this call changed; null if offscreen or no visible change. */
  readonly changed: Region | null;
  /** Index into `snapshots`: the screen after this call. */
  readonly snapshot: number;
}

export interface FrameCapture {
  /** Preview size in pixels (the canvas scaled down). */
  readonly width: number;
  readonly height: number;
  readonly calls: readonly CapturedCall[];
  /** Screen previews; `snapshots[0]` is the screen before the frame. */
  readonly snapshots: readonly ImageData[];
  readonly drawCalls: number;
  readonly shaders: number;
  readonly textures: number;
  readonly offscreenTargets: number;
  readonly captureMs: number;
}

/** Widest preview kept per step. */
export const CAPTURE_PREVIEW_WIDTH = 480;

// WebGL enums used here (numbers, so tests can use a plain stand-in context).
const GL = {
  ZERO: 0,
  ONE: 1,
  SRC_COLOR: 0x0300,
  ONE_MINUS_SRC_COLOR: 0x0301,
  SRC_ALPHA: 0x0302,
  ONE_MINUS_SRC_ALPHA: 0x0303,
  DST_COLOR: 0x0306,
  BLEND: 0x0be2,
  STENCIL_TEST: 0x0b90,
  SCISSOR_TEST: 0x0c11,
  BLEND_DST_RGB: 0x80c8,
  BLEND_SRC_RGB: 0x80c9,
  CURRENT_PROGRAM: 0x8b8d,
  FRAMEBUFFER_BINDING: 0x8ca6,
  ACTIVE_UNIFORMS: 0x8b86,
  ACTIVE_TEXTURE: 0x84e0,
  TEXTURE0: 0x84c0,
  TEXTURE_BINDING_2D: 0x8069,
  SAMPLER_2D: 0x8b5e,
} as const;

const MODES = [
  "points",
  "lines",
  "line loop",
  "line strip",
  "triangles",
  "triangle strip",
  "triangle fan",
];

export function modeName(mode: number): string {
  return MODES[mode] ?? `mode ${mode}`;
}

/** Primitives drawn by `vertices` vertices in `mode`, over all instances. */
export function primitiveCount(mode: number, vertices: number, instances: number): number {
  const per =
    mode === 4
      ? Math.floor(vertices / 3)
      : mode === 5 || mode === 6
        ? Math.max(0, vertices - 2)
        : mode === 1
          ? Math.floor(vertices / 2)
          : mode === 2
            ? vertices
            : mode === 3
              ? Math.max(0, vertices - 1)
              : vertices;
  return per * instances;
}

/** Pixi's blend modes as WebGL factor pairs (premultiplied alpha). */
export function blendName(enabled: boolean, src: number, dst: number): string {
  if (!enabled) return "off";
  if ((src === GL.ONE || src === GL.SRC_ALPHA) && dst === GL.ONE_MINUS_SRC_ALPHA) return "normal";
  if ((src === GL.ONE || src === GL.SRC_ALPHA) && dst === GL.ONE) return "add";
  if (src === GL.DST_COLOR && dst === GL.ONE_MINUS_SRC_ALPHA) return "multiply";
  if (src === GL.ONE && dst === GL.ONE_MINUS_SRC_COLOR) return "screen";
  if (src === GL.ZERO && dst === GL.ONE_MINUS_SRC_ALPHA) return "erase";
  return `custom 0x${src.toString(16)}/0x${dst.toString(16)}`;
}

export interface DrawState {
  readonly program: number | null;
  readonly textures: readonly number[];
  readonly blend: string;
  readonly target: number | null;
  readonly masked: boolean;
}

/**
 * Why a draw could not be merged into the previous draw: each state change
 * that forces a new call. With no change the batch was full, or the
 * geometry or uniforms changed (Pixi then also starts a new call).
 */
export function whyNewCall(previous: DrawState | null, current: DrawState): string[] {
  if (previous === null) return ["first draw of the frame"];
  const reasons: string[] = [];
  if (previous.target !== current.target) reasons.push("render target changed");
  if (previous.program !== current.program) reasons.push("shader changed");
  if (previous.textures.join() !== current.textures.join()) reasons.push("textures changed");
  if (previous.blend !== current.blend) reasons.push("blend mode changed");
  if (previous.masked !== current.masked) reasons.push("mask changed");
  if (reasons.length === 0) reasons.push("same state: batch full, or geometry or uniforms changed");
  return reasons;
}

/** Bounding box of the pixels that differ between two RGBA images, or null. */
export function changedRegion(
  before: ArrayLike<number>,
  after: ArrayLike<number>,
  width: number,
  height: number,
  threshold = 8,
): Region | null {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const d =
        Math.abs((before[i] ?? 0) - (after[i] ?? 0)) +
        Math.abs((before[i + 1] ?? 0) - (after[i + 1] ?? 0)) +
        Math.abs((before[i + 2] ?? 0) - (after[i + 2] ?? 0)) +
        Math.abs((before[i + 3] ?? 0) - (after[i + 3] ?? 0));
      if (d <= threshold) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** Small stable ids for GL objects within one capture. */
class Ids {
  private readonly map = new WeakMap<object, number>();
  private next = 1;
  id(value: unknown): number | null {
    if (value === null || typeof value !== "object") return null;
    let id = this.map.get(value);
    if (id === undefined) {
      id = this.next;
      this.next += 1;
      this.map.set(value, id);
    }
    return id;
  }
  get count(): number {
    return this.next - 1;
  }
}

/** The parts of a WebGL 2 context the recorder reads. */
export type CaptureGl = Pick<
  WebGL2RenderingContext,
  | "getParameter"
  | "isEnabled"
  | "getProgramParameter"
  | "getActiveUniform"
  | "getUniformLocation"
  | "getUniform"
  | "activeTexture"
> & { readonly canvas: CanvasImageSource & { readonly width: number; readonly height: number } };

/** Draws the canvas into a preview and reads it back. */
export type Snapshotter = (source: CaptureGl["canvas"]) => ImageData;

function domSnapshotter(width: number, height: number): Snapshotter {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx === null) throw new Error("No 2D context for the frame preview");
  return (source) => {
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  };
}

const DRAWS = ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"];

/**
 * Records every draw and clear issued while `render()` runs, then removes
 * its wrappers. `snapshot` defaults to a DOM canvas of the preview size.
 */
export function captureFrame(
  gl: CaptureGl,
  render: () => void,
  options: { readonly snapshot?: Snapshotter; readonly now?: () => number } = {},
): FrameCapture {
  const now = options.now ?? (() => performance.now());
  const started = now();
  const scale = Math.min(1, CAPTURE_PREVIEW_WIDTH / Math.max(1, gl.canvas.width));
  const width = Math.max(1, Math.round(gl.canvas.width * scale));
  const height = Math.max(1, Math.round(gl.canvas.height * scale));
  const snapshot = options.snapshot ?? domSnapshotter(width, height);
  const programs = new Ids();
  const textures = new Ids();
  const targets = new Ids();
  const samplerUnits = new Map<number, { readonly units: readonly number[] }>();
  const calls: CapturedCall[] = [];
  const snapshots: ImageData[] = [snapshot(gl.canvas)];
  let previousDraw: DrawState | null = null;
  // Each call is recorded before it runs (state) and finished after it (preview).
  const pending: (() => void)[] = [];

  const unitsOf = (program: WebGLProgram): readonly number[] => {
    const id = programs.id(program) ?? 0;
    const cached = samplerUnits.get(id);
    if (cached !== undefined) return cached.units;
    const units: number[] = [];
    const count = Number(gl.getProgramParameter(program, GL.ACTIVE_UNIFORMS) ?? 0);
    for (let i = 0; i < count; i += 1) {
      const info = gl.getActiveUniform(program, i);
      if (info?.type !== GL.SAMPLER_2D) continue;
      for (let j = 0; j < info.size; j += 1) {
        const name = info.size > 1 ? info.name.replace(/\[0\]$/, `[${j}]`) : info.name;
        const location = gl.getUniformLocation(program, name);
        const unit: unknown = location === null ? null : gl.getUniform(program, location);
        if (typeof unit === "number") units.push(unit);
      }
    }
    samplerUnits.set(id, { units });
    return units;
  };

  const texturesOf = (program: WebGLProgram | null): number[] => {
    if (program === null) return [];
    const units = unitsOf(program);
    if (units.length === 0) return [];
    const active = Number(gl.getParameter(GL.ACTIVE_TEXTURE));
    const bound: number[] = [];
    for (const unit of units) {
      gl.activeTexture(GL.TEXTURE0 + unit);
      const id = textures.id(gl.getParameter(GL.TEXTURE_BINDING_2D));
      if (id !== null && !bound.includes(id)) bound.push(id);
    }
    gl.activeTexture(active);
    return bound;
  };

  const record = (method: string, args: readonly unknown[]): void => {
    const target = targets.id(gl.getParameter(GL.FRAMEBUFFER_BINDING));
    const masked = gl.isEnabled(GL.STENCIL_TEST) || gl.isEnabled(GL.SCISSOR_TEST);
    const blend = blendName(
      gl.isEnabled(GL.BLEND),
      Number(gl.getParameter(GL.BLEND_SRC_RGB)),
      Number(gl.getParameter(GL.BLEND_DST_RGB)),
    );
    const before = snapshots.length - 1;
    const afterCall = (): { snapshot: number; changed: Region | null } => {
      if (target !== null) return { snapshot: before, changed: null };
      const image = snapshot(gl.canvas);
      const previous = snapshots[before];
      const changed =
        previous === undefined ? null : changedRegion(previous.data, image.data, width, height);
      if (changed === null) return { snapshot: before, changed: null };
      snapshots.push(image);
      return { snapshot: snapshots.length - 1, changed };
    };
    if (method === "clear") {
      pending.push(() => {
        const after = afterCall();
        calls.push({
          index: calls.length,
          kind: "clear",
          method,
          mode: null,
          vertices: 0,
          instances: 0,
          primitives: 0,
          program: null,
          textures: [],
          blend,
          target,
          masked,
          reasons: [],
          ...after,
        });
      });
      return;
    }
    const program = gl.getParameter(GL.CURRENT_PROGRAM) as WebGLProgram | null;
    const mode = Number(args[0]);
    const vertices = Number(method.startsWith("drawArrays") ? args[2] : args[1]);
    const instances = method.endsWith("Instanced") ? Number(args.at(-1)) : 1;
    const state: DrawState = {
      program: programs.id(program),
      textures: texturesOf(program),
      blend,
      target,
      masked,
    };
    const reasons = whyNewCall(previousDraw, state);
    previousDraw = state;
    pending.push(() => {
      calls.push({
        index: calls.length,
        kind: "draw",
        method,
        mode: modeName(mode),
        vertices,
        instances,
        primitives: primitiveCount(mode, vertices, instances),
        ...state,
        reasons,
        ...afterCall(),
      });
    });
  };

  const uninstall = wrapMethods(
    gl,
    [...DRAWS, "clear"],
    (original, method) =>
      function (this: unknown, ...args: unknown[]) {
        record(method, args);
        const result = original.apply(this, args);
        pending.shift()?.();
        return result;
      },
  );
  try {
    render();
  } finally {
    uninstall();
  }
  return {
    width,
    height,
    calls,
    snapshots,
    drawCalls: calls.filter((c) => c.kind === "draw").length,
    shaders: programs.count,
    textures: textures.count,
    offscreenTargets: targets.count,
    captureMs: now() - started,
  };
}
