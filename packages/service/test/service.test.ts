import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { CANONICAL_CONFIG, assertValidConfig, canonicalConfigJson } from "@lucky-garage/domain";
import type { GameConfig, RoundView } from "@lucky-garage/domain";
import { Xoshiro128StarStar, compileModel, playRound } from "@lucky-garage/math";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { IndexedDbStore, canonicalJson, configHash } from "../src/index.js";
import {
  FEATURE_SEED,
  LOSING_SEED,
  WINNING_SEED,
  expectLedgerBalanced,
  expectedRoundWin,
  harness,
  model,
  scriptedEntropy,
} from "./helpers.js";
import type { Harness } from "./helpers.js";

const GRANT = 100_000n; // 1,000 credits at 2 decimals
const COIN = 5; // default coin value
const STAKE = 100n; // 5 × 20 lines

async function open(h: Harness, resumeToken?: string) {
  return h.call<"session.open">(
    resumeToken === undefined ? { type: "session.open" } : { type: "session.open", resumeToken },
  );
}

const play = (h: Harness, sessionId: string, key = "key-0001", coinValue = COIN) =>
  h.raw({ type: "round.play", sessionId, idempotencyKey: key, coinValue });

async function ledger(h: Harness, sessionId: string) {
  return h.call<"ledger.list">({ type: "ledger.list", sessionId, limit: 500 });
}

async function finishFeature(h: Harness, sessionId: string, round: RoundView): Promise<RoundView> {
  let current = round;
  let n = 0;
  while (current.state === "FEATURE_ACTIVE") {
    n += 1;
    const result = await h.call<"round.freeSpin">({
      type: "round.freeSpin",
      sessionId,
      roundId: current.id,
      idempotencyKey: `free-${current.id}-${n}`,
    });
    current = result.round;
  }
  return current;
}

describe("sessions", () => {
  it("creates a session with a recorded grant", async () => {
    const h = await harness();
    const opened = await open(h);
    expect(opened.resumed).toBe(false);
    expect(opened.session.balance).toBe(GRANT);
    expect(opened.openRound).toBeNull();
    expect(opened.config.summary.source).toBe("bundled");
    const { entries } = await ledger(h, opened.session.id);
    expect(entries.map((e) => [e.kind, e.amount])).toEqual([["grant", GRANT]]);
  });

  it("resumes by token and creates a new session for an unknown token", async () => {
    const h = await harness();
    const first = await open(h);
    const again = await open(h, first.session.resumeToken);
    expect(again.resumed).toBe(true);
    expect(again.session.id).toBe(first.session.id);
    const unknown = await open(h, "nope");
    expect(unknown.resumed).toBe(false);
    expect(unknown.session.id).not.toBe(first.session.id);
  });

  it("rejects requests for an unknown session without storing anything", async () => {
    const h = await harness();
    const error = await h.callError({
      type: "round.play",
      sessionId: "ghost",
      idempotencyKey: "key-0001",
      coinValue: COIN,
    });
    expect(error.code).toBe("SESSION_NOT_FOUND");
  });
});

