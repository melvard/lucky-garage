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
}
