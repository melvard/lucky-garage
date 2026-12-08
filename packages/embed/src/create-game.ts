import {
  GameController,
  PortTransport,
  RequestDuplicator,
  ServiceClient,
  memoryTokenStore,
} from "@lucky-garage/client";
import type {
  AutoplayStopReason,
  ControllerSnapshot,
  TokenStore,
  TraceEntry,
} from "@lucky-garage/client";
import { PROTOCOL_VERSION } from "@lucky-garage/domain";
import type { RequestType, RoundView } from "@lucky-garage/domain";
import { GameView } from "@lucky-garage/render";
import type { FrameCapture, MascotChoice, RenderStats } from "@lucky-garage/render";
import { AUTOPLAY_COUNT, AccessibilityLayer, STYLES } from "./accessibility.js";
import { AUTOPLAY_STOP_TEXT, controlsState, stepCoinValue } from "./controls.js";

/**
 * Embedding API (docs/ARCHITECTURE.md §8). Framework-neutral: mounts the
 * game into any element, isolated in a shadow root, with its own worker,
 * IndexedDB database and Pixi application, and removes all of it on
 * `destroy()`.
 */

export type GameMode = "demo" | "educational";

export interface CreateGameOptions {
  readonly container: HTMLElement;
  /** `demo` (default) refuses fault injection; `educational` allows it for the inspector. */
  readonly mode?: GameMode;
  readonly muted?: boolean;
  readonly reducedMotion?: "auto" | boolean;
  /** `rive` (default): Sparky, with the rig mascot as fallback; `rig`: Sprocket (ADR-0059). */
  readonly mascot?: MascotChoice;
  /** Start in turbo (shorter, outcome-independent timings). Ignored with reduced motion. */
  readonly turbo?: boolean;
  /** Isolates the IndexedDB database and resume token per embedded instance. */
  readonly storageNamespace?: string;
  /** Custom worker construction (e.g. a different bundle path). */
  readonly createWorker?: () => Worker;
}

/** Inspector trace: one line per client transition, request and service event. */
export type { TraceEntry };

/** Request timeout of the game's transport (ms); a slower response counts as lost. */
export const REQUEST_TIMEOUT_MS = 5000;

/** Client-side demonstration hooks, available in `educational` mode only. */
export interface GameDebug {
  /** The transport's request timeout (ms). */
  readonly requestTimeoutMs: number;
  /**
   * Sends the next request of one of `types` twice (same body and idempotency
   * key, separate request id), like a double submit.
   */
  duplicateNextRequest(types?: readonly RequestType[]): void;
  /** WebGL draw calls per frame (ADR-0061); null if the renderer is not WebGL. */
  renderStats(): RenderStats | null;
  /** Renders one frame now and records its draw calls (ADR-0062); null if not WebGL. */
  captureFrame(): FrameCapture | null;
}

export interface GameEvents {
  ready: { readonly snapshot: ControllerSnapshot };
  state: ControllerSnapshot;
  round: RoundView;
  error: { readonly code: string; readonly message: string };
  trace: TraceEntry;
}

export interface GameHandle {
  readonly mode: GameMode;
  pause(): void;
  resume(): void;
  setMuted(muted: boolean): void;
  readonly muted: boolean;
  setTurbo(on: boolean): void;
  readonly turbo: boolean;
  /** Starts autoplay for 1…50 rounds; resolves with the stop reason, or null if refused. */
  startAutoplay(count: number): Promise<AutoplayStopReason | null>;
  stopAutoplay(): void;
  /**
   * The service client, for the studio and inspector of the platform page:
   * the same worker and storage as the game. Null in `demo` mode, so an
   * embedded portfolio game exposes no configuration access to its host.
   */
  readonly service: ServiceClient | null;
  /** Client-side fault hooks for the inspector; null in `demo` mode. */
  readonly debug: GameDebug | null;
  /** Spins once if the game is idle (same rules as the button). */
  spin(): Promise<boolean>;
  readonly snapshot: ControllerSnapshot;
  on<K extends keyof GameEvents>(event: K, listener: (value: GameEvents[K]) => void): () => void;
  destroy(): Promise<void>;
}

const READY_TIMEOUT_MS = 10_000;