describe("base game rounds", () => {
  it("debits, settles and closes a losing round through every state", async () => {
    const h = await harness({ entropy: scriptedEntropy(LOSING_SEED) });
    const { session } = await open(h);
    const { outcome } = await play(h, session.id);
    if (!outcome.ok) throw new Error(outcome.error.message);
    const { round, balance } = outcome.body as { round: RoundView; balance: bigint };
    expect(round.history.map((t) => t.to)).toEqual([
      "VALIDATED",
      "DEBIT_RECORDED",
      "OUTCOME_RECORDED",
      "SETTLED",
    ]);
    expect(round.stake).toBe(STAKE);
    expect(round.win).toBe(0n);
    expect(balance).toBe(GRANT - STAKE);

    const closed = await h.call<"round.complete">({
      type: "round.complete",
      sessionId: session.id,
      roundId: round.id,
    });
    expect(closed.round.state).toBe("CLOSED");
    const { entries, balance: final } = await ledger(h, session.id);
    expect(entries.map((e) => e.kind)).toEqual(["grant", "debit"]);
    expectLedgerBalanced(entries, final);
  });

  it("credits a winning round at settlement", async () => {
    const h = await harness({ entropy: scriptedEntropy(WINNING_SEED) });
    const { session } = await open(h);
    const result = await h.call<"round.play">({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: COIN,
    });
    const winCoins = expectedRoundWin(WINNING_SEED);
    expect(result.round.winCoins).toBe(winCoins);
    expect(result.round.win).toBe(BigInt(winCoins * COIN));
    expect(result.balance).toBe(GRANT - STAKE + BigInt(winCoins * COIN));
    const { entries } = await ledger(h, session.id);
    expect(entries.map((e) => e.kind)).toEqual(["grant", "debit", "credit"]);
    expectLedgerBalanced(entries, result.balance);
  });

  it("blocks a new round until the open one is completed", async () => {
    const h = await harness();
    const { session } = await open(h);
    await play(h, session.id, "key-0001");
    const blocked = await play(h, session.id, "key-0002");
    expect(blocked.outcome.ok).toBe(false);
    expect(!blocked.outcome.ok && blocked.outcome.error.code).toBe("ROUND_IN_PROGRESS");
    const opened = await open(h, session.resumeToken);
    expect(opened.openRound?.state).toBe("SETTLED");
  });

  it("completing is idempotent and only allowed from SETTLED", async () => {
    const h = await harness({ entropy: scriptedEntropy(FEATURE_SEED) });
    const { session } = await open(h);
    const { round } = await h.call<"round.play">({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: COIN,
    });
    expect(round.state).toBe("FEATURE_ACTIVE");
    const early = await h.callError({
      type: "round.complete",
      sessionId: session.id,
      roundId: round.id,
    });
    expect(early.code).toBe("ROUND_STATE");
    await finishFeature(h, session.id, round);
    const complete = { type: "round.complete", sessionId: session.id, roundId: round.id } as const;
    const first = await h.call<"round.complete">(complete);
    const second = await h.call<"round.complete">(complete);
    expect(second).toEqual(first);
  });

  it("rejects an invalid coin value with a REJECTED round and no debit", async () => {
    const h = await harness();
    const { session } = await open(h);
    const { outcome } = await play(h, session.id, "key-0001", 3);
    expect(!outcome.ok && outcome.error.code).toBe("INVALID_STAKE");
    const { rounds } = await h.call<"history.list">({
      type: "history.list",
      sessionId: session.id,
    });
    expect(rounds[0]?.state).toBe("REJECTED");
    expect(rounds[0]?.history.map((t) => t.event)).toEqual(["reject"]);
    expect((await ledger(h, session.id)).balance).toBe(GRANT);
  });

  it("rejects insufficient funds after validation, without a debit", async () => {
    const h = await harness({ grantCredits: 1 });
    const { session } = await open(h);
    const { outcome } = await play(h, session.id, "key-0001", 10); // stake 200 > 100
    expect(!outcome.ok && outcome.error.code).toBe("INSUFFICIENT_FUNDS");
    const { rounds } = await h.call<"history.list">({
      type: "history.list",
      sessionId: session.id,
    });
    expect(rounds[0]?.history.map((t) => t.to)).toEqual(["VALIDATED", "REJECTED"]);
    expect((await ledger(h, session.id)).balance).toBe(100n);
  });

  it("allows a refill only when the balance cannot cover the minimum bet", async () => {
    const h = await harness({ grantCredits: 1, entropy: scriptedEntropy(LOSING_SEED) });
    const { session } = await open(h);
    const early = await h.callError({
      type: "wallet.refill",
      sessionId: session.id,
      idempotencyKey: "refill-01",
    });
    expect(early.code).toBe("REFILL_NOT_ALLOWED");
    const { round } = await h.call<"round.play">({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: COIN, // stake 100 = whole balance
    });
    await h.call<"round.complete">({
      type: "round.complete",
      sessionId: session.id,
      roundId: round.id,
    });
    const refill = await h.call<"wallet.refill">({
      type: "wallet.refill",
      sessionId: session.id,
      idempotencyKey: "refill-02",
    });
    expect(refill.balance).toBe(100n);
    expect(refill.entry.kind).toBe("grant");
  });
});

