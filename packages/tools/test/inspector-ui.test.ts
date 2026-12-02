/**
 * Render smoke tests of the inspector views (react-dom/server), fed with a
 * stub target and a few trace entries. Behaviour is covered by the scenario
 * integration tests (tests/integration/inspector.test.ts).
 */
import { createElement } from "react";
import type { FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ControllerSnapshot, TraceEntry } from "@lucky-garage/client";
import { CANONICAL_CONFIG } from "@lucky-garage/domain";
import type { ConfigSnapshot, LedgerEntry, Minor, RoundView } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import { InspectorApp, InspectorModel } from "../src/index.js";
import type { InspectorService, InspectorState, InspectorTarget } from "../src/index.js";
import {
  ConfigPanel,
  FaultsPanel,
  PerformancePanel,
  RequestsPanel,
  RoundsPanel,
  StatePanel,
  TimelinePanel,
  WalletPanel,
} from "../src/inspector/ui/panels.js";

const m = (n: number) => BigInt(n) as Minor;
const summary = {
  hash: "c".repeat(64),
  id: "lucky-garage",
  version: 1,
  title: "Lucky Garage",
  savedAt: 0,
  source: "bundled" as const,
  warnings: [],
};
const round = {
  id: "round_abc",
  sessionId: "session_1",
  configHash: summary.hash,
  configVersion: 1,
  state: "CLOSED",
  history: [{ from: "SETTLED", to: "CLOSED", event: "close", at: 5 }],
  coinValue: m(5),
  stake: m(100),
  stakeCoins: 20,
  spins: [
    {
      index: 0,
      mode: "base",
      stops: [1, 2, 3, 4, 5],
      window: [],
      lineWins: [],
      scatter: { count: 0, positions: [], pay: 0, freeSpinsAwarded: 0 },
      multiplier: 1,
      winCoins: 10,
      win: m(50),
      retrigger: "none",
      added: 0,
    },
  ],
  feature: null,
  winCoins: 10,
  win: m(50),
  createdAt: 4,
  updatedAt: 5,
} as unknown as RoundView;
const ledger: LedgerEntry[] = [
  {
    id: "l1",
    sessionId: "session_1",
    seq: 1,
    kind: "grant",
    amount: m(1000),
    balanceAfter: m(1000),
    roundId: null,
    at: 1,
  },
  {
    id: "l2",
    sessionId: "session_1",
    seq: 2,
    kind: "debit",
    amount: m(-100),
    balanceAfter: m(900),
    roundId: "round_abc",
    at: 4,
  },
  {
    id: "l3",
    sessionId: "session_1",
    seq: 3,
    kind: "credit",
    amount: m(50),
    balanceAfter: m(950),
    roundId: "round_abc",
    at: 5,
  },
];
const snapshot = {
  state: "IDLE",
  session: {
    id: "session_1",
    resumeToken: "token_123456",
    balance: m(950),
    openRoundId: null,
    createdAt: 0,
  },
  config: { summary, config: CANONICAL_CONFIG } as unknown as ConfigSnapshot,
  balance: m(950),
  coinValue: 5,
  round,
  lastError: null,
  autoplay: null,
} as unknown as ControllerSnapshot;

const service = {
  ledger: () => Promise.resolve({ entries: ledger, balance: m(950) }),
  history: () => Promise.resolve({ rounds: [round] }),
  configList: () => Promise.resolve({ versions: [summary], activeHash: summary.hash }),
} as unknown as InspectorService;

const trace: TraceEntry[] = [
  { source: "client", at: 1, transition: { from: "IDLE", to: "REQUESTING", event: "spin", at: 1 } },
  {
    source: "transport",
    at: 2,
    diagnostic: {
      type: "sent",
      reqId: "r1",
      requestType: "round.play",
      at: 2,
      body: { type: "round.play" },
    },
  },
  {
    source: "service",
    at: 3,
    event: {
      type: "request.handled",
      reqId: "r1",
      requestType: "round.play",
      ok: true,
      durationMs: 2,
      replayed: false,
    },
  },
  {
    source: "service",
    at: 3,
    event: {
      type: "round.transition",
      sessionId: "session_1",
      roundId: "round_abc",
      from: "VALIDATED",
      to: "DEBIT_RECORDED",
      event: "debit",
      at: 3,
    },
  },
  {
    source: "transport",
    at: 4,
    diagnostic: {
      type: "received",
      reqId: "r1",
      requestType: "round.play",
      at: 4,
      ok: true,
      body: {},
      latencyMs: 2,
    },
  },
];

const target: InspectorTarget = {
  snapshot,
  service,
  requestTimeoutMs: 5000,
  onState: () => () => undefined,
  onTrace: (listener) => {
    for (const e of trace) listener(e);
    return () => undefined;
  },
  spin: () => Promise.resolve(true),
  duplicateNextRequest: () => undefined,
  restart: () => Promise.resolve(),
};

async function loaded() {
  const model = new InspectorModel({
    target,
    schedule: (run) => {
      run();
      return () => undefined;
    },
  });
  await model.refresh();
  await model.checkConsistency();
  return model;
}

describe("inspector views", () => {
  it("render the shell", async () => {
    const model = await loaded();
    const html = renderToStaticMarkup(createElement(InspectorApp, { model }));
    expect(html).toContain("Architecture inspector");
    expect(html).toContain("Interrupted response");
    expect(html).toContain("Refresh mid-round");
    model.dispose();
  });

  it("render every panel with observed data", async () => {
    const model = await loaded();
    const props = { model, state: model.state };
    const panels: [FunctionComponent<{ model: InspectorModel; state: InspectorState }>, string][] =
      [
        [TimelinePanel, "IDLE → REQUESTING (spin)"],
        [RequestsPanel, "round.play"],
        [StatePanel, "DEBIT_RECORDED"],
        [RoundsPanel, "round_abc"],
        [WalletPanel, "✓ Consistent"],
        [ConfigPanel, "Lucky Garage v1"],
        [PerformancePanel, "Latency by request type"],
        [FaultsPanel, "Manual faults"],
      ];
    for (const [Panel, text] of panels) {
      const html = renderToStaticMarkup(createElement(Panel, props));
      expect(html, Panel.name).toContain(text);
    }
    expect(model.state.consistency?.report.ok).toBe(true);
    model.dispose();
  });
});
