import {
  PROTOCOL_VERSION,
  RequestEnvelopeSchema,
  ServiceError,
  ServiceRequestSchema,
} from "@lucky-garage/domain";
import type {
  EventEnvelope,
  RequestType,
  ResponseEnvelope,
  ServerMessage,
  ServiceErrorData,
} from "@lucky-garage/domain";
import type { Clock } from "./deps.js";
import { systemClock } from "./deps.js";
import type { GameService } from "./service.js";

/**
 * Message boundary of the service. Validates envelopes and request bodies,
 * applies transport-level faults (drop, duplicate, delay) and publishes
 * service events. The host is the only place where those faults exist: the
 * service logic is identical with or without them.
 */

export interface HostOptions {
  /** Debug requests are refused unless true (false in embedded demo mode). */
  readonly allowDebug: boolean;
  readonly clock?: Clock;
  readonly sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export class ServiceHost {
  private readonly clock: Clock;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    readonly service: GameService,
    private readonly options: HostOptions,
  ) {
    this.clock = options.clock ?? systemClock;
    this.sleep = options.sleep ?? realSleep;
  }

  /**
   * Handles one raw incoming message and delivers zero or more responses via
   * `send` (zero when a drop fault applies, two when a duplicate applies).
   */
  async receive(raw: unknown, send: (message: ServerMessage) => void): Promise<void> {
    const started = this.clock.now();
    const envelope = RequestEnvelopeSchema.safeParse(raw);
    if (!envelope.success) return; // Not a request envelope: nothing to correlate a reply with.
    const { reqId } = envelope.data;
    let requestType: RequestType | "unknown" = "unknown";
    let response: ResponseEnvelope;
    let replayed = false;

    if (envelope.data.protocol !== PROTOCOL_VERSION) {
      response = failure(
        reqId,
        new ServiceError(
          "PROTOCOL_MISMATCH",
          `Protocol ${envelope.data.protocol} is not supported (service speaks ${PROTOCOL_VERSION})`,
        ).toData(),
      );
    } else {
      const body = ServiceRequestSchema.safeParse(envelope.data.body);
      if (!body.success) {
        response = failure(
          reqId,
          new ServiceError(
            "INVALID_REQUEST",
            body.error.issues
              .map((i) => `${i.path.join(".") || "(body)"}: ${i.message}`)
              .join("; "),
          ).toData(),
        );
      } else if (body.data.type.startsWith("debug.") && !this.options.allowDebug) {
        requestType = body.data.type;
        response = failure(
          reqId,
          new ServiceError("DEBUG_DISABLED", "Debug requests are disabled").toData(),
        );
      } else {
        requestType = body.data.type;
        const result = await this.service.handle(body.data);
        replayed = result.replayed;
        response = result.outcome.ok
          ? {
              protocol: PROTOCOL_VERSION,
              kind: "response",
              reqId,
              ok: true,
              body: result.outcome.body,
            }
          : failure(reqId, result.outcome.error);
      }
    }

    this.emitHandled(send, {
      reqId,
      requestType,
      ok: response.ok,
      ...(response.ok ? {} : { code: response.error.code }),
      durationMs: this.clock.now() - started,
      replayed,
    });

    // Transport faults never apply to the fault-control requests themselves.
    const faultable = !requestType.startsWith("debug.");
    const faults = this.service.faults;
    if (faultable && faults.consume("drop-response") !== null) return;
    const delay = faultable ? faults.consume("delay-response") : null;
    if (delay !== null) await this.sleep(delay.delayMs);
    send(response);
    if (faultable && faults.consume("duplicate-response") !== null) send(response);
  }

  private emitHandled(
    send: (message: ServerMessage) => void,
    event: Omit<Extract<EventEnvelope["event"], { type: "request.handled" }>, "type">,
  ): void {
    send({
      protocol: PROTOCOL_VERSION,
      kind: "event",
      event: { type: "request.handled", ...event },
    });
  }
}

function failure(reqId: string, error: ServiceErrorData): ResponseEnvelope {
  return { protocol: PROTOCOL_VERSION, kind: "response", reqId, ok: false, error };
}

/** The subset of `MessagePort`, `Worker` and `DedicatedWorkerGlobalScope` the host needs. */
export interface PortLike {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  start?: () => void;
}

/**
 * Serves a host on a message port: requests in, responses and service events
 * out. Returns a function that stops serving.
 */
export function serveOnPort(host: ServiceHost, port: PortLike): () => void {
  const send = (message: ServerMessage): void => {
    port.postMessage(message);
  };
  const onMessage = (event: MessageEvent): void => {
    void host.receive(event.data, send);
  };
  const unsubscribe = host.service.onEvent((event) => {
    send({ protocol: PROTOCOL_VERSION, kind: "event", event });
  });
  port.addEventListener("message", onMessage);
  port.start?.();
  return () => {
    port.removeEventListener("message", onMessage);
    unsubscribe();
  };
}
