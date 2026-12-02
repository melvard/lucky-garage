import type {
  ConfigRecord,
  IdempotencyRecord,
  LedgerRecord,
  MetaRecord,
  RoundRecord,
  SessionRecord,
} from "../records.js";

/**
 * Storage abstraction for the local service.
 *
 * All reads and writes happen inside `transact`. A transaction is atomic: if
 * the callback throws (or the store fails to commit), none of its writes are
 * visible afterwards. Callbacks must only await operations of the given
 * transaction; awaiting anything else (timers, hashing, messages) would let an
 * IndexedDB transaction auto-commit early, so that work happens outside.
 *
 * Records are copied on the way in and out (structured clone semantics), so
 * callers can never mutate stored state by reference.
 */
export interface StoreTx {
  getSession(id: string): Promise<SessionRecord | undefined>;
  getSessionByToken(resumeToken: string): Promise<SessionRecord | undefined>;
  putSession(record: SessionRecord): Promise<void>;
  /** Sessions with an open round (blocks config activation). */
  listSessionsWithOpenRound(): Promise<SessionRecord[]>;

  getRound(id: string): Promise<RoundRecord | undefined>;
  putRound(record: RoundRecord): Promise<void>;
  /** Newest first. */
  listRounds(sessionId: string, limit: number): Promise<RoundRecord[]>;

  addLedger(entry: LedgerRecord): Promise<void>;
  /** Oldest first, the last `limit` entries. */
  listLedger(sessionId: string, limit: number): Promise<LedgerRecord[]>;

  getIdempotency(key: string): Promise<IdempotencyRecord | undefined>;
  putIdempotency(record: IdempotencyRecord): Promise<void>;

  getConfig(hash: string): Promise<ConfigRecord | undefined>;
  putConfig(record: ConfigRecord): Promise<void>;
  /** Newest first by `summary.savedAt`. */
  listConfigs(): Promise<ConfigRecord[]>;
  deleteConfig(hash: string): Promise<void>;

  getMeta(key: string): Promise<MetaRecord | undefined>;
  putMeta(record: MetaRecord): Promise<void>;
}

export type TxMode = "readonly" | "readwrite";

export interface ServiceStore {
  transact<T>(mode: TxMode, fn: (tx: StoreTx) => Promise<T>): Promise<T>;
  close(): void;
}

/** Thrown when a transaction cannot be committed. Maps to `STORAGE_FAILURE`. */
export class StorageError extends Error {
  override readonly name = "StorageError";
}
