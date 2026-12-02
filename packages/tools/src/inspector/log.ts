import type { PresentationState, TraceEntry } from "@lucky-garage/client";
import type { RequestType, RoundState, ServiceErrorData } from "@lucky-garage/domain";

/**
 * Bounded, append-only record of what the inspector observed: a timeline of
 * every trace entry, requests paired with their responses and the service's
 * handling, the live state of rounds, and latency statistics. Pure data; the
 * inspector model feeds it and the views read it.
 */

export type TimelineSource = TraceEntry["source"];

export interface TimelineItem {
  readonly seq: number;
  readonly at: number;
  readonly source: TimelineSource;
  /** Short category (transition, sent, received, timeout, ignored, round, ledger, …). */
  readonly kind: string;
  readonly summary: string;
  /** Marks faults, errors and ignored messages. */
  readonly level: "info" | "warn" | "error";
  readonly entry: TraceEntry;
}

export type RequestStatus = "pending" | "ok" | "error" | "timeout" | "unanswered";

export interface RequestRecord {
  readonly reqId: string;
  /** Request id of the original when this is a duplicate sent by the inspector. */
  readonly copyOf: string | null;
  readonly type: RequestType | "unknown";
  readonly sentAt: number | null;
  readonly body: unknown;
  readonly status: RequestStatus;
  readonly latencyMs: number | null;
  readonly response: unknown;
  readonly error: ServiceErrorData | null;
  /** From the service's `request.handled` event. */
  readonly service: {
    readonly ok: boolean;
    readonly code: string | null;
    readonly durationMs: number;
    readonly replayed: boolean;
  } | null;
  /** Responses that arrived after the request was settled (duplicate or late). */
  readonly ignoredResponses: number;
}

export interface RoundLive {
  readonly roundId: string;
  readonly state: RoundState;
  readonly transitions: readonly {
    readonly from: RoundState;
    readonly to: RoundState;
    readonly event: string;
    readonly at: number;
  }[];
}

export interface LatencyStats {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
}

export interface InspectorLogLimits {
  readonly timeline: number;
  readonly requests: number;
  readonly rounds: number;
  readonly samples: number;
}

const DEFAULT_LIMITS: InspectorLogLimits = {
  timeline: 1000,
  requests: 300,
  rounds: 30,
  samples: 200,
};

const DUP = /^(.*)~dup\d+$/;

