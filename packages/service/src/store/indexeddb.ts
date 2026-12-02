import type {
  ConfigRecord,
  IdempotencyRecord,
  LedgerRecord,
  MetaRecord,
  RoundRecord,
  SessionRecord,
} from "../records.js";
import { StorageError } from "./types.js";
import type { ServiceStore, StoreTx, TxMode } from "./types.js";

/**
 * Handwritten IndexedDB store (ADR-0011: no wrapper library).
 *
 * One `transact` call is one IndexedDB transaction over every object store.
 * Requests are wrapped in promises; because the callback awaits only those
 * promises, their continuations run as microtasks while the transaction is
 * still active, so the whole callback is atomic. If the callback throws, the
 * transaction is aborted and nothing is written.
 */

export const DB_VERSION = 1;

const STORES = ["sessions", "rounds", "ledger", "idempotency", "configs", "meta"] as const;
type StoreName = (typeof STORES)[number];

function upgrade(db: IDBDatabase): void {
  // Version 1 schema. Later versions add migrations keyed on oldVersion.
  const sessions = db.createObjectStore("sessions", { keyPath: "id" });
  sessions.createIndex("resumeToken", "resumeToken", { unique: true });
  const rounds = db.createObjectStore("rounds", { keyPath: "id" });
  rounds.createIndex("bySession", ["sessionId", "createdAt"]);
  const ledger = db.createObjectStore("ledger", { keyPath: "id" });
  ledger.createIndex("bySession", ["sessionId", "seq"], { unique: true });
  db.createObjectStore("idempotency", { keyPath: "key" });
  db.createObjectStore("configs", { keyPath: "hash" });
  db.createObjectStore("meta", { keyPath: "key" });
}

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new StorageError("IndexedDB request failed"));
    };
  });

/** Opens (and if needed creates) the service database. */
export function openServiceDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(name, DB_VERSION);
    req.onupgradeneeded = (event) => {
      if (event.oldVersion < 1) upgrade(req.result);
    };
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new StorageError(`Cannot open database ${name}`));
    };
    req.onblocked = () => {
      reject(new StorageError(`Database ${name} is blocked by another connection`));
    };
  });
}

/** The IndexedDB globals the store needs; injectable so tests can use `fake-indexeddb`. */
export interface IndexedDbEnv {
  readonly factory: IDBFactory;
  readonly keyRange: typeof IDBKeyRange;
}

export class IndexedDbStore implements ServiceStore {
  private constructor(
    private readonly db: IDBDatabase,
    private readonly keyRange: typeof IDBKeyRange,
  ) {}

  static async open(env: IndexedDbEnv, name: string): Promise<IndexedDbStore> {
    return new IndexedDbStore(await openServiceDatabase(env.factory, name), env.keyRange);
  }

  async transact<T>(mode: TxMode, fn: (tx: StoreTx) => Promise<T>): Promise<T> {
    const tx = this.db.transaction(STORES, mode);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => {
        resolve();
      };
      tx.onabort = () => {
        reject(tx.error ?? new StorageError("Transaction aborted"));
      };
      tx.onerror = () => {
        // Followed by abort; handled there.
      };
    });
    let result: T;
    try {
      result = await fn(idbTx(tx, this.keyRange));
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already finished or aborted.
      }
      await done.catch(() => undefined);
      throw error;
    }
    try {
      await done;
    } catch (error) {
      throw new StorageError(`Commit failed: ${String(error)}`);
    }
    return result;
  }

  close(): void {
    this.db.close();
  }
}

function idbTx(tx: IDBTransaction, keyRange: typeof IDBKeyRange): StoreTx {
  const store = (name: StoreName): IDBObjectStore => tx.objectStore(name);
  const get = <V>(name: StoreName, key: IDBValidKey): Promise<V | undefined> =>
    request(store(name).get(key)) as Promise<V | undefined>;
  const put = async (name: StoreName, value: unknown): Promise<void> => {
    await request(store(name).put(value));
  };

  return {
    getSession: (id) => get<SessionRecord>("sessions", id),
    getSessionByToken: (token) =>
      request(store("sessions").index("resumeToken").get(token)) as Promise<
        SessionRecord | undefined
      >,
    putSession: (r) => put("sessions", r),
    listSessionsWithOpenRound: async () => {
      const all = (await request(store("sessions").getAll())) as SessionRecord[];
      return all.filter((s) => s.openRoundId !== null);
    },

    getRound: (id) => get<RoundRecord>("rounds", id),
    putRound: (r) => put("rounds", r),
    listRounds: (sessionId, limit) =>
      collect<RoundRecord>(
        store("rounds")
          .index("bySession")
          .openCursor(keyRange.bound([sessionId, -Infinity], [sessionId, Infinity]), "prev"),
        limit,
      ),

    addLedger: async (e) => {
      await request(store("ledger").add(e));
    },
    listLedger: async (sessionId, limit) => {
      const newest = await collect<LedgerRecord>(
        store("ledger")
          .index("bySession")
          .openCursor(keyRange.bound([sessionId, -Infinity], [sessionId, Infinity]), "prev"),
        limit,
      );
      return newest.reverse();
    },

    getIdempotency: (key) => get<IdempotencyRecord>("idempotency", key),
    putIdempotency: (r) => put("idempotency", r),

    getConfig: (hash) => get<ConfigRecord>("configs", hash),
    putConfig: (r) => put("configs", r),
    listConfigs: async () => {
      const all = (await request(store("configs").getAll())) as ConfigRecord[];
      return all.sort((a, b) => b.summary.savedAt - a.summary.savedAt);
    },
    deleteConfig: async (hash) => {
      await request(store("configs").delete(hash));
    },

    getMeta: (key) => get<MetaRecord>("meta", key),
    putMeta: (r) => put("meta", r),
  };
}

function collect<V>(req: IDBRequest<IDBCursorWithValue | null>, limit: number): Promise<V[]> {
  return new Promise((resolve, reject) => {
    const out: V[] = [];
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor === null || out.length >= limit) {
        resolve(out);
        return;
      }
      out.push(cursor.value as V);
      cursor.continue();
    };
    req.onerror = () => {
      reject(req.error ?? new StorageError("Cursor failed"));
    };
  });
}
