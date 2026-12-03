import { createGame } from "./create-game.js";
import type { GameHandle, GameMode } from "./create-game.js";

/**
 * `<lucky-garage-game mode="demo" muted mascot="rig" storage-namespace="…">`: mounts on
 * connect (dispatching `ready` with the handle, or `game-error`) and
 * destroys on disconnect. Repeated connect/disconnect cycles create and tear
 * down a complete instance each time.
 *
 * The class is created inside `defineGameElement`, so importing this package
 * where `HTMLElement` does not exist (server rendering, Node tests) is safe.
 */
export interface LuckyGarageGameElement extends HTMLElement {
  /** The running instance, or null while starting or after removal. */
  readonly game: GameHandle | null;
  /** Resolves when the current instance is ready (null if it failed or was removed). */
  readonly ready: Promise<GameHandle | null>;
}

function createElementClass(): CustomElementConstructor {
  return class extends HTMLElement implements LuckyGarageGameElement {
    static readonly observedAttributes = ["muted"];
    private handle: GameHandle | null = null;
    private pending: Promise<GameHandle | null> | null = null;
    private generation = 0;

    get game(): GameHandle | null {
      return this.handle;
    }

    get ready(): Promise<GameHandle | null> {
      return this.pending ?? Promise.resolve(this.handle);
    }

    connectedCallback(): void {
      if (!this.style.display) this.style.display = "block";
      const generation = ++this.generation;
      const mode: GameMode = this.getAttribute("mode") === "educational" ? "educational" : "demo";
      const namespace = this.getAttribute("storage-namespace");
      const reduced = this.getAttribute("reduced-motion");
      this.pending = createGame({
        container: this,
        mode,
        muted: this.hasAttribute("muted"),
        mascot: this.getAttribute("mascot") === "rig" ? "rig" : "rive",
        ...(namespace === null ? {} : { storageNamespace: namespace }),
        ...(reduced === null
          ? {}
          : { reducedMotion: reduced === "auto" ? "auto" : reduced !== "false" }),
      }).then(
        async (handle) => {
          if (generation !== this.generation || !this.isConnected) {
            await handle.destroy();
            return null;
          }
          this.handle = handle;
          this.dispatchEvent(new CustomEvent("ready", { detail: handle }));
          return handle;
        },
        (error: unknown) => {
          this.dispatchEvent(new CustomEvent("game-error", { detail: error }));
          return null;
        },
      );
    }

    disconnectedCallback(): void {
      this.generation += 1;
      const handle = this.handle;
      this.handle = null;
      this.pending = null;
      if (handle !== null) void handle.destroy();
    }

    attributeChangedCallback(name: string): void {
      if (name === "muted") this.handle?.setMuted(this.hasAttribute("muted"));
    }
  };
}

export function defineGameElement(name = "lucky-garage-game"): void {
  if (!customElements.get(name)) customElements.define(name, createElementClass());
}
