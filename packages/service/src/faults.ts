import type { FaultKind, FaultSpec, FaultStatus } from "@lucky-garage/domain";

/**
 * Injected faults for demonstrations (inspector) and tests. A fault is armed
 * with a count and consumed at the point where it applies:
 *
 * - transport faults (`drop-response`, `duplicate-response`, `delay-response`)
 *   by the host when sending a response;
 * - `storage-failure` by the store decorator on the next readwrite commit;
 * - `wallet-unavailable` by the service when authorising a debit.
 *
 * Business logic never checks for faults except at that single wallet hook.
 * When `enabled` is false (embedded demo mode) nothing can be armed.
 */
export class FaultController {
  private readonly armed = new Map<FaultKind, { remaining: number; delayMs: number }>();

  constructor(
    readonly enabled: boolean,
    private readonly onTrigger: (kind: FaultKind) => void = () => undefined,
  ) {}

  arm(spec: FaultSpec): void {
    if (!this.enabled) throw new Error("Fault injection is disabled");
    this.armed.set(spec.kind, { remaining: spec.times, delayMs: spec.delayMs ?? 0 });
  }

  clear(): void {
    this.armed.clear();
  }

  /** Consumes one occurrence of `kind` if armed. Returns its delay (0 for others) or null. */
  consume(kind: FaultKind): { delayMs: number } | null {
    const entry = this.armed.get(kind);
    if (entry === undefined) return null;
    entry.remaining -= 1;
    if (entry.remaining <= 0) this.armed.delete(kind);
    this.onTrigger(kind);
    return { delayMs: entry.delayMs };
  }

  status(): FaultStatus {
    return {
      enabled: this.enabled,
      pending: [...this.armed].map(([kind, { remaining, delayMs }]) => ({
        kind,
        times: remaining,
        ...(kind === "delay-response" ? { delayMs } : {}),
      })),
    };
  }
}
