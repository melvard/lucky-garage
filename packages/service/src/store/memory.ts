import type {
  ConfigRecord,
  IdempotencyRecord,
  LedgerRecord,
  MetaRecord,
  RoundRecord,
  SessionRecord,
} from "../records.js";
import type { ServiceStore, StoreTx, TxMode } from "./types.js";

interface Tables {
  sessions: Map<string, SessionRecord>;
  rounds: Map<string, RoundRecord>;
  ledger: Map<string, LedgerRecord>;
  idempotency: Map<string, IdempotencyRecord>;
  configs: Map<string, ConfigRecord>;
  meta: Map<string, MetaRecord>;
}

const emptyTables = (): Tables => ({
  sessions: new Map(),
  rounds: new Map(),
  ledger: new Map(),
  idempotency: new Map(),
  configs: new Map(),
  meta: new Map(),
});

const copyTables = (t: Tables): Tables => ({
  sessions: new Map(t.sessions),
  rounds: new Map(t.rounds),
  ledger: new Map(t.ledger),
  idempotency: new Map(t.idempotency),
  configs: new Map(t.configs),
  meta: new Map(t.meta),
});

const clone = <T>(value: T): T => structuredClone(value);

/**
 * In-memory store with the same transactional semantics as the IndexedDB
 * store: transactions run one at a time against a staged copy, which replaces
 * the committed tables only if the callback succeeds. Used by unit tests and by
 * tools that need a throwaway service.
 */
export class MemoryStore implements ServiceStore {
  private tables = emptyTables();
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  transact<T>(mode: TxMode, fn: (tx: StoreTx) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      if (this.closed) throw new Error("MemoryStore is closed");
      const staged = mode === "readwrite" ? copyTables(this.tables) : this.tables;
      const result = await fn(memoryTx(staged, mode));
      if (mode === "readwrite") this.tables = staged;
      return result;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  close(): void {
    this.closed = true;
  }
}

function memoryTx(t: Tables, mode: TxMode): StoreTx {
  const write = (): void => {
    if (mode !== "readwrite") throw new Error("Write in a readonly transaction");
  };
  const get = <V>(map: Map<string, V>, key: string): Promise<V | undefined> => {
    const value = map.get(key);
    return Promise.resolve(value === undefined ? undefined : clone(value));
  };
  const put = <V>(map: Map<string, V>, key: string, value: V): Promise<void> => {
    write();
    map.set(key, clone(value));
    return Promise.resolve();
  };
  return {
    getSession: (id) => get(t.sessions, id),
    getSessionByToken: (token) =>
      Promise.resolve(
        [...t.sessions.values()].filter((s) => s.resumeToken === token).map(clone)[0],
      ),
    putSession: (r) => put(t.sessions, r.id, r),
    listSessionsWithOpenRound: () =>
      Promise.resolve([...t.sessions.values()].filter((s) => s.openRoundId !== null).map(clone)),

    getRound: (id) => get(t.rounds, id),
    putRound: (r) => put(t.rounds, r.id, r),
    listRounds: (sessionId, limit) =>
      Promise.resolve(
        [...t.rounds.values()]
          .filter((r) => r.sessionId === sessionId)
          .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
          .slice(0, limit)
          .map(clone),
      ),

    addLedger: (e) => {
      if (t.ledger.has(e.id)) return Promise.reject(new Error(`Duplicate ledger id ${e.id}`));
      return put(t.ledger, e.id, e);
    },
    listLedger: (sessionId, limit) =>
      Promise.resolve(
        [...t.ledger.values()]
          .filter((e) => e.sessionId === sessionId)
          .sort((a, b) => a.seq - b.seq)
          .slice(-limit)
          .map(clone),
      ),

    getIdempotency: (key) => get(t.idempotency, key),
    putIdempotency: (r) => put(t.idempotency, r.key, r),

    getConfig: (hash) => get(t.configs, hash),
    putConfig: (r) => put(t.configs, r.hash, r),
    listConfigs: () =>
      Promise.resolve(
        [...t.configs.values()].sort((a, b) => b.summary.savedAt - a.summary.savedAt).map(clone),
      ),
    deleteConfig: (hash) => {
      write();
      t.configs.delete(hash);
      return Promise.resolve();
    },

    getMeta: (key) => get(t.meta, key),
    putMeta: (r) => put(t.meta, r.key, r),
  };
}
