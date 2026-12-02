import { PROTOCOL_VERSION, ServerMessageSchema, ServiceError } from "@lucky-garage/domain";
import type {
  RequestOf,
  RequestType,
  ResponseBody,
  ServiceErrorData,
  ServiceEvent,
} from "@lucky-garage/domain";
import { EventChannel } from "./events.js";

/**
 * Transport to the local service over any message port: a dedicated Worker
 * in the app, a `MessageChannel` port for in-process use and tests.
 *
 * - Correlates responses by `reqId`; each request has a timeout.
 * - A response for an unknown or already settled `reqId` (duplicate or late)
 *   is ignored and reported as a diagnostic, never delivered twice.
 * - `close()` rejects every pending request with `TRANSPORT_CLOSED`.
 */

export interface Transport {
  request<T extends RequestType>(
    body: RequestOf<T>,
    options?: { timeoutMs?: number },
  ): Promise<ResponseBody<T>>;
  readonly events: EventChannel<ServiceEvent>;
  readonly diagnostics: EventChannel<TransportDiagnostic>;
  close(): void;
}

export type TransportDiagnostic =
  | {
      readonly type: "sent";
      readonly reqId: string;
      readonly requestType: RequestType;
      readonly at: number;
      readonly body: unknown;
    }
  | {
      readonly type: "received";
      readonly reqId: string;
      readonly requestType: RequestType;
      readonly at: number;
      readonly ok: boolean;
      readonly body?: unknown;
      readonly error?: ServiceErrorData;
      readonly latencyMs: number;
    }
  | {
      readonly type: "timeout";
      readonly reqId: string;
      readonly requestType: RequestType;
      readonly at: number;
    }
  | {
      readonly type: "ignored";
      readonly reqId: string;
      readonly reason: "duplicate-or-late" | "malformed" | "protocol";
      readonly at: number;
    };

export interface MessagePortLike {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  start?: () => void;
}

export interface PortTransportOptions {
  readonly timeoutMs?: number;
  readonly now?: () => number;
  readonly newRequestId?: () => string;
}

interface Pending {
  readonly requestType: RequestType;
  readonly sentAt: number;
  readonly resolve: (body: unknown) => void;
  readonly reject: (error: ServiceError) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

let counter = 0;
const defaultRequestId = (): string => {
  counter += 1;
  return `req_${counter.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
};

export class PortTransport implements Transport {
  readonly events = new EventChannel<ServiceEvent>();
  readonly diagnostics = new EventChannel<TransportDiagnostic>();
  private readonly pending = new Map<string, Pending>();
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly newRequestId: () => string;
  private closed = false;
  private readonly onMessage = (event: MessageEvent): void => {
    this.receive(event.data);
  };

  constructor(
    private readonly port: MessagePortLike,
    options: PortTransportOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.now = options.now ?? (() => Date.now());
    this.newRequestId = options.newRequestId ?? defaultRequestId;
    port.addEventListener("message", this.onMessage);
    port.start?.();
  }

  request<T extends RequestType>(
    body: RequestOf<T>,
    options: { timeoutMs?: number } = {},
  ): Promise<ResponseBody<T>> {
    if (this.closed) {
      return Promise.reject(new ServiceError("TRANSPORT_CLOSED", "Transport is closed"));
    }
    const reqId = this.newRequestId();
    const requestType = body.type;
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    return new Promise<ResponseBody<T>>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.delete(reqId)) return;
        this.diagnostics.emit({ type: "timeout", reqId, requestType, at: this.now() });
        reject(new ServiceError("TIMEOUT", `No response to ${requestType} within ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(reqId, {
        requestType,
        sentAt: this.now(),
        resolve: resolve as (body: unknown) => void,
        reject,
        timer,
      });
      this.diagnostics.emit({ type: "sent", reqId, requestType, at: this.now(), body });
      this.port.postMessage({ protocol: PROTOCOL_VERSION, kind: "request", reqId, body });
    });
  }

  private receive(data: unknown): void {
    const parsed = ServerMessageSchema.safeParse(data);
    if (!parsed.success) {
      this.diagnostics.emit({ type: "ignored", reqId: "", reason: "malformed", at: this.now() });
      return;
    }
    const message = parsed.data;
    if (message.protocol !== PROTOCOL_VERSION) {
      this.diagnostics.emit({ type: "ignored", reqId: "", reason: "protocol", at: this.now() });
      return;
    }
    if (message.kind === "event") {
      this.events.emit(message.event as unknown as ServiceEvent);
      return;
    }
    if (message.kind === "ready") return;
    const pending = this.pending.get(message.reqId);
    if (pending === undefined) {
      this.diagnostics.emit({
        type: "ignored",
        reqId: message.reqId,
        reason: "duplicate-or-late",
        at: this.now(),
      });
      return;
    }
    this.pending.delete(message.reqId);
    clearTimeout(pending.timer);
    const at = this.now();
    const latencyMs = at - pending.sentAt;
    if (message.ok) {
      const body = (message as { body?: unknown }).body;
      this.diagnostics.emit({
        type: "received",
        reqId: message.reqId,
        requestType: pending.requestType,
        at,
        ok: true,
        body,
        latencyMs,
      });
      pending.resolve(body);
    } else {
      const error = (message as { error?: ServiceErrorData }).error ?? {
        code: "INTERNAL",
        message: "Malformed error response",
        retryable: false,
      };
      this.diagnostics.emit({
        type: "received",
        reqId: message.reqId,
        requestType: pending.requestType,
        at,
        ok: false,
        error,
        latencyMs,
      });
      pending.reject(ServiceError.fromData(error));
    }
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.port.removeEventListener("message", this.onMessage);
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new ServiceError("TRANSPORT_CLOSED", "Transport closed"));
    }
    this.pending.clear();
    this.events.clear();
    this.diagnostics.clear();
  }
}