describe("idempotency", () => {
  it("replays the stored response for a repeated key and debits once", async () => {
    const h = await harness({ entropy: scriptedEntropy(WINNING_SEED, LOSING_SEED) });
    const { session } = await open(h);
    const first = await play(h, session.id, "same-key-1");
    const second = await play(h, session.id, "same-key-1");
    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.outcome).toEqual(first.outcome);
    const { entries } = await ledger(h, session.id);
    expect(entries.filter((e) => e.kind === "debit")).toHaveLength(1);
  });

  it("does not publish events again for a replay", async () => {
    const h = await harness();
    const { session } = await open(h);
    await play(h, session.id, "same-key-1");
    const count = h.events.length;
    await play(h, session.id, "same-key-1");
    expect(h.events).toHaveLength(count);
  });

  it("rejects a reused key with a different request", async () => {
    const h = await harness();
    const { session } = await open(h);
    await play(h, session.id, "same-key-1", 5);
    const { outcome } = await play(h, session.id, "same-key-1", 10);
    expect(!outcome.ok && outcome.error.code).toBe("IDEMPOTENCY_CONFLICT");
  });

  it("replays stored business errors too", async () => {
    const h = await harness();
    const { session } = await open(h);
    const first = await play(h, session.id, "bad-stake-1", 3);
    const second = await play(h, session.id, "bad-stake-1", 3);
    expect(second.replayed).toBe(true);
    expect(second.outcome).toEqual(first.outcome);
    const { rounds } = await h.call<"history.list">({
      type: "history.list",
      sessionId: session.id,
    });
    expect(rounds).toHaveLength(1);
  });
});

describe("free spins feature", () => {
  it("plays the feature step by step and credits the total once at settlement", async () => {
    const h = await harness({ entropy: scriptedEntropy(FEATURE_SEED) });
    const { session } = await open(h);
    const started = await h.call<"round.play">({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: COIN,
    });
    expect(started.round.state).toBe("FEATURE_ACTIVE");
    expect(started.balance).toBe(GRANT - STAKE); // nothing credited yet
    const blocked = await play(h, session.id, "key-0002");
    expect(!blocked.outcome.ok && blocked.outcome.error.code).toBe("ROUND_IN_PROGRESS");

    const settled = await finishFeature(h, session.id, started.round);
    expect(settled.state).toBe("SETTLED");
    expect(settled.feature?.remaining).toBe(0);
    expect(settled.spins).toHaveLength(1 + (settled.feature?.played ?? 0));
    expect(settled.spins.slice(1).every((s) => s.mode === "free" && s.multiplier === 2)).toBe(true);
    expect(settled.winCoins).toBe(settled.spins.reduce((sum, s) => sum + s.winCoins, 0));
    // The service, stepping and persisting each spin, reproduces the reference round exactly.
    expect(settled.winCoins).toBe(expectedRoundWin(FEATURE_SEED));

    const { entries, balance } = await ledger(h, session.id);
    expect(entries.filter((e) => e.kind === "credit")).toHaveLength(settled.win > 0n ? 1 : 0);
    expect(balance).toBe(GRANT - STAKE + settled.win);
    expectLedgerBalanced(entries, balance);
    expect(settled.history.filter((t) => t.event === "freeSpin")).toHaveLength(
      settled.feature?.played ?? -1,
    );
  });

  it("replays a repeated free spin key instead of playing another spin", async () => {
    const h = await harness({ entropy: scriptedEntropy(FEATURE_SEED) });
    const { session } = await open(h);
    const { round } = await h.call<"round.play">({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: COIN,
    });
    const request = {
      type: "round.freeSpin",
      sessionId: session.id,
      roundId: round.id,
      idempotencyKey: "free-key-1",
    } as const;
    const a = await h.raw(request);
    const b = await h.raw(request);
    expect(b.replayed).toBe(true);
    expect(b.outcome).toEqual(a.outcome);
    const { rounds } = await h.call<"history.list">({
      type: "history.list",
      sessionId: session.id,
    });
    expect(rounds[0]?.spins).toHaveLength(2);
  });

  it("refuses free spins for a round without an active feature", async () => {
    const h = await harness({ entropy: scriptedEntropy(LOSING_SEED) });
    const { session } = await open(h);
    const { round } = await h.call<"round.play">({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: COIN,
    });
    const error = await h.callError({
      type: "round.freeSpin",
      sessionId: session.id,
      roundId: round.id,
      idempotencyKey: "free-key-1",
    });
    expect(error.code).toBe("ROUND_STATE");
    const other = await h.callError({
      type: "round.freeSpin",
      sessionId: session.id,
      roundId: "round_999",
      idempotencyKey: "free-key-2",
    });
    expect(other.code).toBe("ROUND_NOT_FOUND");
  });

  it("recovers a feature after a restart on the same IndexedDB database", async () => {
    const factory = new IDBFactory();
    const env = { factory, keyRange: IDBKeyRange };
    const first = await harness({
      store: await IndexedDbStore.open(env, "restart"),
      entropy: scriptedEntropy(FEATURE_SEED),
    });
    const { session } = await open(first);
    const { round } = await first.call<"round.play">({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: COIN,
    });
    await first.call<"round.freeSpin">({
      type: "round.freeSpin",
      sessionId: session.id,
      roundId: round.id,
      idempotencyKey: "free-key-1",
    });
    first.store.close(); // the page (and its worker) goes away mid-feature

    const second = await harness({ store: await IndexedDbStore.open(env, "restart") });
    const reopened = await open(second, session.resumeToken);
    expect(reopened.resumed).toBe(true);
    expect(reopened.openRound?.state).toBe("FEATURE_ACTIVE");
    expect(reopened.openRound?.spins).toHaveLength(2);
    const settled = await finishFeature(second, session.id, reopened.openRound as RoundView);
    expect(settled.winCoins).toBe(expectedRoundWin(FEATURE_SEED));
    const { entries, balance } = await ledger(second, session.id);
    expectLedgerBalanced(entries, balance);
    second.store.close();
  });
});

