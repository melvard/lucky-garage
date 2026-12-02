import { EventChannel } from "./events.js";

/**
 * Client presentation state machine (docs/STATE_MACHINES.md §2).
 *
 * It describes only what the player sees and which input is accepted. It
 * never decides an outcome: every result it presents comes from the service.
 * Spin input is accepted only in IDLE.
 */
export const PRESENTATION_STATES = [
  "BOOT",
  "LOADING_ASSETS",
  "CONNECTING",
  "RECOVERING",
  "IDLE",
  "REQUESTING",
  "PRESENTING",
  "FEATURE_INTRO",
  "FEATURE_REQUESTING",
  "FEATURE_PRESENTING",
  "FEATURE_OUTRO",
  "AWAITING_ACK",
  "ERROR",
] as const;
export type PresentationState = (typeof PRESENTATION_STATES)[number];

export const PRESENTATION_EVENTS = [
  "load",
  "assetsLoaded",
  "connected",
  "recover",
  "resumeSettled",
  "resumeFeature",
  "spin",
  "result",
  "requestFailed",
  "presented",
  "featureTriggered",
  "introDone",
  "featureEnded",
  "outroDone",
  "acked",
  "fail",
  "retry",
] as const;
export type PresentationEvent = (typeof PRESENTATION_EVENTS)[number];

export type ErrorKind = "recoverable" | "fatal";

type Table = Readonly<
  Record<PresentationState, Partial<Readonly<Record<PresentationEvent, PresentationState>>>>
>;

/** `fail` is accepted from every non-ERROR state and handled separately. */
export const PRESENTATION_TRANSITIONS: Table = {
  BOOT: { load: "LOADING_ASSETS" },
  LOADING_ASSETS: { assetsLoaded: "CONNECTING" },
  CONNECTING: { connected: "IDLE", recover: "RECOVERING" },
  RECOVERING: { resumeSettled: "PRESENTING", resumeFeature: "FEATURE_INTRO" },
  IDLE: { spin: "REQUESTING" },
  REQUESTING: { result: "PRESENTING", requestFailed: "IDLE" },
  PRESENTING: { presented: "AWAITING_ACK", featureTriggered: "FEATURE_INTRO" },
  FEATURE_INTRO: { introDone: "FEATURE_REQUESTING" },
  FEATURE_REQUESTING: { result: "FEATURE_PRESENTING" },
  FEATURE_PRESENTING: { presented: "FEATURE_REQUESTING", featureEnded: "FEATURE_OUTRO" },
  FEATURE_OUTRO: { outroDone: "AWAITING_ACK" },
  AWAITING_ACK: { acked: "IDLE" },
  ERROR: { retry: "CONNECTING" },
};

export interface PresentationTransition {
  readonly from: PresentationState;
  readonly to: PresentationState;
  readonly event: PresentationEvent;
  readonly at: number;
  readonly errorKind?: ErrorKind;
}

export class InvalidPresentationTransition extends Error {
  override readonly name = "InvalidPresentationTransition";
  constructor(
    readonly from: PresentationState,
    readonly event: PresentationEvent,
  ) {
    super(`Presentation event "${event}" is not allowed in state ${from}`);
  }
}

export function nextPresentationState(
  from: PresentationState,
  event: PresentationEvent,
): PresentationState {
  if (event === "fail" && from !== "ERROR") return "ERROR";
  const to = PRESENTATION_TRANSITIONS[from][event];
  if (to === undefined) throw new InvalidPresentationTransition(from, event);
  return to;
}

export class PresentationMachine {
  private current: PresentationState = "BOOT";
  private kind: ErrorKind | null = null;
  private readonly log: PresentationTransition[] = [];
  readonly transitions = new EventChannel<PresentationTransition>();

  constructor(
    private readonly now: () => number = () => Date.now(),
    /** Transitions kept in memory for the inspector. */
    private readonly historyLimit = 200,
  ) {}

  get state(): PresentationState {
    return this.current;
  }

  /** Set while in ERROR. A fatal error accepts no `retry`. */
  get errorKind(): ErrorKind | null {
    return this.kind;
  }

  get history(): readonly PresentationTransition[] {
    return this.log;
  }

  can(event: PresentationEvent): boolean {
    if (event === "fail") return this.current !== "ERROR";
    if (event === "retry" && this.kind === "fatal") return false;
    return PRESENTATION_TRANSITIONS[this.current][event] !== undefined;
  }

  send(event: PresentationEvent, errorKind?: ErrorKind): PresentationState {
    if (event === "retry" && this.kind === "fatal") {
      throw new InvalidPresentationTransition(this.current, event);
    }
    const from = this.current;
    const to = nextPresentationState(from, event);
    this.current = to;
    this.kind = to === "ERROR" ? (errorKind ?? "recoverable") : null;
    const transition: PresentationTransition = {
      from,
      to,
      event,
      at: this.now(),
      ...(to === "ERROR" ? { errorKind: this.kind ?? "recoverable" } : {}),
    };
    this.log.push(transition);
    if (this.log.length > this.historyLimit) this.log.shift();
    this.transitions.emit(transition);
    return to;
  }
}
