import { z } from "zod";
import type { GameConfig } from "../config/schema.js";
import type { ValidationIssue } from "../config/validate.js";
import type { Minor } from "../money.js";
import type { ServiceErrorData } from "./errors.js";
import type {
  ConfigSnapshot,
  ConfigVersionSummary,
  LedgerEntry,
  RoundState,
  RoundView,
  SessionView,
} from "./records.js";

/**
 * Local service protocol (docs/LOCAL_SERVICE_PROTOCOL.md).
 *
 * Every message is an envelope carrying `protocol`. Requests are validated by
 * the service with the Zod schemas below; nothing from the other side of the
 * transport is trusted structurally.
 */
export const PROTOCOL_VERSION = 1;

const id = z.string().min(1).max(64);
/** Client-chosen key that makes a mutating request safe to repeat. */
const idempotencyKey = z.string().min(8).max(64);

export const FAULT_KINDS = [
  /** The service processes the request but the response is lost. */
  "drop-response",
  /** The response is delivered twice. */
  "duplicate-response",
  /** The response is delayed by `delayMs`. */
  "delay-response",
  /** The next storage transaction fails and rolls back. */
  "storage-failure",
  /** The wallet refuses the next debit; the round is rejected. */
  "wallet-unavailable",
] as const;
export type FaultKind = (typeof FAULT_KINDS)[number];

export const FaultSpecSchema = z.strictObject({
  kind: z.enum(FAULT_KINDS),
  /** How many upcoming requests (or transactions) are affected. */
  times: z.int().min(1).max(10),
  delayMs: z.int().min(0).max(30_000).optional(),
});
export type FaultSpec = z.infer<typeof FaultSpecSchema>;

export const ServiceRequestSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("session.open"), resumeToken: id.optional() }),
  z.strictObject({
    type: z.literal("round.play"),
    sessionId: id,
    idempotencyKey,
    /** Coin value (line bet) in minor units; must be one of the config's coin values. */
    coinValue: z.int().min(1),
  }),
  z.strictObject({ type: z.literal("round.freeSpin"), sessionId: id, roundId: id, idempotencyKey }),
  z.strictObject({ type: z.literal("round.complete"), sessionId: id, roundId: id }),
  z.strictObject({ type: z.literal("wallet.refill"), sessionId: id, idempotencyKey }),
  z.strictObject({
    type: z.literal("history.list"),
    sessionId: id,
    limit: z.int().min(1).max(200).optional(),
  }),
  z.strictObject({
    type: z.literal("ledger.list"),
    sessionId: id,
    limit: z.int().min(1).max(500).optional(),
  }),
  z.strictObject({ type: z.literal("config.list") }),
  z.strictObject({ type: z.literal("config.get"), hash: id }),
  /** Stores a draft configuration version after validation. Does not activate it. */
  z.strictObject({ type: z.literal("config.save"), config: z.unknown() }),
  z.strictObject({ type: z.literal("config.activate"), hash: id }),
  z.strictObject({ type: z.literal("debug.fault"), fault: FaultSpecSchema }),
  z.strictObject({ type: z.literal("debug.clearFaults") }),
  /** Operator action: void an open round and refund its stake. */
  z.strictObject({ type: z.literal("debug.voidRound"), sessionId: id, roundId: id }),
  /** Testing aid: the next `round.play` lands enough scatters to trigger free spins. */
  z.strictObject({ type: z.literal("debug.forceScatter") }),
]);
export type ServiceRequest = z.infer<typeof ServiceRequestSchema>;
export type RequestType = ServiceRequest["type"];
export type RequestOf<T extends RequestType> = Extract<ServiceRequest, { type: T }>;

export interface RoundResult {
  readonly round: RoundView;
  readonly balance: Minor;
}

export interface FaultStatus {
  readonly enabled: boolean;
  readonly pending: readonly FaultSpec[];
}