export async function createGame(options: CreateGameOptions): Promise<GameHandle> {
  const mode = options.mode ?? "demo";
  const namespace = options.storageNamespace ?? "default";
  const doc = options.container.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const cleanups: (() => void)[] = [];
  const listeners = new Map<keyof GameEvents, Set<(value: never) => void>>();
  // The trace is buffered so a late subscriber (the inspector) sees start-up too.
  const traceBuffer: TraceEntry[] = [];
  const TRACE_BUFFER = 500;
  const emit = <K extends keyof GameEvents>(event: K, value: GameEvents[K]): void => {
    if (event === "trace") {
      traceBuffer.push(value as TraceEntry);
      if (traceBuffer.length > TRACE_BUFFER) traceBuffer.shift();
    }
    for (const listener of listeners.get(event) ?? [])
      (listener as (v: GameEvents[K]) => void)(value);
  };

  // ── DOM: shadow root with stage and accessibility layer ──────────────────
  const host = doc.createElement("div");
  host.style.cssText = "display:block;width:100%;height:100%";
  host.dataset["luckyGarage"] = namespace;
  options.container.appendChild(host);
  cleanups.push(() => {
    host.remove();
  });
  const shadow = host.attachShadow({ mode: "open" });
  const style = doc.createElement("style");
  style.textContent = STYLES;
  const game = doc.createElement("div");
  game.className = "game";
  const stage = doc.createElement("div");
  stage.className = "stage";
  game.appendChild(stage);
  shadow.append(style, game);

  // ── Service worker (the local RGS) ───────────────────────────────────────
  const worker =
    options.createWorker?.() ??
    new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
      name: `lucky-garage-service-${namespace}`,
    });
  cleanups.push(() => {
    worker.terminate();
  });
  try {
    await waitForReady(worker, {
      protocol: PROTOCOL_VERSION,
      kind: "init",
      dbName: `lucky-garage:${namespace}`,
      allowFaults: mode === "educational",
    });
  } catch (error) {
    runAll(cleanups);
    throw error;
  }
  // Educational mode only: a port wrapper that can duplicate a request (inspector).
  const duplicator = mode === "educational" ? new RequestDuplicator(worker) : null;
  const transport = new PortTransport(duplicator ?? worker, { timeoutMs: REQUEST_TIMEOUT_MS });
  cleanups.push(() => {
    transport.close();
  });
  const client = new ServiceClient(transport);

  // ── Motion preference ────────────────────────────────────────────────────
  const query = win.matchMedia("(prefers-reduced-motion: reduce)");
  const reducedMotion =
    options.reducedMotion === undefined || options.reducedMotion === "auto"
      ? query.matches
      : options.reducedMotion;

  // ── View, controller, accessibility ──────────────────────────────────────
  let controller: GameController | null = null;
  // Assigned once the view exists; user gestures unlock audio through it.
  let viewRef: GameView | null = null;
  const onSpin = (): void => {
    viewRef?.unlockAudio();
    void controller?.spin();
  };
  const onAutoplay = (): void => {
    if (controller === null) return;
    viewRef?.unlockAudio();
    if (controller.snapshot.autoplay?.active === true) controller.stopAutoplay();
    else void controller.startAutoplay(AUTOPLAY_COUNT);
  };
  const refreshControls = (): void => {
    if (controller !== null && viewRef !== null)
      a11y.update(controlsState(controller.snapshot, viewSettings()));
  };
  const viewSettings = () => ({
    turbo: viewRef?.isTurbo ?? false,
    muted: viewRef?.muted ?? false,
    reducedMotion,
  });
  const onTurbo = (): void => {
    if (viewRef === null || reducedMotion) return;
    viewRef.setTurbo(!viewRef.isTurbo);
    refreshControls();
  };
  const onMute = (): void => {
    if (viewRef === null) return;
    viewRef.setMuted(!viewRef.muted);
    refreshControls();
  };
  const onBet = (direction: -1 | 1): void => {
    if (controller === null) return;
    const snap = controller.snapshot;
    const values = snap.config?.config.stake.coinValues ?? [];
    const next = stepCoinValue(values, snap.coinValue ?? values[0] ?? 0, direction);
    if (next !== null) controller.setCoinValue(next);
  };

  let view: GameView;
  try {
    view = await GameView.create({
      container: stage,
      reducedMotion,
      muted: options.muted ?? false,
      mascot: options.mascot ?? "rive",
      onSpin,
      onBet,
      onAutoplay,
      onTurbo,
      onMute,
      onAnnounce: (text) => {
        a11y.announce(text);
      },
      measureDrawCalls: mode === "educational",
    });
  } catch (error) {
    runAll(cleanups);
    throw error;
  }
  cleanups.push(() => {
    view.destroy();
  });
  viewRef = view;
  if (options.turbo === true && !reducedMotion) view.setTurbo(true);

  const a11y = new AccessibilityLayer(doc, {
    onSpin,
    onBet,
    onRefill: () => void controller?.refill(),
    onRetry: () => void controller?.retry(),
    onAutoplay,
    onTurbo,
    onMute,
  });
  game.appendChild(a11y.root);

  controller = new GameController({ client, presenter: view, tokens: tokenStore(win, namespace) });
  const active = controller;
  cleanups.unshift(() => {
    active.destroy();
  });

  let lastRoundId: string | null = null;
  let autoplayWasActive = false;
  active.snapshots.subscribe((snapshot) => {
    view.update(snapshot);
    a11y.update(controlsState(snapshot, viewSettings()));
    const auto = snapshot.autoplay;
    if (autoplayWasActive && auto !== null && !auto.active && auto.stopReason !== null) {
      a11y.announce(AUTOPLAY_STOP_TEXT[auto.stopReason]);
    }
    autoplayWasActive = auto?.active === true;
    emit("state", snapshot);
    if (snapshot.state === "ERROR" && snapshot.lastError !== null)
      emit("error", snapshot.lastError);
    const round = snapshot.round;
    if (round?.state === "CLOSED" && round.id !== lastRoundId) {
      lastRoundId = round.id;
      emit("round", round);
    }
  });
  active.machine.transitions.subscribe((transition) => {
    emit("trace", { source: "client", at: Date.now(), transition });
  });
  transport.diagnostics.subscribe((diagnostic) => {
    emit("trace", { source: "transport", at: Date.now(), diagnostic });
  });
  transport.events.subscribe((event) => {
    emit("trace", { source: "service", at: Date.now(), event });
    if (event.type === "config.activated") active.configActivated(event.summary.hash);
  });

  // ── Keyboard: Space / Enter spins when focus is inside the game ──────────
  const onKey = (event: KeyboardEvent): void => {
    const target = event.composedPath()[0];
    if (target instanceof HTMLButtonElement) return; // buttons handle their own keys
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      onSpin();
    }
  };
  game.tabIndex = 0;
  game.setAttribute("aria-label", "Lucky Garage slot game. Press Space to spin.");
  game.addEventListener("keydown", onKey);
  cleanups.push(() => {
    game.removeEventListener("keydown", onKey);
  });

  // ── Hidden page: autoplay never continues unseen ─────────────────────────
  const onVisibility = (): void => {
    if (doc.visibilityState === "hidden") active.stopAutoplay("paused");
  };
  doc.addEventListener("visibilitychange", onVisibility);
  cleanups.push(() => {
    doc.removeEventListener("visibilitychange", onVisibility);
  });

  // ── Resize ───────────────────────────────────────────────────────────────
  const observer = new ResizeObserver(() => {
    view.resize(stage.clientWidth, stage.clientHeight);
  });
  observer.observe(stage);
  cleanups.push(() => {
    observer.disconnect();
  });
  view.resize(stage.clientWidth, stage.clientHeight);

  await active.start();
  emit("ready", { snapshot: active.snapshot });

  let destroyed = false;
  return {
    mode,
    service: mode === "educational" ? client : null,
    debug:
      duplicator === null
        ? null
        : {
            requestTimeoutMs: REQUEST_TIMEOUT_MS,
            duplicateNextRequest: (types = ["round.play", "round.freeSpin", "wallet.refill"]) => {
              duplicator.arm(types);
            },
            renderStats: () => view.renderStats(),
            captureFrame: () => view.captureFrame(),
          },
    get muted() {
      return view.muted;
    },
    get turbo() {
      return view.isTurbo;
    },
    get snapshot() {
      return active.snapshot;
    },
    pause: () => {
      active.stopAutoplay("paused");
      view.pause();
    },
    resume: () => {
      view.resume();
    },
    setMuted: (value) => {
      view.setMuted(value);
      refreshControls();
    },
    setTurbo: (on) => {
      if (reducedMotion) return;
      view.setTurbo(on);
      refreshControls();
    },
    startAutoplay: (count) => active.startAutoplay(count),
    stopAutoplay: () => {
      active.stopAutoplay();
    },
    spin: () => active.spin(),
    on(event, listener) {
      let set = listeners.get(event);
      if (set === undefined) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener);
      if (event === "trace") {
        for (const entry of traceBuffer) (listener as (value: TraceEntry) => void)(entry);
      }
      return () => {
        set.delete(listener);
      };
    },
    destroy() {
      if (destroyed) return Promise.resolve();
      destroyed = true;
      listeners.clear();
      runAll(cleanups);
      return Promise.resolve();
    },
  };
}

