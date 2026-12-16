import { ServiceError } from "@lucky-garage/domain";
import type {
  FaultSpec,
  RequestOf,
  RequestType,
  ResponseBody,
  ServiceEvent,
} from "@lucky-garage/domain";
import type { EventChannel } from "./events.js";
import type { Transport, TransportDiagnostic } from "./transport.js";

/**
 * Typed façade over a `Transport` with a bounded retry policy.
 *
 * Mutating requests carry an idempotency key generated once per user action;
 * every retry of that action reuses the key, so a lost response can be retried
 * without a second debit. Only retryable failures (`TIMEOUT`,
 * `STORAGE_FAILURE`) are retried, with exponential backoff.
 */

export interface RetryPolicy {
  /** Total attempts including the first. */
  readonly attempts: number;
  readonly baseDelayMs: number;
}

export interface ServiceClientOptions {
  readonly retry?: RetryPolicy;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly newKey?: () => string;
}

export interface RetryEvent {
  readonly requestType: RequestType;
  readonly attempt: number;
  readonly error: ServiceError;
  readonly delayMs: number;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const defaultKey = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `key-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export class ServiceClient {
  private readonly retry: RetryPolicy;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly newKey: () => string;
  private readonly retryListeners = new Set<(event: RetryEvent) => void>();

  constructor(
    readonly transport: Transport,
    options: ServiceClientOptions = {},
  ) {
    this.retry = options.retry ?? { attempts: 3, baseDelayMs: 200 };
    this.sleep = options.sleep ?? defaultSleep;
    this.newKey = options.newKey ?? defaultKey;
  }

  get events(): EventChannel<ServiceEvent> {
    return this.transport.events;
  }

  get diagnostics(): EventChannel<TransportDiagnostic> {
    return this.transport.diagnostics;
  }

  onRetry(listener: (event: RetryEvent) => void): () => void {
    this.retryListeners.add(listener);
    return () => {
      this.retryListeners.delete(listener);
    };
  }

  /** Sends a request, retrying retryable failures with the same body (and key). */
  async send<T extends RequestType>(body: RequestOf<T>): Promise<ResponseBody<T>> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.transport.request<T>(body);
      } catch (error) {
        const serviceError =
          error instanceof ServiceError ? error : new ServiceError("INTERNAL", String(error));
        if (!serviceError.retryable || attempt >= this.retry.attempts) throw serviceError;
        const delayMs = this.retry.baseDelayMs * 2 ** (attempt - 1);
        for (const listener of this.retryListeners) {
          listener({ requestType: body.type, attempt, error: serviceError, delayMs });
        }
        await this.sleep(delayMs);
      }
    }
  }

  openSession(resumeToken?: string): Promise<ResponseBody<"session.open">> {
    return this.send<"session.open">(
      resumeToken === undefined ? { type: "session.open" } : { type: "session.open", resumeToken },
    );
  }

  play(sessionId: string, coinValue: number, idempotencyKey = this.newKey()) {
    return this.send<"round.play">({ type: "round.play", sessionId, coinValue, idempotencyKey });
  }

  freeSpin(sessionId: string, roundId: string, idempotencyKey = this.newKey()) {
    return this.send<"round.freeSpin">({
      type: "round.freeSpin",
      sessionId,
      roundId,
      idempotencyKey,
    });
  }

  complete(sessionId: string, roundId: string) {
    return this.send<"round.complete">({ type: "round.complete", sessionId, roundId });
  }

  refill(sessionId: string, idempotencyKey = this.newKey()) {
    return this.send<"wallet.refill">({ type: "wallet.refill", sessionId, idempotencyKey });
  }

  history(sessionId: string, limit?: number) {
    return this.send<"history.list">(
      limit === undefined
        ? { type: "history.list", sessionId }
        : { type: "history.list", sessionId, limit },
    );
  }

  ledger(sessionId: string, limit?: number) {
    return this.send<"ledger.list">(
      limit === undefined
        ? { type: "ledger.list", sessionId }
        : { type: "ledger.list", sessionId, limit },
    );
  }

  configList() {
    return this.send<"config.list">({ type: "config.list" });
  }

  configGet(hash: string) {
    return this.send<"config.get">({ type: "config.get", hash });
  }

  configSave(config: unknown) {
    return this.send<"config.save">({ type: "config.save", config });
  }

  configActivate(hash: string) {
    return this.send<"config.activate">({ type: "config.activate", hash });
  }

  injectFault(fault: FaultSpec) {
    return this.send<"debug.fault">({ type: "debug.fault", fault });
  }

  clearFaults() {
    return this.send<"debug.clearFaults">({ type: "debug.clearFaults" });
  }

  voidRound(sessionId: string, roundId: string) {
    return this.send<"debug.voidRound">({ type: "debug.voidRound", sessionId, roundId });
  }

  /** Testing aid: the next round triggers free spins (educational mode only). */
  forceScatter() {
    return this.send<"debug.forceScatter">({ type: "debug.forceScatter" });
  }
}