/** Response body for each request type. */
export interface ResponseBodies {
  "session.open": {
    readonly session: SessionView;
    readonly config: ConfigSnapshot;
    /** A round that is not yet closed; the client must recover it before playing. */
    readonly openRound: RoundView | null;
    /** True if `resumeToken` was given but unknown, so a new session was created. */
    readonly resumed: boolean;
  };
  "round.play": RoundResult;
  "round.freeSpin": RoundResult;
  "round.complete": RoundResult;
  "wallet.refill": { readonly balance: Minor; readonly entry: LedgerEntry };
  "history.list": { readonly rounds: readonly RoundView[] };
  "ledger.list": { readonly entries: readonly LedgerEntry[]; readonly balance: Minor };
  "config.list": {
    readonly versions: readonly ConfigVersionSummary[];
    readonly activeHash: string;
  };
  "config.get": { readonly summary: ConfigVersionSummary; readonly config: GameConfig };
  "config.save": {
    readonly summary: ConfigVersionSummary;
    readonly issues: readonly ValidationIssue[];
  };
  "config.activate": { readonly config: ConfigSnapshot };
  "debug.fault": FaultStatus;
  "debug.clearFaults": FaultStatus;
  "debug.voidRound": RoundResult;
  "debug.forceScatter": { readonly armed: boolean };
}
export type ResponseBody<T extends RequestType> = ResponseBodies[T];

/** Push events from the service, for the inspector and for multi-view consistency. */
export type ServiceEvent =
  | {
      readonly type: "round.transition";
      readonly sessionId: string;
      readonly roundId: string;
      readonly from: RoundState;
      readonly to: RoundState;
      readonly event: string;
      readonly at: number;
    }
  | { readonly type: "ledger.entry"; readonly entry: LedgerEntry }
  | { readonly type: "config.activated"; readonly summary: ConfigVersionSummary }
  | { readonly type: "fault.triggered"; readonly kind: FaultKind; readonly at: number }
  | {
      readonly type: "request.handled";
      readonly reqId: string;
      readonly requestType: RequestType | "unknown";
      readonly ok: boolean;
      readonly code?: string;
      readonly durationMs: number;
      /** True if the response was replayed from the idempotency store. */
      readonly replayed: boolean;
    };

export interface RequestEnvelope {
  readonly protocol: number;
  readonly kind: "request";
  readonly reqId: string;
  readonly body: ServiceRequest;
}

export type ResponseEnvelope =
  | {
      readonly protocol: number;
      readonly kind: "response";
      readonly reqId: string;
      readonly ok: true;
      readonly body: unknown;
    }
  | {
      readonly protocol: number;
      readonly kind: "response";
      readonly reqId: string;
      readonly ok: false;
      readonly error: ServiceErrorData;
    };

export interface EventEnvelope {
  readonly protocol: number;
  readonly kind: "event";
  readonly event: ServiceEvent;
}

/** Sent once by the client to a worker-hosted service before any request. */
export interface InitMessage {
  readonly protocol: number;
  readonly kind: "init";
  /** IndexedDB database name; isolates embedded instances (storageNamespace). */
  readonly dbName: string;
  /** Debug requests (fault injection, void, forced scatter) are refused unless true. */
  readonly allowFaults: boolean;
}

export interface ReadyMessage {
  readonly protocol: number;
  readonly kind: "ready";
}

export type ServerMessage = ResponseEnvelope | EventEnvelope | ReadyMessage;

/** First-stage envelope check; the body is validated separately so errors can be specific. */
export const RequestEnvelopeSchema = z.looseObject({
  protocol: z.number(),
  kind: z.literal("request"),
  reqId: z.string().min(1).max(64),
  body: z.unknown(),
});

/** Client-side structural check of anything received from the service port. */
export const ServerMessageSchema = z.discriminatedUnion("kind", [
  z.looseObject({
    protocol: z.number(),
    kind: z.literal("response"),
    reqId: z.string(),
    ok: z.boolean(),
  }),
  z.looseObject({
    protocol: z.number(),
    kind: z.literal("event"),
    event: z.looseObject({ type: z.string() }),
  }),
  z.looseObject({ protocol: z.number(), kind: z.literal("ready") }),
]);

export const InitMessageSchema = z.strictObject({
  protocol: z.number(),
  kind: z.literal("init"),
  dbName: z.string().min(1).max(100),
  allowFaults: z.boolean(),
});
