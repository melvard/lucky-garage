import type { TraceEntry } from "@lucky-garage/client";
import type { LedgerEntry, Minor, RoundView } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import { InspectorLog, checkConsistency, stats } from "../src/index.js";

const m = (n: number) => BigInt(n) as Minor;
let seq = 0;
const entry = (
  kind: LedgerEntry["kind"],
  amount: number,
  balanceAfter: number,
  roundId: string | null = null,
): LedgerEntry => {
  seq += 1;
  return {
    id: `l${String(seq)}`,
    sessionId: "s",
    seq,
    kind,
    amount: m(amount),
    balanceAfter: m(balanceAfter),
    roundId,
    at: seq,
  };
};
const round = (
  id: string,
  state: RoundView["state"],
  stake: number,
  win: number,
  createdAt = 1,
): RoundView =>
  ({ id, sessionId: "s", state, stake: m(stake), win: m(win), createdAt }) as unknown as RoundView;

function session() {
  seq = 0;
  const ledger = [
    entry("grant", 1000, 1000),
    entry("debit", -20, 980, "r1"),
    entry("credit", 50, 1030, "r1"),
    entry("debit", -20, 1010, "r2"),
    entry("debit", -20, 990, "r3"),
    entry("refund", 20, 1010, "r3"),
  ];
  const rounds = [
    round("r1", "CLOSED", 20, 50),
    round("r2", "CLOSED", 20, 0),
    round("r3", "VOIDED", 20, 0),
    round("r4", "REJECTED", 20, 0),
  ];
  return { ledger, rounds, balance: m(1010) };
}

const failed = (input: Parameters<typeof checkConsistency>[0]) =>
  checkConsistency(input)
    .checks.filter((c) => !c.ok)
    .map((c) => c.id);

