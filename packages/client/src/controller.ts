import { ServiceError } from "@lucky-garage/domain";
import type {
  ConfigSnapshot,
  Minor,
  RoundView,
  ServiceErrorCode,
  SessionView,
  SpinRecord,
} from "@lucky-garage/domain";
import { EventChannel } from "./events.js";
import { PresentationMachine } from "./presentation-machine.js";
import type { PresentationState } from "./presentation-machine.js";
import type { ServiceClient } from "./service-client.js";

/**
 * Headless game controller: drives the presentation state machine from player
 * input and service responses, and delegates all visuals to a `Presenter`.
 * The renderer (M4+) implements `Presenter`; tests use a scripted one.
 *
 * Flow of a round:
 *   IDLE ─spin→ REQUESTING ─result→ PRESENTING(base spin)
 *     ├─ no feature: ─presented→ AWAITING_ACK ─acked→ IDLE
 *     └─ feature: ─featureTriggered→ FEATURE_INTRO ─introDone→ FEATURE_REQUESTING
 *          ⟲ (result→ FEATURE_PRESENTING ─presented→ FEATURE_REQUESTING)
 *          last spin: ─featureEnded→ FEATURE_OUTRO ─outroDone→ AWAITING_ACK ─acked→ IDLE
 *
 * Recovery: on start (or retry after an error) the session is reopened; if the
 * service reports an open round it is resumed from its authoritative state.
 */

export interface Presenter {
  loadAssets(): Promise<void>;
  /** Shows one spin's result (reels stop on `spin.window`, then wins). */
  presentSpin(spin: SpinRecord, round: RoundView): Promise<void>;
  presentFeatureIntro(round: RoundView, resumed: boolean): Promise<void>;
  presentFeatureOutro(round: RoundView): Promise<void>;
  /** Called with the final settled round before acknowledgement. */
  presentRoundEnd(round: RoundView): Promise<void>;
}

/** Upper bound of one autoplay run (product specification: bounded autoplay, max 50). */
export const MAX_AUTOPLAY = 50;

/**
 * Why an autoplay run ended. Autoplay stops on its own when a feature was
 * played, when a bet was rejected (e.g. insufficient funds), on any error,
 * and when the game is paused (hidden page); it never restarts by itself.
 */
export type AutoplayStopReason =
  "completed" | "player" | "feature" | "rejected" | "error" | "paused" | "config";

export interface AutoplayState {
  readonly total: number;
  readonly played: number;
  readonly active: boolean;
  readonly stopReason: AutoplayStopReason | null;
}

/** Persists the session resume token between page loads. */
export interface TokenStore {
  load(): string | null;
  save(token: string): void;
}

export const memoryTokenStore = (): TokenStore => {
  let token: string | null = null;
  return {
    load: () => token,
    save: (t) => {
      token = t;
    },
  };
};

export interface ControllerSnapshot {
  readonly state: PresentationState;
  readonly session: SessionView | null;
  readonly config: ConfigSnapshot | null;
  /** Balance as last reported by the service. */
  readonly balance: Minor | null;
  readonly coinValue: number | null;
  readonly round: RoundView | null;
  readonly lastError: { readonly code: ServiceErrorCode; readonly message: string } | null;
  /** The current or last autoplay run; null if none was started. */
  readonly autoplay: AutoplayState | null;
}

/** Errors after which the player can simply try again from IDLE. */
const REJECTION_CODES: ReadonlySet<ServiceErrorCode> = new Set([
  "INSUFFICIENT_FUNDS",
  "INVALID_STAKE",
  "WALLET_UNAVAILABLE",
  "REFILL_NOT_ALLOWED",
]);

export interface GameControllerOptions {
  readonly client: ServiceClient;
  readonly presenter: Presenter;
  readonly tokens?: TokenStore;
  readonly now?: () => number;
  /** Pause between autoplay rounds (ms). */
  readonly autoplayDelayMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
}

export class GameController {
  readonly machine: PresentationMachine;
  readonly snapshots = new EventChannel<ControllerSnapshot>();
  private readonly client: ServiceClient;
  private readonly presenter: Presenter;
  private readonly tokens: TokenStore;
  private session: SessionView | null = null;
  private config: ConfigSnapshot | null = null;
  private balance: Minor | null = null;
  private coinValue: number | null = null;
  private round: RoundView | null = null;
  private lastError: ControllerSnapshot["lastError"] = null;
  private autoplay: AutoplayState | null = null;
  private readonly autoplayDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private destroyed = false;
  /** A configuration that became active while a round was in progress. */
  private pendingConfigHash: string | null = null;