function runAll(cleanups: (() => void)[]): void {
  for (const cleanup of cleanups.splice(0)) {
    try {
      cleanup();
    } catch {
      // Keep tearing down the rest.
    }
  }
}

function waitForReady(worker: Worker, init: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.removeEventListener("message", onMessage);
      reject(new Error("The game service did not start in time"));
    }, READY_TIMEOUT_MS);
    const onMessage = (event: MessageEvent): void => {
      const data = event.data as { kind?: unknown } | null;
      if (data?.kind !== "ready") return;
      clearTimeout(timer);
      worker.removeEventListener("message", onMessage);
      resolve();
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener(
      "error",
      (event) => {
        clearTimeout(timer);
        reject(new Error(`The game service failed to start: ${event.message}`));
      },
      { once: true },
    );
    worker.postMessage(init);
  });
}

/** Resume token in localStorage, namespaced; falls back to memory if storage is unavailable. */
export function tokenStore(win: { localStorage?: Storage }, namespace: string): TokenStore {
  const key = `lucky-garage:${namespace}:resume`;
  const fallback = memoryTokenStore();
  return {
    load: () => {
      try {
        return win.localStorage?.getItem(key) ?? fallback.load();
      } catch {
        return fallback.load();
      }
    },
    save: (token) => {
      fallback.save(token);
      try {
        win.localStorage?.setItem(key, token);
      } catch {
        // Private mode or storage disabled: the session lasts for this page only.
      }
    },
  };
}
