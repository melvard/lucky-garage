/**
 * Draw-call measurement for the inspector (ADR-0061). Counts the WebGL draw
 * calls Pixi issues per frame. Off by default; the game turns it on only in
 * educational mode, so the embeddable demo pays nothing for it.
 */

export interface RenderStats {
  readonly backend: "webgl" | "webgpu" | "unknown";
  /** Frames in the measured window (at most `DRAW_CALL_WINDOW`). */
  readonly frames: number;
  /** Draw calls per frame over the window, oldest first. */
  readonly history: readonly number[];
  /** Draw calls in the last frame, and the mean and peak over the window. */
  readonly drawCalls: {
    readonly last: number;
    readonly average: number;
    readonly max: number;
  };
}

/** Frames kept for the graph, the average and the peak (about 17 s at 60 fps). */
export const DRAW_CALL_WINDOW = 1000;

/** The WebGL draw calls Pixi issues (WebGL 2, with instancing). */
export const GL_DRAW_METHODS = [
  "drawArrays",
  "drawElements",
  "drawArraysInstanced",
  "drawElementsInstanced",
] as const;

/** Pure counter: `draw()` per call, `endFrame()` once per rendered frame. */
export class DrawCallMeter {
  private current = 0;
  private readonly samples: number[] = [];

  constructor(private readonly window = DRAW_CALL_WINDOW) {}

  draw(): void {
    this.current += 1;
  }

  /** Forgets calls counted since the last frame (e.g. a debug capture's own render). */
  discard(): void {
    this.current = 0;
  }

  endFrame(): void {
    this.samples.push(this.current);
    if (this.samples.length > this.window) this.samples.shift();
    this.current = 0;
  }

  stats(backend: RenderStats["backend"]): RenderStats {
    const n = this.samples.length;
    const sum = this.samples.reduce((a, b) => a + b, 0);
    return {
      backend,
      frames: n,
      history: [...this.samples],
      drawCalls: {
        last: this.samples.at(-1) ?? 0,
        average: n === 0 ? 0 : sum / n,
        max: this.samples.reduce((a, b) => Math.max(a, b), 0),
      },
    };
  }
}

type MethodHost = Record<string, unknown>;

/**
 * Replaces each named method of `target` with `wrap(original, name)` as an
 * own property of this object only. The returned function puts back exactly
 * what was there before (an earlier wrapper, or nothing), so wrappers can be
 * stacked and removed in reverse order. Methods the object lacks are skipped.
 */
export function wrapMethods(
  target: object,
  names: readonly string[],
  wrap: (
    original: (...args: unknown[]) => unknown,
    name: string,
  ) => (...args: unknown[]) => unknown,
): () => void {
  const host = target as MethodHost;
  const restore: (() => void)[] = [];
  for (const name of names) {
    const original = host[name];
    if (typeof original !== "function") continue;
    const own = Object.getOwnPropertyDescriptor(host, name);
    host[name] = wrap(original as (...args: unknown[]) => unknown, name);
    restore.push(() => {
      if (own === undefined) Reflect.deleteProperty(host, name);
      else Object.defineProperty(host, name, own);
    });
  }
  return () => {
    for (const undo of restore.reverse()) undo();
  };
}

/**
 * Wraps the context's draw methods so each call also reports to `onDraw`.
 * The wrappers are own properties of this context only; the returned
 * function removes them.
 */
export function instrumentDrawCalls(gl: object, onDraw: () => void): () => void {
  return wrapMethods(
    gl,
    GL_DRAW_METHODS,
    (original) =>
      function (this: unknown, ...args: unknown[]) {
        onDraw();
        return original.apply(this, args);
      },
  );
}
