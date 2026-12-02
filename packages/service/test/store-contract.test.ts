import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { minor } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import { FaultyStore, IndexedDbStore, MemoryStore } from "../src/index.js";
import type { RoundRecord, ServiceStore, SessionRecord } from "../src/index.js";

const fakeEnv = () => ({ factory: new IDBFactory(), keyRange: IDBKeyRange });

/** The same contract runs against both store implementations. */
const implementations: [string, () => Promise<ServiceStore>][] = [
  ["MemoryStore", () => Promise.resolve(new MemoryStore())],
  ["IndexedDbStore", () => IndexedDbStore.open(fakeEnv(), "contract")],
];

const session = (id: string, openRoundId: string | null = null): SessionRecord => ({
  id,
  resumeToken: `token-${id}`,
  balance: minor(1000),
  openRoundId,
  createdAt: 1,
  ledgerSeq: 0,
});

const round = (id: string, sessionId: string, createdAt: number): RoundRecord => ({
  id,
  sessionId,
  configHash: "h",
  configVersion: 1,
  state: "CLOSED",
  history: [],
  coinValue: minor(5),
  stake: minor(100),
  stakeCoins: 20,
  spins: [],
  feature: null,
  winCoins: 0,
  win: minor(0),
  createdAt,
  updatedAt: createdAt,
  rng: { seed: [1, 2, 3, 4], state: [1, 2, 3, 4], draws: 0 },
});

