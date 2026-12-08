import type { ControllerSnapshot, ServiceClient, TraceEntry } from "@lucky-garage/client";

/**
 * What the inspector needs from the running game. The platform implements it
 * over the game handle (and restarts the game for refresh scenarios); tests
 * implement it over a controller and an in-process service.
 */
export type InspectorService = Pick<
  ServiceClient,
  | "ledger"
  | "history"
  | "configList"
  | "configGet"
  | "configSave"
  | "injectFault"
  | "clearFaults"
  | "voidRound"
>;

/**
 * WebGL draw calls per frame, as the game's renderer measures them
 * (ADR-0061). Declared here by shape: tools does not import render.
 */
export interface DrawCallStats {
  readonly backend: "webgl" | "webgpu" | "unknown";
  /** Frames in the measured window. */
  readonly frames: number;
  /** Draw calls per frame over the window, oldest first. */
  readonly history: readonly number[];
  readonly drawCalls: {
    readonly last: number;
    readonly average: number;
    readonly max: number;
  };
}

/** One recorded WebGL call of a captured frame (ADR-0062); see render's `CapturedCall`. */
export interface CapturedCallData {
  readonly index: number;
  readonly kind: "draw" | "clear";
  readonly method: string;
  readonly mode: string | null;
  readonly vertices: number;
  readonly instances: number;
  readonly primitives: number;
  readonly program: number | null;
  readonly textures: readonly number[];
  readonly blend: string;
  /** Null for the screen, else an offscreen framebuffer id. */
  readonly target: number | null;
  readonly masked: boolean;
  readonly reasons: readonly string[];
  readonly changed: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
  readonly snapshot: number;
}

/** A captured frame: its calls and a screen preview after each. */
export interface FrameCaptureData {
  readonly width: number;
  readonly height: number;
  readonly calls: readonly CapturedCallData[];
  readonly snapshots: readonly ImageData[];
  readonly drawCalls: number;
  readonly shaders: number;
  readonly textures: number;
  readonly offscreenTargets: number;
  readonly captureMs: number;
}

export interface InspectorTarget {
  readonly snapshot: ControllerSnapshot;
  readonly service: InspectorService;
  /** The client's request timeout (ms). */
  readonly requestTimeoutMs: number;
  /** Controller snapshots; continues across restarts. */
  onState(listener: (snapshot: ControllerSnapshot) => void): () => void;
  /** Trace entries; replays the current game's buffered start-up entries on subscribe. */
  onTrace(listener: (entry: TraceEntry) => void): () => void;
  /** Spins once if idle; resolves when the round has been presented. */
  spin(): Promise<boolean>;
  /** Sends the next round or refill request twice (client-side fault). */
  duplicateNextRequest(): void;
  /**
   * Tears the game down (view, controller, transport, service worker) and
   * starts it again on the same storage and resume token: a page refresh.
   */
  restart(): Promise<void>;
  /** Draw calls per frame; absent or null when the game does not measure them. */
  renderStats?(): DrawCallStats | null;
  /** Renders and records one frame; absent or null when the game cannot. */
  captureFrame?(): FrameCaptureData | null;
}