  constructor(options: GameControllerOptions) {
    this.client = options.client;
    this.presenter = options.presenter;
    this.tokens = options.tokens ?? memoryTokenStore();
    this.machine = new PresentationMachine(options.now);
    this.autoplayDelayMs = options.autoplayDelayMs ?? 400;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.machine.transitions.subscribe(() => {
      this.publish();
    });
  }

  get snapshot(): ControllerSnapshot {
    return {
      state: this.machine.state,
      session: this.session,
      config: this.config,
      balance: this.balance,
      coinValue: this.coinValue,
      round: this.round,
      lastError: this.lastError,
      autoplay: this.autoplay,
    };
  }

  /** Boot: load assets, connect, recover any open round. */
  async start(): Promise<void> {
    this.machine.send("load");
    try {
      await this.presenter.loadAssets();
    } catch (error) {
      this.fail(error, "fatal");
      return;
    }
    this.machine.send("assetsLoaded");
    await this.connect();
  }

  /** Retries after a recoverable error: reconnects and resumes the open round, if any. */
  async retry(): Promise<boolean> {
    if (!this.machine.can("retry")) return false;
    this.machine.send("retry");
    await this.connect();
    return true;
  }

  setCoinValue(coinValue: number): boolean {
    if (this.machine.state !== "IDLE" || this.config === null) return false;
    if (!this.config.config.stake.coinValues.includes(coinValue)) return false;
    this.coinValue = coinValue;
    this.publish();
    return true;
  }

  /**
   * Player spin input. Accepted only in IDLE; returns false (and does nothing)
   * otherwise, so repeated clicks or key presses cannot start a second round.
   */
  async spin(): Promise<boolean> {
    if (this.autoplay?.active === true) return false;
    return this.playRound();
  }

  /**
   * Starts autoplay for `count` rounds (1…MAX_AUTOPLAY) from IDLE. Resolves
   * with the stop reason when the run ends, or null if it was not started.
   * Each round is an ordinary round: same service call, same presentation.
   */
  async startAutoplay(count: number): Promise<AutoplayStopReason | null> {
    if (!Number.isInteger(count) || count < 1 || count > MAX_AUTOPLAY) return null;
    if (this.autoplay?.active === true || !this.machine.can("spin") || this.session === null)
      return null;
    this.autoplay = { total: count, played: 0, active: true, stopReason: null };
    this.publish();
    // A method, so reads after an `await` are not narrowed by the compiler.
    const run = (): AutoplayState =>
      this.autoplay ?? { total: count, played: 0, active: false, stopReason: "error" };
    for (;;) {
      const before = run();
      if (!before.active) break;
      if (before.played >= before.total) {
        this.stopAutoplay("completed");
        break;
      }
      this.autoplay = { ...before, played: before.played + 1 };
      this.publish();
      const accepted = await this.playRound();
      if (this.isGone()) break;
      if (!accepted || this.machine.state !== "IDLE") {
        this.stopAutoplay("error");
        break;
      }
      if (this.lastError !== null) {
        this.stopAutoplay("rejected");
        break;
      }
      if (this.round !== null && this.round.feature !== null) {
        this.stopAutoplay("feature");
        break;
      }
      const after = run();
      if (after.active && after.played < after.total) await this.sleep(this.autoplayDelayMs);
    }
    return run().stopReason;
  }

  /** Ends autoplay; a round in progress still finishes normally. */
  stopAutoplay(reason: AutoplayStopReason = "player"): void {
    if (this.autoplay?.active !== true) return;
    this.autoplay = { ...this.autoplay, active: false, stopReason: reason };
    this.publish();
  }

  /**
   * The service reports that another configuration became active (studio).
   * Autoplay stops, so a run never continues under different rules. When
   * idle the new configuration is adopted at once; otherwise before the next
   * round. A round in progress keeps the configuration it was decided with.
   */
  configActivated(hash: string): void {
    this.stopAutoplay("config");
    if (this.config?.summary.hash === hash) return;
    this.pendingConfigHash = hash;
    if (this.machine.state === "IDLE") void this.adoptConfig(hash);
  }

