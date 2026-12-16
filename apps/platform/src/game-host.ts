import { createGame } from "@lucky-garage/embed";
import type { FrameCapture, GameHandle, RenderStats, TraceEntry } from "@lucky-garage/embed";
import type { InspectorService, InspectorTarget } from "@lucky-garage/tools";

type ControllerSnapshot = GameHandle["snapshot"];
type ServiceClient = NonNullable<GameHandle["service"]>;

/** Everything the platform's tools call on the service. */
export type PlatformService = InspectorService & Pick<ServiceClient, "configActivate">;

/**
 * Owns the platform's game and can restart it (destroy and create again on
 * the same storage namespace), which is what a page refresh does to the game,
 * its client and its service worker. Tools hold this host, not the handle, so
 * their service access and subscriptions survive a restart.
 */
export class GameHost implements InspectorTarget {
  private game: GameHandle;
  private readonly stateListeners = new Set<(s: ControllerSnapshot) => void>();
  private readonly traceListeners = new Set<(e: TraceEntry) => void>();
  private unbind: (() => void)[] = [];
  private restarting: Promise<void> | null = null;
  readonly service: PlatformService;

  private constructor(
    game: GameHandle,
    private readonly container: HTMLElement,
  ) {
    this.game = game;
    this.bind(game);
    const svc = (): ServiceClient => {
      if (this.game.service === null)
        throw new Error("The platform needs the game in educational mode");
      return this.game.service;
    };
    this.service = {
      ledger: (sessionId, limit) => svc().ledger(sessionId, limit),
      history: (sessionId, limit) => svc().history(sessionId, limit),
      configList: () => svc().configList(),
      configGet: (hash) => svc().configGet(hash),
      configSave: (config) => svc().configSave(config),
      configActivate: (hash) => svc().configActivate(hash),
      injectFault: (fault) => svc().injectFault(fault),
      clearFaults: () => svc().clearFaults(),
      voidRound: (sessionId, roundId) => svc().voidRound(sessionId, roundId),
    };
  }

  static async create(container: HTMLElement): Promise<GameHost> {
    return new GameHost(await GameHost.start(container), container);
  }

  private static start(container: HTMLElement): Promise<GameHandle> {
    // `?muted` starts with sound off (the portfolio's embedded preview uses it).
    const muted = new URLSearchParams(location.search).has("muted");
    return createGame({ container, mode: "educational", storageNamespace: "platform", muted });
  }

  private bind(game: GameHandle): void {
    this.unbind = [
      game.on("state", (s) => {
        for (const l of this.stateListeners) l(s);
      }),
      game.on("trace", (e) => {
        for (const l of this.traceListeners) l(e);
      }),
    ];
  }

  get handle(): GameHandle {
    return this.game;
  }

  get snapshot(): ControllerSnapshot {
    return this.game.snapshot;
  }

  get requestTimeoutMs(): number {
    return this.game.debug?.requestTimeoutMs ?? 5000;
  }

  onState(listener: (s: ControllerSnapshot) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  onTrace(listener: (e: TraceEntry) => void): () => void {
    this.traceListeners.add(listener);
    return () => {
      this.traceListeners.delete(listener);
    };
  }

  spin(): Promise<boolean> {
    return this.game.spin();
  }

  /**
   * Testing aid: arms a forced scatter in the service, then spins. The round
   * is an ordinary spin whose seed was picked to trigger free spins; it is
   * marked `forced: "scatter"` in its record. Resolves false if no spin
   * started (the game was busy).
   */
  async tryScatter(): Promise<boolean> {
    if (this.game.service === null)
      throw new Error("The platform needs the game in educational mode");
    // Arm only when a spin can start, so a forced scatter never waits for a later spin.
    if (this.game.snapshot.state !== "IDLE") return false;
    await this.game.service.forceScatter();
    return this.game.spin();
  }

  renderStats(): RenderStats | null {
    return this.game.debug?.renderStats() ?? null;
  }

  captureFrame(): FrameCapture | null {
    return this.game.debug?.captureFrame() ?? null;
  }

  duplicateNextRequest(): void {
    this.game.debug?.duplicateNextRequest(["round.play"]);
  }

  restart(): Promise<void> {
    this.restarting ??= (async () => {
      for (const u of this.unbind.splice(0)) u();
      await this.game.destroy();
      this.game = await GameHost.start(this.container);
      this.bind(this.game);
      for (const l of this.stateListeners) l(this.game.snapshot);
    })().finally(() => {
      this.restarting = null;
    });
    return this.restarting;
  }
}