describe("faults", () => {
  it("wallet-unavailable rejects the round without a debit", async () => {
    const h = await harness();
    const { session } = await open(h);
    h.faults.arm({ kind: "wallet-unavailable", times: 1 });
    const { outcome } = await play(h, session.id, "key-0001");
    expect(!outcome.ok && outcome.error.code).toBe("WALLET_UNAVAILABLE");
    expect((await ledger(h, session.id)).balance).toBe(GRANT);
    const next = await play(h, session.id, "key-0002");
    expect(next.outcome.ok).toBe(true);
  });

  it("storage-failure rolls back the whole play; the same key then succeeds once", async () => {
    const h = await harness({ entropy: scriptedEntropy(WINNING_SEED) });
    const { session } = await open(h);
    const eventsBefore = h.events.length;
    h.faults.arm({ kind: "storage-failure", times: 1 });
    const failed = await play(h, session.id, "key-0001");
    expect(!failed.outcome.ok && failed.outcome.error).toMatchObject({
      code: "STORAGE_FAILURE",
      retryable: true,
    });
    // Nothing persisted, nothing published (except the fault notice itself).
    expect((await ledger(h, session.id)).entries).toHaveLength(1);
    expect(
      (await h.call<"history.list">({ type: "history.list", sessionId: session.id })).rounds,
    ).toEqual([]);
    expect(h.events.slice(eventsBefore).map((e) => e.type)).toEqual(["fault.triggered"]);

    const retried = await play(h, session.id, "key-0001");
    expect(retried.replayed).toBe(false);
    expect(retried.outcome.ok).toBe(true);
    const { entries, balance } = await ledger(h, session.id);
    expect(entries.filter((e) => e.kind === "debit")).toHaveLength(1);
    expectLedgerBalanced(entries, balance);
  });

  it("operator void refunds a feature round's stake", async () => {
    const h = await harness({ entropy: scriptedEntropy(FEATURE_SEED) });
    const { session } = await open(h);
    const { round } = await h.call<"round.play">({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: COIN,
    });
    const voided = await h.call<"debug.voidRound">({
      type: "debug.voidRound",
      sessionId: session.id,
      roundId: round.id,
    });
    expect(voided.round.state).toBe("VOIDED");
    expect(voided.balance).toBe(GRANT);
    expect((await open(h, session.resumeToken)).openRound).toBeNull();
    const again = await h.callError({
      type: "debug.voidRound",
      sessionId: session.id,
      roundId: round.id,
    });
    expect(again.code).toBe("ROUND_STATE");
  });

  it("refuses debug operations when faults are disabled", async () => {
    const h = await harness({ allowFaults: false });
    const { session } = await open(h);
    const fault = await h.callError({
      type: "debug.fault",
      fault: { kind: "drop-response", times: 1 },
    });
    expect(fault.code).toBe("DEBUG_DISABLED");
    const voided = await h.callError({
      type: "debug.voidRound",
      sessionId: session.id,
      roundId: "r",
    });
    expect(voided.code).toBe("DEBUG_DISABLED");
    const forced = await h.callError({ type: "debug.forceScatter" });
    expect(forced.code).toBe("DEBUG_DISABLED");
    expect(() => {
      h.faults.arm({ kind: "storage-failure", times: 1 });
    }).toThrow();
  });
});