  /** Loads and adopts a configuration version by hash; false if it could not be loaded. */
  private async adoptConfig(hash: string): Promise<boolean> {
    if (this.config?.summary.hash === hash) {
      if (this.pendingConfigHash === hash) this.pendingConfigHash = null;
      return true;
    }
    let snapshot: ConfigSnapshot;
    try {
      snapshot = await this.client.configGet(hash);
    } catch {
      return false;
    }
    if (this.isGone()) return false;
    this.config = snapshot;
    if (this.pendingConfigHash === hash) this.pendingConfigHash = null;
    const values = snapshot.config.stake.coinValues;
    if (this.coinValue === null || !values.includes(this.coinValue)) {
      this.coinValue = snapshot.config.stake.defaultCoinValue;
    }
    this.publish();
    return true;
  }

  private async playRound(): Promise<boolean> {
    if (!this.machine.can("spin") || this.session === null || this.coinValue === null) {
      return false;
    }
    if (this.pendingConfigHash !== null) {
      await this.adoptConfig(this.pendingConfigHash);
      // adoptConfig keeps coinValue set (falls back to the new default).
      if (this.isGone() || !this.machine.can("spin")) return false;
    }
    this.lastError = null;
    this.machine.send("spin");
    let round: RoundView;
    try {
      const result = await this.client.play(this.session.id, this.coinValue);
      round = result.round;
      this.balance = result.balance;
    } catch (error) {
      if (error instanceof ServiceError && REJECTION_CODES.has(error.code)) {
        this.lastError = { code: error.code, message: error.message };
        this.machine.send("requestFailed");
        return true;
      }
      this.fail(error, "recoverable");
      return true;
    }
    // The service decides with the configuration active at that moment; the
    // presentation must use the same one (strips, paytable) to show it.
    if (
      round.configHash !== this.config?.summary.hash &&
      !(await this.adoptConfig(round.configHash))
    ) {
      this.fail(
        new ServiceError("CONFIG_NOT_FOUND", `Cannot load configuration ${round.configHash}`),
        "recoverable",
      );
      return true;
    }
    this.round = round;
    this.machine.send("result");
    await this.runRound(round, false);
    return true;
  }

  /** Requests a refill when the balance cannot cover the minimum bet. */
  async refill(): Promise<boolean> {
    if (this.machine.state !== "IDLE" || this.session === null) return false;
    try {
      const result = await this.client.refill(this.session.id);
      this.balance = result.balance;
      this.lastError = null;
      this.publish();
      return true;
    } catch (error) {
      if (error instanceof ServiceError) {
        this.lastError = { code: error.code, message: error.message };
        this.publish();
      }
      return false;
    }
  }

  destroy(): void {
    this.stopAutoplay("player");
    this.destroyed = true;
    this.snapshots.clear();
    this.machine.transitions.clear();
  }

  // ── Internals ────────────────────────────────────────────────────────────

  /** A method, so checks after an `await` are not narrowed away by the compiler. */
  private isGone(): boolean {
    return this.destroyed;
  }

  private async connect(): Promise<void> {
    let opened;
    try {
      opened = await this.client.openSession(this.tokens.load() ?? undefined);
    } catch (error) {
      this.fail(error, "recoverable");
      return;
    }
    this.session = opened.session;
    this.config = opened.config;
    this.balance = opened.session.balance;
    const values = opened.config.config.stake.coinValues;
    this.coinValue =
      this.coinValue !== null && values.includes(this.coinValue)
        ? this.coinValue
        : opened.config.config.stake.defaultCoinValue;
    this.tokens.save(opened.session.resumeToken);

    const open = opened.openRound;
    if (open === null) {
      this.round = null;
      this.machine.send("connected");
      return;
    }
    this.round = open;
    this.machine.send("recover");
    if (open.state === "FEATURE_ACTIVE") {
      this.machine.send("resumeFeature");
      await this.runFeature(open, true);
    } else if (open.state === "SETTLED") {
      this.machine.send("resumeSettled");
      await this.runRound(open, true);
    } else {
      this.fail(
        new ServiceError("ROUND_STATE", `Cannot resume a round in state ${open.state}`),
        "fatal",
      );
    }
  }

