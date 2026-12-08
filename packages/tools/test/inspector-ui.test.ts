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
import { drawCallHistogram } from "../src/inspector/ui/draw-call-chart.js";
import { FramePanel, captureSummary, describeCall } from "../src/inspector/ui/frame-debugger.js";
import type { CapturedCallData, FrameCaptureData } from "../src/index.js";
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

  it("show draw calls per frame when the game measures them", async () => {
    const base = await loaded();
    const off = renderToStaticMarkup(
      createElement(PerformancePanel, { model: base, state: base.state }),
    );
    expect(off).toContain("Draw calls per frame");
    expect(off).toContain("not measured");
    base.dispose();

    const model = new InspectorModel({
      target: {
        ...target,
        renderStats: () => ({
          backend: "webgl",
          frames: 4,
          history: [12, 31, 12, 14],
          drawCalls: { last: 14, average: 17.25, max: 31 },
        }),
      },
    });
    expect(model.renderStats()?.drawCalls.max).toBe(31);
    const on = renderToStaticMarkup(createElement(PerformancePanel, { model, state: model.state }));
    expect(on).toContain("14 now · 17.3 avg · 31 peak");
    expect(on).toContain("Draw calls per frame, last 4 frames");
    expect(on).toContain("frames ago");
    expect(drawCallHistogram([12, 31, 12, 14])).toEqual([
      { calls: 12, frames: 2 },
      { calls: 14, frames: 1 },
      { calls: 31, frames: 1 },
    ]);
    model.dispose();
  });

  it("step through a captured frame (ADR-0062)", () => {
    const base = { masked: false, changed: null, snapshot: 0, vertices: 6, instances: 1 };
    const calls: CapturedCallData[] = [
      {
        ...base,
        index: 0,
        kind: "clear",
        method: "clear",
        mode: null,
        vertices: 0,
        instances: 0,
        primitives: 0,
        program: null,
        textures: [],
        blend: "normal",
        target: null,
        reasons: [],
      },
      {
        ...base,
        index: 1,
        kind: "draw",
        method: "drawElements",
        mode: "triangles",
        primitives: 2,
        program: 1,
        textures: [1, 2],
        blend: "normal",
        target: 3,
        reasons: ["first draw of the frame"],
      },
      {
        ...base,
        index: 2,
        kind: "draw",
        method: "drawElementsInstanced",
        mode: "triangles",
        instances: 10,
        primitives: 20,
        program: 2,
        textures: [4],
        blend: "add",
        target: null,
        reasons: ["render target changed", "shader changed"],
        changed: { x: 1, y: 2, width: 3, height: 4 },
        snapshot: 1,
      },
    ];
    const capture: FrameCaptureData = {
      width: 4,
      height: 2,
      calls,
      snapshots: [],
      drawCalls: 2,
      shaders: 2,
      textures: 3,
      offscreenTargets: 1,
      captureMs: 12.4,
    };
    expect(describeCall(calls[0] as CapturedCallData)).toBe("clear · screen");
    expect(describeCall(calls[1] as CapturedCallData)).toBe(
      "drawElements · 2 triangles · offscreen #3",
    );
    expect(describeCall(calls[2] as CapturedCallData)).toBe(
      "drawElementsInstanced · 20 triangles × 10 instances · screen",
    );
    expect(captureSummary(capture)).toEqual({
      clears: 1,
      triangles: 22,
      toScreen: 1,
      offscreen: 1,
    });

    const empty = new InspectorModel({ target });
    expect(empty.captureFrame()).toBeNull();
    const before = renderToStaticMarkup(
      createElement(FramePanel, { model: empty, state: empty.state }),
    );
    expect(before).toContain("Capture frame");
    empty.dispose();

    const model = new InspectorModel({ target: { ...target, captureFrame: () => capture } });
    expect(model.captureFrame()).toBe(capture);
    expect(model.lastCapture).toBe(capture);
    // A panel opened later shows the last capture, on its last call.
    const html = renderToStaticMarkup(createElement(FramePanel, { model, state: model.state }));
    expect(html).toContain("Capture again");
    expect(html).toContain("Call 3 of 3");
    expect(html).toContain("2 (1 to the screen, 1 offscreen)");
    expect(html).toContain("Textures bound");
    expect(html).toContain("render target changed; shader changed");
    model.dispose();
  });
});