describe("consistency check", () => {
  it("accepts a consistent session", () => {
    const r = checkConsistency({ ...session(), client: { state: "IDLE", balance: m(1010) } });
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("detects a broken chain, a wrong balance and a gap", () => {
    const s = session();
    const ledger = [...s.ledger];
    ledger[2] = { ...ledger[2]!, balanceAfter: m(1031) };
    expect(failed({ ...s, ledger })).toContain("ledger-chain");
    expect(failed({ ...s, balance: m(999) })).toEqual(["ledger-balance"]);
    expect(failed({ ...s, ledger: s.ledger.filter((e) => e.seq !== 4) })).toContain("ledger-chain");
  });

  it("detects a double debit, a missing credit, a credited rejection and a missing refund", () => {
    const s = session();
    const extra = { ...s.ledger[3]!, id: "x", seq: 7, at: 7, balanceAfter: m(990), amount: m(-20) };
    const doubled = [...s.ledger, extra];
    expect(failed({ ...s, ledger: doubled, balance: m(990) })).toEqual(["round-ledger"]);
    const noCredit = [round("r1", "CLOSED", 20, 70), ...s.rounds.slice(1)];
    expect(failed({ ...s, rounds: noCredit })).toEqual(["round-ledger"]);
    const rejectedPaid = s.rounds.map((r) => (r.id === "r2" ? round("r2", "REJECTED", 20, 0) : r));
    expect(failed({ ...s, rounds: rejectedPaid })).toEqual(["round-ledger"]);
    const notRefunded = s.ledger.slice(0, 5);
    expect(failed({ ...s, ledger: notRefunded, balance: m(990) })).toEqual(["round-ledger"]);
  });

  it("allows one open round, not two, and checks the client when idle", () => {
    const s = session();
    const open = [...s.rounds, round("r5", "FEATURE_ACTIVE", 20, 0, 9)];
    const ledger = [
      ...s.ledger,
      { ...s.ledger[3]!, id: "y", seq: 7, at: 7, roundId: "r5", balanceAfter: m(990) },
    ];
    expect(failed({ ledger, rounds: open, balance: m(990) })).toEqual([]);
    expect(
      failed({ ledger, rounds: [...open, round("r6", "SETTLED", 20, 0, 10)], balance: m(990) }),
    ).toContain("single-open-round");
    expect(
      failed({ ledger, rounds: open, balance: m(990), client: { state: "IDLE", balance: m(990) } }),
    ).toEqual(["client-agrees"]);
    expect(failed({ ...s, client: { state: "ERROR", balance: m(1010) } })).toEqual([
      "client-agrees",
    ]);
    expect(failed({ ...s, client: { state: "IDLE", balance: m(1000) } })).toEqual([
      "client-agrees",
    ]);
  });

  it("judges only rounds inside the ledger window", () => {
    const s = session();
    // Window starting at entry #4: round r1 (created before) is not judged.
    const window = s.ledger.slice(3);
    const rounds = s.rounds.map((r) =>
      r.id === "r1" ? { ...r, createdAt: 0 } : { ...r, createdAt: 4 },
    );
    expect(failed({ ledger: window, rounds, balance: m(1010) })).toEqual([]);
  });
});

describe("inspector log", () => {
  const t = (diagnostic: unknown, at = 0): TraceEntry =>
    ({ source: "transport", at, diagnostic }) as TraceEntry;
  const ev = (event: unknown, at = 0): TraceEntry =>
    ({ source: "service", at, event }) as TraceEntry;

  it("pairs requests with responses, service handling and duplicates", () => {
    const log = new InspectorLog();
    log.add(t({ type: "sent", reqId: "a", requestType: "round.play", at: 1, body: { k: 1 } }));
    log.add(
      ev({
        type: "request.handled",
        reqId: "a",
        requestType: "round.play",
        ok: true,
        durationMs: 3,
        replayed: false,
      }),
    );
    log.add(
      ev({
        type: "request.handled",
        reqId: "a~dup1",
        requestType: "round.play",
        ok: true,
        durationMs: 1,
        replayed: true,
      }),
    );
    log.add(
      t({
        type: "received",
        reqId: "a",
        requestType: "round.play",
        at: 9,
        ok: true,
        body: {},
        latencyMs: 8,
      }),
    );
    log.add(t({ type: "ignored", reqId: "a~dup1", reason: "duplicate-or-late", at: 10 }));
    const a = log.requests.get("a");
    expect(a).toMatchObject({
      status: "ok",
      latencyMs: 8,
      service: { durationMs: 3, replayed: false },
    });
    expect(log.requests.get("a~dup1")).toMatchObject({
      copyOf: "a",
      type: "round.play",
      body: { k: 1 },
      ignoredResponses: 1,
      service: { replayed: true },
    });
    expect(log.ignoredMessages).toBe(1);
    expect(log.latencyStats()).toEqual([
      {
        type: "round.play",
        roundTrip: { count: 1, p50: 8, p95: 8, max: 8 },
        service: stats([3, 1]),
      },
    ]);
    expect(log.timeline.map((i) => i.kind)).toEqual([
      "sent",
      "handled",
      "handled",
      "received",
      "ignored",
    ]);
    expect(log.timeline[2]?.summary).toContain("(replayed)");
  });

  it("tracks timeouts, faults, round states and the client state; stays bounded", () => {
    const log = new InspectorLog({ timeline: 5, rounds: 2 });
    log.add(t({ type: "sent", reqId: "b", requestType: "round.play", at: 1, body: {} }));
    log.add(t({ type: "timeout", reqId: "b", requestType: "round.play", at: 2 }));
    log.add(ev({ type: "fault.triggered", kind: "drop-response", at: 2 }));
    for (const id of ["r1", "r2", "r3"])
      log.add(
        ev({
          type: "round.transition",
          sessionId: "s",
          roundId: id,
          from: "CREATED",
          to: "VALIDATED",
          event: "validate",
          at: 3,
        }),
      );
    log.add({
      source: "client",
      at: 4,
      transition: { from: "IDLE", to: "REQUESTING", event: "spin", at: 4 },
    });
    expect(log.requests.get("b")?.status).toBe("timeout");
    expect(log.timeouts).toBe(1);
    expect(log.faultsTriggered).toBe(1);
    expect([...log.rounds.keys()]).toEqual(["r2", "r3"]);
    expect(log.clientState).toBe("REQUESTING");
    expect(log.timeline).toHaveLength(5);
    expect(log.timeline.at(-1)?.summary).toBe("IDLE → REQUESTING (spin)");
    expect(log.timeline.find((i) => i.kind === "fault")?.level).toBe("error");
  });
});