export function stats(samples: readonly number[]): LatencyStats {
  if (samples.length === 0) return { count: 0, p50: 0, p95: 0, max: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return {
    count: samples.length,
    p50: at(0.5),
    p95: at(0.95),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

export class InspectorLog {
  private seq = 0;
  private readonly limits: InspectorLogLimits;
  readonly timeline: TimelineItem[] = [];
  readonly requests = new Map<string, RequestRecord>();
  readonly rounds = new Map<string, RoundLive>();
  clientState: PresentationState | null = null;
  readonly clientTransitions: TraceEntry[] = [];
  /** Round-trip latency samples (client) and handling time (service), by request type. */
  readonly latency = new Map<string, number[]>();
  readonly handling = new Map<string, number[]>();
  faultsTriggered = 0;
  ignoredMessages = 0;
  timeouts = 0;

  constructor(limits: Partial<InspectorLogLimits> = {}) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
  }

  add(entry: TraceEntry): TimelineItem {
    const item = this.describe(entry);
    this.timeline.push(item);
    if (this.timeline.length > this.limits.timeline)
      this.timeline.splice(0, this.timeline.length - this.limits.timeline);
    this.apply(entry);
    return item;
  }

  clear(): void {
    this.timeline.length = 0;
    this.requests.clear();
    this.rounds.clear();
    this.clientTransitions.length = 0;
    this.latency.clear();
    this.handling.clear();
    this.faultsTriggered = 0;
    this.ignoredMessages = 0;
    this.timeouts = 0;
  }

  latencyStats(): {
    readonly type: string;
    readonly roundTrip: LatencyStats;
    readonly service: LatencyStats;
  }[] {
    const types = new Set([...this.latency.keys(), ...this.handling.keys()]);
    return [...types].sort().map((type) => ({
      type,
      roundTrip: stats(this.latency.get(type) ?? []),
      service: stats(this.handling.get(type) ?? []),
    }));
  }

  private sample(map: Map<string, number[]>, type: string, value: number): void {
    const list = map.get(type) ?? [];
    list.push(value);
    if (list.length > this.limits.samples) list.shift();
    map.set(type, list);
  }

  private upsert(reqId: string, patch: Partial<RequestRecord>): void {
    const dup = DUP.exec(reqId);
    const existing = this.requests.get(reqId) ?? {
      reqId,
      copyOf: dup?.[1] ?? null,
      type: "unknown",
      sentAt: null,
      body: null,
      status: "unanswered",
      latencyMs: null,
      response: null,
      error: null,
      service: null,
      ignoredResponses: 0,
    };
    this.requests.set(reqId, { ...existing, ...patch });
    if (this.requests.size > this.limits.requests) {
      const oldest = this.requests.keys().next().value;
      if (oldest !== undefined) this.requests.delete(oldest);
    }
  }

  private apply(entry: TraceEntry): void {
    switch (entry.source) {
      case "client":
        this.clientState = entry.transition.to;
        this.clientTransitions.push(entry);
        if (this.clientTransitions.length > 200) this.clientTransitions.shift();
        return;
      case "transport": {
        const d = entry.diagnostic;
        if (d.type === "sent")
          this.upsert(d.reqId, {
            type: d.requestType,
            sentAt: d.at,
            body: d.body,
            status: "pending",
          });
        else if (d.type === "received") {
          this.upsert(d.reqId, {
            type: d.requestType,
            status: d.ok ? "ok" : "error",
            latencyMs: d.latencyMs,
            response: d.body ?? null,
            error: d.error ?? null,
          });
          this.sample(this.latency, d.requestType, d.latencyMs);
        } else if (d.type === "timeout") {
          this.timeouts += 1;
          this.upsert(d.reqId, { type: d.requestType, status: "timeout" });
        } else {
          this.ignoredMessages += 1;
          if (d.reqId !== "") {
            const r = this.requests.get(d.reqId);
            this.upsert(d.reqId, { ignoredResponses: (r?.ignoredResponses ?? 0) + 1 });
          }
        }
        return;
      }
      case "service": {
        const e = entry.event;
        if (e.type === "request.handled") {
          const original = DUP.exec(e.reqId)?.[1];
          const base = original === undefined ? undefined : this.requests.get(original);
          this.upsert(e.reqId, {
            ...(this.requests.get(e.reqId)?.type === "unknown" || !this.requests.has(e.reqId)
              ? { type: e.requestType, body: base?.body ?? null }
              : {}),
            service: {
              ok: e.ok,
              code: e.code ?? null,
              durationMs: e.durationMs,
              replayed: e.replayed,
            },
          });
          if (e.requestType !== "unknown") this.sample(this.handling, e.requestType, e.durationMs);
        } else if (e.type === "round.transition") {
          const live = this.rounds.get(e.roundId);
          this.rounds.delete(e.roundId);
          this.rounds.set(e.roundId, {
            roundId: e.roundId,
            state: e.to,
            transitions: [
              ...(live?.transitions ?? []),
              { from: e.from, to: e.to, event: e.event, at: e.at },
            ],
          });
          if (this.rounds.size > this.limits.rounds) {
            const oldest = this.rounds.keys().next().value;
            if (oldest !== undefined) this.rounds.delete(oldest);
          }
        } else if (e.type === "fault.triggered") this.faultsTriggered += 1;
        return;
      }
    }
  }

  private describe(entry: TraceEntry): TimelineItem {
    const base = { seq: (this.seq += 1), at: entry.at, source: entry.source, entry };
    switch (entry.source) {
      case "client": {
        const t = entry.transition;
        return {
          ...base,
          kind: "transition",
          level: t.to === "ERROR" ? "error" : "info",
          summary: `${t.from} → ${t.to} (${t.event}${t.errorKind ? `, ${t.errorKind}` : ""})`,
        };
      }
      case "transport": {
        const d = entry.diagnostic;
        switch (d.type) {
          case "sent":
            return {
              ...base,
              kind: "sent",
              level: "info",
              summary: `→ ${d.requestType} [${d.reqId}]`,
            };
          case "received":
            return {
              ...base,
              kind: "received",
              level: d.ok ? "info" : "warn",
              summary: `← ${d.requestType} ${d.ok ? "ok" : (d.error?.code ?? "error")} in ${String(Math.round(d.latencyMs))} ms [${d.reqId}]`,
            };
          case "timeout":
            return {
              ...base,
              kind: "timeout",
              level: "error",
              summary: `⏱ ${d.requestType} timed out [${d.reqId}]`,
            };
          case "ignored":
            return {
              ...base,
              kind: "ignored",
              level: "warn",
              summary: `ignored response ${d.reqId === "" ? "" : `[${d.reqId}] `}(${d.reason})`,
            };
        }
        break;
      }
      case "service": {
        const e = entry.event;
        switch (e.type) {
          case "round.transition":
            return {
              ...base,
              kind: "round",
              level: e.to === "VOIDED" || e.to === "REJECTED" ? "warn" : "info",
              summary: `round ${e.roundId.slice(0, 10)}: ${e.from} → ${e.to} (${e.event})`,
            };
          case "ledger.entry":
            return {
              ...base,
              kind: "ledger",
              level: "info",
              summary: `ledger #${String(e.entry.seq)} ${e.entry.kind} ${String(e.entry.amount)} → balance ${String(e.entry.balanceAfter)}`,
            };
          case "config.activated":
            return {
              ...base,
              kind: "config",
              level: "info",
              summary: `configuration ${e.summary.title} v${String(e.summary.version)} activated (${e.summary.hash.slice(0, 8)})`,
            };
          case "fault.triggered":
            return { ...base, kind: "fault", level: "error", summary: `fault fired: ${e.kind}` };
          case "request.handled":
            return {
              ...base,
              kind: "handled",
              level: e.ok ? "info" : "warn",
              summary: `service handled ${e.requestType} ${e.ok ? "ok" : (e.code ?? "error")} in ${e.durationMs.toFixed(1)} ms${e.replayed ? " (replayed)" : ""} [${e.reqId}]`,
            };
        }
      }
    }
  }
}