describe("forced scatter (testing aid)", () => {
  const play = (h: Harness, sessionId: string, key: string, coin = COIN) =>
    h.call<"round.play">({ type: "round.play", sessionId, idempotencyKey: key, coinValue: coin });

  it("picks a seed that triggers free spins, for the next round only", async () => {
    // Entropy offers two seeds that do not trigger, then one that does, then a losing one.
    const h = await harness({
      entropy: scriptedEntropy(LOSING_SEED, WINNING_SEED, FEATURE_SEED, LOSING_SEED),
    });
    const { session } = await open(h);
    expect(await h.call<"debug.forceScatter">({ type: "debug.forceScatter" })).toEqual({
      armed: true,
    });
    const { round } = await play(h, session.id, "key-0001");
    expect(round.forced).toBe("scatter");
    expect(round.state).toBe("FEATURE_ACTIVE");
    expect(round.feature?.awarded).toBeGreaterThan(0);
    // The stake is debited as for any round.
    expect(round.stake).toBe(BigInt(COIN * 20));

    // The round is an ordinary spin of the reels: the same seed replays it exactly.
    const replay = playRound(model, new Xoshiro128StarStar(FEATURE_SEED));
    expect(round.spins[0]?.stops).toEqual(replay.baseSpin.stops);

    // Finish the feature, then the next round is not forced.
    let current = round;
    while (current.state === "FEATURE_ACTIVE") {
      current = (
        await h.call<"round.freeSpin">({
          type: "round.freeSpin",
          sessionId: session.id,
          roundId: round.id,
          idempotencyKey: `free-${current.spins.length}`,
        })
      ).round;
    }
    await h.call<"round.complete">({
      type: "round.complete",
      sessionId: session.id,
      roundId: round.id,
    });
    const next = (await play(h, session.id, "key-0002")).round;
    expect(next.forced).toBeUndefined();
    expect(next.feature).toBeNull();
  });

  it("stays armed when the round is rejected before the debit", async () => {
    // A fresh state on every draw, like real entropy (seeded, so the test is deterministic).
    let next = 1;
    const h = await harness({
      entropy: {
        words: () =>
          [...Xoshiro128StarStar.fromSeed(next++).getState()] as [number, number, number, number],
      },
    });
    const { session } = await open(h);
    await h.call<"debug.forceScatter">({ type: "debug.forceScatter" });
    const rejected = await h.callError({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: 3,
    });
    expect(rejected.code).toBe("INVALID_STAKE");
    const { round } = await play(h, session.id, "key-0002");
    expect(round.forced).toBe("scatter");
    expect(round.feature?.awarded).toBeGreaterThan(0);
  });
});