  /** In PRESENTING: shows the base spin and continues into the feature or to acknowledgement. */
  private async runRound(round: RoundView, resumed: boolean): Promise<void> {
    const base = round.spins[0];
    if (base === undefined) {
      this.fail(new ServiceError("INTERNAL", "Round has no base spin"), "fatal");
      return;
    }
    if (resumed && round.feature !== null) {
      // A settled feature round: show its final spin and the outro, not the whole feature again.
      await this.present(() => this.presenter.presentSpin(round.spins.at(-1) ?? base, round));
      if (this.isGone()) return;
      this.machine.send("featureTriggered");
      this.machine.send("introDone");
      this.machine.send("result");
      this.machine.send("featureEnded");
      await this.present(() => this.presenter.presentFeatureOutro(round));
      this.machine.send("outroDone");
      await this.acknowledge(round);
      return;
    }
    await this.present(() => this.presenter.presentSpin(base, round));
    if (this.isGone()) return;
    if (round.state === "FEATURE_ACTIVE") {
      this.machine.send("featureTriggered");
      await this.runFeature(round, false);
      return;
    }
    this.machine.send("presented");
    await this.acknowledge(round);
  }

  /** From FEATURE_INTRO: plays free spins until the service settles the round. */
  private async runFeature(initial: RoundView, resumed: boolean): Promise<void> {
    let round = initial;
    await this.present(() => this.presenter.presentFeatureIntro(round, resumed));
    if (this.isGone()) return;
    this.machine.send("introDone");
    const session = this.session;
    if (session === null) return;
    while (round.state === "FEATURE_ACTIVE") {
      try {
        const result = await this.client.freeSpin(session.id, round.id);
        round = result.round;
        this.balance = result.balance;
      } catch (error) {
        // The round stays FEATURE_ACTIVE on the service; retry() resumes it.
        this.fail(error, "recoverable");
        return;
      }
      this.round = round;
      this.machine.send("result");
      const spin = round.spins.at(-1);
      if (spin !== undefined) await this.present(() => this.presenter.presentSpin(spin, round));
      if (this.isGone()) return;
      this.machine.send(round.state === "FEATURE_ACTIVE" ? "presented" : "featureEnded");
    }
    await this.present(() => this.presenter.presentFeatureOutro(round));
    this.machine.send("outroDone");
    await this.acknowledge(round);
  }

  /** In AWAITING_ACK: final presentation, then tells the service the round was shown. */
  private async acknowledge(round: RoundView): Promise<void> {
    await this.present(() => this.presenter.presentRoundEnd(round));
    if (this.isGone() || this.session === null) return;
    try {
      const result = await this.client.complete(this.session.id, round.id);
      this.round = result.round;
      this.balance = result.balance;
    } catch (error) {
      this.fail(error, "recoverable");
      return;
    }
    this.machine.send("acked");
  }

  private async present(step: () => Promise<void>): Promise<void> {
    try {
      await step();
    } catch {
      // Presentation failures never change the outcome; the round continues.
    }
  }

  private fail(error: unknown, kind: "recoverable" | "fatal"): void {
    this.stopAutoplay("error");
    const serviceError =
      error instanceof ServiceError ? error : new ServiceError("INTERNAL", String(error));
    this.lastError = { code: serviceError.code, message: serviceError.message };
    if (this.machine.can("fail")) this.machine.send("fail", kind);
  }

  private publish(): void {
    if (!this.isGone()) this.snapshots.emit(this.snapshot);
  }
}

/** States in which the round's result is still being revealed. */
const REVEALING: ReadonlySet<ControllerSnapshot["state"]> = new Set([
  "REQUESTING",
  "RECOVERING",
  "PRESENTING",
  "FEATURE_INTRO",
  "FEATURE_REQUESTING",
  "FEATURE_PRESENTING",
  "FEATURE_OUTRO",
]);

/**
 * Balance to display. The service credits a win when the round settles,
 * which can be before the reels have stopped on screen. Showing that balance
 * immediately would reveal the result early, so while the result is being
 * revealed the settled win is held back; it appears with the round-end
 * presentation (AWAITING_ACK). The authoritative balance is unchanged.
 */
export function displayBalance(snapshot: ControllerSnapshot): Minor | null {
  const { balance, round, state } = snapshot;
  if (balance === null || round === null || !REVEALING.has(state)) return balance;
  return round.state === "SETTLED" ? ((balance - round.win) as Minor) : balance;
}