describe.each(implementations)("%s contract", (_name, create) => {
  it("stores and reads records, preserving bigint money", async () => {
    const store = await create();
    await store.transact("readwrite", async (tx) => {
      await tx.putSession(session("s1"));
    });
    const read = await store.transact("readonly", (tx) => tx.getSession("s1"));
    expect(read?.balance).toBe(1000n);
    expect(typeof read?.balance).toBe("bigint");
    expect(await store.transact("readonly", (tx) => tx.getSessionByToken("token-s1"))).toEqual(
      read,
    );
    expect(await store.transact("readonly", (tx) => tx.getSession("missing"))).toBeUndefined();
    store.close();
  });

  it("rolls back every write of a transaction that throws", async () => {
    const store = await create();
    await expect(
      store.transact("readwrite", async (tx) => {
        await tx.putSession(session("s1"));
        await tx.addLedger({
          id: "s1:1",
          sessionId: "s1",
          seq: 1,
          kind: "grant",
          amount: minor(1000),
          balanceAfter: minor(1000),
          roundId: null,
          at: 1,
        });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await store.transact("readonly", (tx) => tx.getSession("s1"))).toBeUndefined();
    expect(await store.transact("readonly", (tx) => tx.listLedger("s1", 10))).toEqual([]);
    store.close();
  });

  it("rolls back when the fault decorator fails the commit", async () => {
    let fail = true;
    const store = new FaultyStore(await create(), () => fail);
    await expect(
      store.transact("readwrite", async (tx) => {
        await tx.putSession(session("s1"));
      }),
    ).rejects.toThrow(/Injected storage failure/);
    expect(await store.transact("readonly", (tx) => tx.getSession("s1"))).toBeUndefined();
    fail = false;
    await store.transact("readwrite", async (tx) => {
      await tx.putSession(session("s1"));
    });
    expect(await store.transact("readonly", (tx) => tx.getSession("s1"))).toBeDefined();
    store.close();
  });

  it("returns copies, never live references", async () => {
    const store = await create();
    const record = session("s1");
    await store.transact("readwrite", (tx) => tx.putSession(record));
    (record as { balance: bigint }).balance = 1n;
    const read = await store.transact("readonly", (tx) => tx.getSession("s1"));
    expect(read?.balance).toBe(1000n);
    store.close();
  });

  it("lists rounds newest first, per session, with a limit", async () => {
    const store = await create();
    await store.transact("readwrite", async (tx) => {
      await tx.putRound(round("r1", "s1", 10));
      await tx.putRound(round("r2", "s1", 30));
      await tx.putRound(round("r3", "s1", 20));
      await tx.putRound(round("x1", "s2", 40));
    });
    const rounds = await store.transact("readonly", (tx) => tx.listRounds("s1", 2));
    expect(rounds.map((r) => r.id)).toEqual(["r2", "r3"]);
    store.close();
  });

  it("lists the last ledger entries oldest first and rejects duplicate ids", async () => {
    const store = await create();
    await store.transact("readwrite", async (tx) => {
      for (let seq = 1; seq <= 5; seq += 1) {
        await tx.addLedger({
          id: `s1:${seq}`,
          sessionId: "s1",
          seq,
          kind: "grant",
          amount: minor(1),
          balanceAfter: minor(seq),
          roundId: null,
          at: seq,
        });
      }
    });
    const entries = await store.transact("readonly", (tx) => tx.listLedger("s1", 3));
    expect(entries.map((e) => e.seq)).toEqual([3, 4, 5]);
    await expect(
      store.transact("readwrite", (tx) =>
        tx.addLedger({ ...(entries[0] as NonNullable<(typeof entries)[0]>) }),
      ),
    ).rejects.toBeDefined();
    store.close();
  });

  it("finds sessions with an open round", async () => {
    const store = await create();
    await store.transact("readwrite", async (tx) => {
      await tx.putSession(session("s1"));
      await tx.putSession(session("s2", "r9"));
    });
    const open = await store.transact("readonly", (tx) => tx.listSessionsWithOpenRound());
    expect(open.map((s) => s.id)).toEqual(["s2"]);
    store.close();
  });

  it("stores, lists and deletes configs, and meta values", async () => {
    const store = await create();
    const summary = (hash: string, savedAt: number) => ({
      hash,
      id: "x",
      version: 1,
      title: "t",
      savedAt,
      source: "studio" as const,
      warnings: [],
    });
    await store.transact("readwrite", async (tx) => {
      await tx.putConfig({ hash: "a", summary: summary("a", 1), config: {} as never });
      await tx.putConfig({ hash: "b", summary: summary("b", 2), config: {} as never });
      await tx.putMeta({ key: "k", value: "v" });
    });
    expect((await store.transact("readonly", (tx) => tx.listConfigs())).map((c) => c.hash)).toEqual(
      ["b", "a"],
    );
    await store.transact("readwrite", (tx) => tx.deleteConfig("b"));
    expect(await store.transact("readonly", (tx) => tx.getConfig("b"))).toBeUndefined();
    expect((await store.transact("readonly", (tx) => tx.getMeta("k")))?.value).toBe("v");
    store.close();
  });

  it("serialises concurrent read-modify-write transactions", async () => {
    const store = await create();
    await store.transact("readwrite", (tx) => tx.putSession(session("s1")));
    const increment = () =>
      store.transact("readwrite", async (tx) => {
        const s = await tx.getSession("s1");
        if (s === undefined) throw new Error("missing");
        await tx.putSession({ ...s, balance: minor(s.balance + 1n) });
      });
    await Promise.all(Array.from({ length: 10 }, increment));
    expect((await store.transact("readonly", (tx) => tx.getSession("s1")))?.balance).toBe(1010n);
    store.close();
  });
});

describe("IndexedDbStore persistence", () => {
  it("keeps committed data across close and reopen", async () => {
    const factory = new IDBFactory();
    const first = await IndexedDbStore.open({ factory, keyRange: IDBKeyRange }, "persist");
    await first.transact("readwrite", (tx) => tx.putSession(session("s1")));
    first.close();
    const second = await IndexedDbStore.open({ factory, keyRange: IDBKeyRange }, "persist");
    expect((await second.transact("readonly", (tx) => tx.getSession("s1")))?.id).toBe("s1");
    second.close();
  });

  it("isolates databases by name (storage namespace)", async () => {
    const factory = new IDBFactory();
    const a = await IndexedDbStore.open({ factory, keyRange: IDBKeyRange }, "a");
    const b = await IndexedDbStore.open({ factory, keyRange: IDBKeyRange }, "b");
    await a.transact("readwrite", (tx) => tx.putSession(session("s1")));
    expect(await b.transact("readonly", (tx) => tx.getSession("s1"))).toBeUndefined();
    a.close();
    b.close();
  });
});