describe("configuration versions", () => {
  const edited = (): GameConfig => ({
    ...(canonicalConfigJson() as GameConfig),
    version: 2,
    title: "Lucky Garage (edited)",
  });

  it("hashes canonical JSON independently of key order", async () => {
    const a = { b: 1, a: [{ y: 2, x: 1 }] };
    const b = { a: [{ x: 1, y: 2 }], b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(await configHash(a)).toBe(await configHash(b));
    expect(await configHash(a)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects invalid configs with their issue codes", async () => {
    const h = await harness();
    const bad = { ...(canonicalConfigJson() as GameConfig), paylines: [] };
    const error = await h.callError({ type: "config.save", config: bad });
    expect(error.code).toBe("CONFIG_INVALID");
    expect(error.message).toContain("schema.too_small at paylines");
  });

  it("saves, lists, activates and uses a new version", async () => {
    const h = await harness();
    const saved = await h.call<"config.save">({ type: "config.save", config: edited() });
    const again = await h.call<"config.save">({ type: "config.save", config: edited() });
    expect(again.summary.hash).toBe(saved.summary.hash);
    const list = await h.call<"config.list">({ type: "config.list" });
    expect(list.versions.map((v) => v.source).sort()).toEqual(["bundled", "studio"]);
    expect(list.activeHash).not.toBe(saved.summary.hash);

    await h.call<"config.activate">({ type: "config.activate", hash: saved.summary.hash });
    expect(h.events.some((e) => e.type === "config.activated")).toBe(true);
    const { session, config } = await open(h);
    expect(config.summary.hash).toBe(saved.summary.hash);
    const { round } = await h.call<"round.play">({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: COIN,
    });
    expect(round.configHash).toBe(saved.summary.hash);
    expect(round.configVersion).toBe(2);
  });

  it("blocks activation while any round is open", async () => {
    const h = await harness();
    const saved = await h.call<"config.save">({ type: "config.save", config: edited() });
    const { session } = await open(h);
    const { round } = await h.call<"round.play">({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: COIN,
    });
    const locked = await h.callError({ type: "config.activate", hash: saved.summary.hash });
    expect(locked.code).toBe("CONFIG_LOCKED");
    await h.call<"round.complete">({
      type: "round.complete",
      sessionId: session.id,
      roundId: round.id,
    });
    await h.call<"config.activate">({ type: "config.activate", hash: saved.summary.hash });
  });

  it("reports an unknown hash", async () => {
    const h = await harness();
    expect((await h.callError({ type: "config.activate", hash: "nope" })).code).toBe(
      "CONFIG_NOT_FOUND",
    );
    expect((await h.callError({ type: "config.get", hash: "nope" })).code).toBe("CONFIG_NOT_FOUND");
  });

  it("keeps the bundled config immutable and returns it by hash", async () => {
    const h = await harness();
    const { activeHash } = await h.call<"config.list">({ type: "config.list" });
    const got = await h.call<"config.get">({ type: "config.get", hash: activeHash });
    expect(got.config).toEqual(CANONICAL_CONFIG);
  });
});

describe("ledger invariant (property)", () => {
  type Action = "play" | "free" | "complete" | "refill" | "storageFault" | "walletFault" | "replay";

  it("always balances under random sequences of actions and faults", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.constantFrom<Action>(
            "play",
            "free",
            "complete",
            "refill",
            "storageFault",
            "walletFault",
            "replay",
          ),
          {
            minLength: 5,
            maxLength: 40,
          },
        ),
        fc.array(fc.constantFrom(LOSING_SEED, WINNING_SEED, FEATURE_SEED), {
          minLength: 1,
          maxLength: 10,
        }),
        async (actions, seeds) => {
          const h = await harness({ entropy: scriptedEntropy(...seeds), grantCredits: 5 });
          const { session } = await open(h);
          let key = 0;
          let lastKey = "k-00000000";
          let openRound: RoundView | null = null;
          for (const action of actions) {
            switch (action) {
              case "play": {
                key += 1;
                lastKey = `k-${String(key).padStart(8, "0")}`;
                const { outcome } = await play(h, session.id, lastKey);
                if (outcome.ok) openRound = (outcome.body as { round: RoundView }).round;
                break;
              }
              case "replay":
                await play(h, session.id, lastKey);
                break;
              case "free":
                if (openRound?.state === "FEATURE_ACTIVE") {
                  key += 1;
                  const { outcome } = await h.raw({
                    type: "round.freeSpin",
                    sessionId: session.id,
                    roundId: openRound.id,
                    idempotencyKey: `f-${String(key).padStart(8, "0")}`,
                  });
                  if (outcome.ok) openRound = (outcome.body as { round: RoundView }).round;
                }
                break;
              case "complete":
                if (openRound !== null) {
                  const { outcome } = await h.raw({
                    type: "round.complete",
                    sessionId: session.id,
                    roundId: openRound.id,
                  });
                  if (outcome.ok) openRound = null;
                }
                break;
              case "refill":
                key += 1;
                await h.raw({
                  type: "wallet.refill",
                  sessionId: session.id,
                  idempotencyKey: `r-${String(key).padStart(8, "0")}`,
                });
                break;
              case "storageFault":
                h.faults.arm({ kind: "storage-failure", times: 1 });
                break;
              case "walletFault":
                h.faults.arm({ kind: "wallet-unavailable", times: 1 });
                break;
            }
          }
          h.faults.clear();
          const { entries, balance } = await ledger(h, session.id);
          expectLedgerBalanced(entries, balance);
          // Every debit belongs to exactly one round, and every round has at most one debit.
          const debits = entries.filter((e) => e.kind === "debit").map((e) => e.roundId);
          expect(new Set(debits).size).toBe(debits.length);
          const { rounds } = await h.call<"history.list">({
            type: "history.list",
            sessionId: session.id,
            limit: 200,
          });
          for (const round of rounds) {
            const debited = debits.includes(round.id);
            expect(debited).toBe(!["REJECTED"].includes(round.state));
            const credits = entries.filter((e) => e.kind === "credit" && e.roundId === round.id);
            const settled = round.state === "SETTLED" || round.state === "CLOSED";
            expect(credits.reduce((s, e) => s + e.amount, 0n)).toBe(settled ? round.win : 0n);
          }
        },
      ),
      { numRuns: 40, seed: 20261202 },
    );
  });
});

