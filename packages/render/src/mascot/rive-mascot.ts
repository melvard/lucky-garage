// The `?url` typings must travel with this file into other packages' builds.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./assets.d.ts" />
import { Container, Sprite, Texture } from "pixi.js";
import type { Rive, ViewModelInstance } from "@rive-app/canvas";
import wasmUrl from "@rive-app/canvas/rive.wasm?url";
import { RIVE_URLS } from "@lucky-garage/art";
import { SPARKY, sparkyBooleans, sparkyTrigger } from "./sparky.js";
import type { MascotAction, MascotBase, MascotView } from "./types.js";

/**
 * Sparky, drawn by the Rive web runtime (ADR-0059).
 *
 * Rive draws the artboard into an OffscreenCanvas (a detached <canvas> would
 * be treated as hidden and not drawn); a Pixi texture made from that canvas
 * is re-uploaded on every game frame (the runtime reports no draw event for
 * an OffscreenCanvas, and Sparky is never still). Rive runs its own animation
 * loop, so its blends and curves play at the display's frame rate; the game
 * only sets view-model values (`sparky.ts`).
 *
 * Offline: the runtime's WASM is the bundled file (`?url` import, hashed by
 * Vite and precached), the CDN fallback is switched off, and the asset CDN
 * is disabled; the `.riv` embeds its images. Any failure rejects `load()`,
 * and the game view keeps the rig mascot.
 */

/** Drawing surface: 0.4 × the artboard, enough for the mascot's size on screen. */
const CANVAS = { width: 720, height: 960 } as const;
const LOAD_TIMEOUT_MS = 10_000;

export interface RiveMascotOptions {
  readonly reducedMotion: boolean;
  /** Defaults to the bundled `sparky.riv`. */
  readonly src?: string;
  readonly timeoutMs?: number;
}

export class RiveMascot implements MascotView {
  readonly kind = "rive";
  readonly root = new Container();
  private readonly texture: Texture;
  private readonly sprite: Sprite;
  private destroyed = false;

  private constructor(
    private readonly rive: Rive,
    private readonly vm: ViewModelInstance,
    canvas: OffscreenCanvas,
    private readonly reducedMotion: boolean,
  ) {
    this.texture = Texture.from(canvas);
    this.sprite = new Sprite(this.texture);
    this.sprite.anchor.set(SPARKY.feet.x / SPARKY.size.width, SPARKY.feet.y / SPARKY.size.height);
    this.sprite.scale.set((SPARKY.scale * SPARKY.size.width) / CANVAS.width);
    this.root.addChild(this.sprite);
    this.setBase("idle");
  }

  static async load(options: RiveMascotOptions): Promise<RiveMascot> {
    if (typeof OffscreenCanvas === "undefined") throw new Error("OffscreenCanvas is unavailable");
    const runtime = await import("@rive-app/canvas");
    runtime.RuntimeLoader.setWasmUrl(new URL(wasmUrl, document.baseURI).href);
    runtime.RuntimeLoader.setWasmFallbackUrl(null);
    const canvas = new OffscreenCanvas(CANVAS.width, CANVAS.height);
    // Create the 2D context now (Rive's renderer gets the same one): a canvas
    // without a context uploads as an opaque black rectangle until Rive draws.
    if (canvas.getContext("2d") === null) throw new Error("No 2D context for the Rive mascot");
    const rive = await new Promise<Rive>((resolve, reject) => {
      const timer = setTimeout(() => {
        instance.cleanup();
        reject(new Error("Rive mascot timed out while loading"));
      }, options.timeoutMs ?? LOAD_TIMEOUT_MS);
      const instance: Rive = new runtime.Rive({
        src: options.src ?? RIVE_URLS.sparky,
        canvas,
        artboard: SPARKY.artboard,
        stateMachine: SPARKY.stateMachine,
        autoplay: true,
        autoBind: true,
        enableRiveAssetCDN: false,
        shouldDisableRiveListeners: true,
        layout: new runtime.Layout({
          fit: runtime.Fit.Contain,
          alignment: runtime.Alignment.Center,
        }),
        onLoad: () => {
          clearTimeout(timer);
          resolve(instance);
        },
        onLoadError: (event) => {
          clearTimeout(timer);
          instance.cleanup();
          const reason = typeof event.data === "string" ? event.data : "unknown error";
          reject(new Error(`Rive mascot failed to load: ${reason}`));
        },
      });
    });
    const vm = rive.viewModelInstance;
    const missing =
      vm === null
        ? ["view model"]
        : [
            ...SPARKY.booleans.filter((name) => vm.boolean(name) === null),
            ...SPARKY.triggers.filter((name) => vm.trigger(name) === null),
          ];
    if (vm === null || missing.length > 0) {
      rive.cleanup();
      throw new Error(`sparky.riv does not match the game: missing ${missing.join(", ")}`);
    }
    return new RiveMascot(rive, vm, canvas, options.reducedMotion);
  }

  setBase(base: MascotBase): void {
    const values = sparkyBooleans(base, this.reducedMotion);
    for (const name of SPARKY.booleans) {
      const property = this.vm.boolean(name);
      if (property !== null && property.value !== values[name]) property.value = values[name];
    }
  }

  play(action: MascotAction): void {
    this.vm.trigger(sparkyTrigger(action))?.trigger();
  }

  advance(): void {
    if (!this.destroyed) this.texture.source.update();
  }

  pause(): void {
    this.rive.stopRendering();
  }

  resume(): void {
    this.rive.startRendering();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.rive.cleanup();
    this.root.destroy({ children: true });
    this.texture.destroy(true);
  }
}
