import type { RequestType } from "@lucky-garage/domain";
import type { MessagePortLike } from "./transport.js";

/**
 * Client-side fault for the inspector: sends the next matching request twice,
 * as a client would after a double submit or a blind resend. The copy has the
 * same body (and therefore the same idempotency key) and its own `reqId`, so
 * the service sees two requests and must replay the first outcome for the
 * second. The copy's response has no pending request on the client side and
 * is reported as `ignored`.
 *
 * Wraps the service port; with nothing armed it forwards unchanged. Only the
 * platform's educational mode installs it.
 */
export class RequestDuplicator implements MessagePortLike {
  private armed: { readonly types: ReadonlySet<RequestType>; remaining: number } | null = null;
  private copies = 0;

  constructor(private readonly port: MessagePortLike) {}

  /** Duplicates the next `times` requests whose type is in `types`. */
  arm(types: readonly RequestType[], times = 1): void {
    this.armed = { types: new Set(types), remaining: times };
  }

  get pending(): number {
    return this.armed?.remaining ?? 0;
  }

  postMessage(message: unknown): void {
    this.port.postMessage(message);
    const m = message as { kind?: unknown; reqId?: unknown; body?: { type?: unknown } } | null;
    const armed = this.armed;
    if (
      armed === null ||
      m?.kind !== "request" ||
      typeof m.reqId !== "string" ||
      !armed.types.has(m.body?.type as RequestType)
    )
      return;
    armed.remaining -= 1;
    if (armed.remaining <= 0) this.armed = null;
    this.copies += 1;
    this.port.postMessage({ ...m, reqId: `${m.reqId}~dup${String(this.copies)}` });
  }

  addEventListener(type: "message", listener: (event: MessageEvent) => void): void {
    this.port.addEventListener(type, listener);
  }

  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void {
    this.port.removeEventListener(type, listener);
  }

  start(): void {
    this.port.start?.();
  }
}