describe("sticky wilds (ADR-0060)", () => {
  const stickyConfig = (): GameConfig => {
    const base = canonicalConfigJson() as GameConfig;
    return {
      ...base,
      version: 3,
      title: "Lucky Garage (sticky wilds)",
      features: { freeSpins: { ...base.features.freeSpins, stickyWilds: true } },
    };
  };

  it("holds landed wilds from spin to spin and matches the reference round", async () => {
    const h = await harness({ entropy: scriptedEntropy(FEATURE_SEED) });
    const saved = await h.call<"config.save">({ type: "config.save", config: stickyConfig() });
    await h.call<"config.activate">({ type: "config.activate", hash: saved.summary.hash });
    const { session } = await open(h);
    const started = await h.call<"round.play">({
      type: "round.play",
      sessionId: session.id,
      idempotencyKey: "key-0001",
      coinValue: COIN,
    });
    expect(started.round.state).toBe("FEATURE_ACTIVE");
    expect(started.round.feature?.sticky).toBeUndefined(); // base-game wilds are not held

    const settled = await finishFeature(h, session.id, started.round);
    const wild = CANONICAL_CONFIG.symbols.find((s) => s.kind === "wild")?.id;
    const free = settled.spins.slice(1);
    let held = new Set<string>();
    for (const spin of free) {
      // Each spin holds exactly the wilds visible after the spins before it.
      expect(new Set((spin.sticky ?? []).map(([r, w]) => `${r}:${w}`))).toEqual(held);
      for (const [reel, row] of spin.sticky ?? []) expect(spin.window[reel]?.[row]).toBe(wild);
      spin.window.forEach((column, reel) => {
        column.forEach((id, row) => {
          if (id === wild) held = new Set([...held, `${reel}:${row}`]);
        });
      });
    }
    expect(new Set((settled.feature?.sticky ?? []).map(([r, w]) => `${r}:${w}`))).toEqual(held);
    expect(held.size).toBeGreaterThan(0); // this round does exercise held wilds

    // Stepping and persisting each spin reproduces the reference round exactly.
    const reference = playRound(
      compileModel(assertValidConfig(stickyConfig())),
      new Xoshiro128StarStar(FEATURE_SEED),
    );
    expect(settled.winCoins).toBe(reference.totalWin);
    const { entries, balance } = await ledger(h, session.id);
    expectLedgerBalanced(entries, balance);
  });
});
