import { CANONICAL_CONFIG, PROTOCOL_VERSION } from "@lucky-garage/domain";
import type { ServerMessage } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import { ManualClock, MemoryStore, createServiceHost, sequentialIds } from "../src/index.js";
import { LOSING_SEED, scriptedEntropy } from "./helpers.js";

function setup(allowFaults = true) {
  const sleeps: number[] = [];
  const host = createServiceHost({
    store: new MemoryStore(),
    bundledConfig: CANONICAL_CONFIG,
    allowFaults,
    clock: new ManualClock(),
    ids: sequentialIds(),
    entropy: scriptedEntropy(LOSING_SEED),
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
  });
  const send = async (body: unknown, protocol = PROTOCOL_VERSION, reqId = "r1") => {
    const out: ServerMessage[] = [];
    await host.receive({ protocol, kind: "request", reqId, body }, (m) => out.push(m));
    return {
      responses: out.filter((m) => m.kind === "response"),
      events: out.filter((m) => m.kind === "event"),
    };
  };
  return { host, send, sleeps };
}

describe("ServiceHost", () => {
  it("answers a valid request and reports it as handled", async () => {
    const { send } = setup();
    const { responses, events } = await send({ type: "config.list" });
    expect(responses).toHaveLength(1);
    expect(responses[0]).toMatchObject({ kind: "response", reqId: "r1", ok: true });
    expect(events[0]).toMatchObject({
      event: { type: "request.handled", requestType: "config.list", ok: true },
    });
  });

  it("rejects an unsupported protocol version", async () => {
    const { send } = setup();
    const { responses } = await send({ type: "config.list" }, 99);
    expect(responses[0]).toMatchObject({ ok: false, error: { code: "PROTOCOL_MISMATCH" } });
  });

  it("rejects malformed bodies with INVALID_REQUEST and ignores non-envelopes", async () => {
    const { host, send } = setup();
    const { responses } = await send({ type: "round.play", sessionId: "s", coinValue: "5" });
    expect(responses[0]).toMatchObject({ ok: false, error: { code: "INVALID_REQUEST" } });
    const out: unknown[] = [];
    await host.receive("garbage", (m) => out.push(m));
    expect(out).toEqual([]);
  });

  it("refuses debug requests when faults are not allowed", async () => {
    const { send } = setup(false);
    const { responses } = await send({
      type: "debug.fault",
      fault: { kind: "drop-response", times: 1 },
    });
    expect(responses[0]).toMatchObject({ ok: false, error: { code: "DEBUG_DISABLED" } });
  });

  it("drops, duplicates and delays responses only when armed", async () => {
    const { send, sleeps } = setup();
    await send({ type: "debug.fault", fault: { kind: "drop-response", times: 1 } });
    expect((await send({ type: "config.list" })).responses).toHaveLength(0);
    expect((await send({ type: "config.list" })).responses).toHaveLength(1);

    await send({ type: "debug.fault", fault: { kind: "duplicate-response", times: 1 } });
    expect((await send({ type: "config.list" })).responses).toHaveLength(2);

    await send({ type: "debug.fault", fault: { kind: "delay-response", times: 1, delayMs: 7000 } });
    expect((await send({ type: "config.list" })).responses).toHaveLength(1);
    expect(sleeps).toEqual([7000]);
  });

  it("publishes a fault.triggered event when a fault fires", async () => {
    const { host, send } = setup();
    const seen: string[] = [];
    host.service.onEvent((e) => seen.push(e.type));
    await send({ type: "debug.fault", fault: { kind: "drop-response", times: 1 } });
    await send({ type: "config.list" });
    expect(seen).toContain("fault.triggered");
  });

  it("reports pending faults and clears them", async () => {
    const { send } = setup();
    const armed = await send({ type: "debug.fault", fault: { kind: "storage-failure", times: 2 } });
    expect(armed.responses[0]).toMatchObject({
      ok: true,
      body: { enabled: true, pending: [{ kind: "storage-failure", times: 2 }] },
    });
    const cleared = await send({ type: "debug.clearFaults" });
    expect(cleared.responses[0]).toMatchObject({ ok: true, body: { pending: [] } });
  });
});
