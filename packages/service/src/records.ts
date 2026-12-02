import type {
  ConfigVersionSummary,
  GameConfig,
  LedgerEntry,
  RequestType,
  RoundView,
  ServiceErrorData,
  SessionView,
} from "@lucky-garage/domain";
import type { RngState } from "@lucky-garage/math";

/**
 * Persisted records. These are the service's private storage shapes; clients
 * receive the `*View` projections from the domain protocol.
 */

export interface SessionRecord extends SessionView {
  /** Sequence number of the last ledger entry. */
  readonly ledgerSeq: number;
}

export interface RoundRecord extends RoundView {
  /** Generator state: `seed` as drawn from entropy, `state` after the last persisted spin. */
  readonly rng: {
    readonly seed: RngState;
    readonly state: RngState;
    readonly draws: number;
  };
}

export type LedgerRecord = LedgerEntry;

/** Stored outcome of a mutating request, replayed for a repeated idempotency key. */
export type StoredOutcome =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly error: ServiceErrorData };

export interface IdempotencyRecord {
  /** `${sessionId}:${idempotencyKey}` */
  readonly key: string;
  readonly sessionId: string;
  readonly requestType: RequestType;
  /** Canonical JSON of the request body; a different body under the same key is a conflict. */
  readonly fingerprint: string;
  readonly outcome: StoredOutcome;
  readonly at: number;
}

export interface ConfigRecord {
  readonly hash: string;
  readonly summary: ConfigVersionSummary;
  readonly config: GameConfig;
}

export interface MetaRecord {
  readonly key: string;
  readonly value: string;
}

export const META_ACTIVE_CONFIG = "activeConfigHash";

export function toRoundView(record: RoundRecord): RoundView {
  const { rng: _rng, ...view } = record;
  return view;
}

export function toSessionView(record: SessionRecord): SessionView {
  const { ledgerSeq: _seq, ...view } = record;
  return view;
}
