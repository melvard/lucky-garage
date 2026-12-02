import { PROTOCOL_VERSION, ServiceError } from "@lucky-garage/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PortTransport, ServiceClient } from "../src/index.js";
import type { MessagePortLike, TransportDiagnostic } from "../src/index.js";

/** A fake port: captures posted requests and lets the test deliver messages. */
function fakePort() {
  const listeners = new Set<(e: MessageEvent) => void>();
  const sent: { reqId: string; body: { type: string } }[] = [];
  const port: MessagePortLike = {
    postMessage: (m) => sent.push(m as (typeof sent)[number]),
    addEventListener: (_t, l) => listeners.add(l),
    removeEventListener: (_t, l) => listeners.delete(l),
  };
  const deliver = (data: unknown) => {
    for (const l of listeners) l({ data } as MessageEvent);
  };
  const respond = (reqId: string, body: unknown) => {
    deliver({ protocol: PROTOCOL_VERSION, kind: "response", reqId, ok: true, body });
  };
  return { port, sent, deliver, respond, listeners };
}

describe("PortTransport", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("correlates responses by request id, in any order", async () => {
    const { port, sent, respond } = fakePort();
    const t = new PortTransport(port);
    const a = t.request({ type: "config.list" });
    const b = t.request({ type: "config.get", hash: "x" });
    const [ra, rb] = sent;
    respond(rb?.reqId ?? "", "B");
    respond(ra?.reqId ?? "", "A");
    expect(await a).toBe("A");
    expect(await b).toBe("B");
    expect(sent[0]).toMatchObject({ protocol: PROTOCOL_VERSION, kind: "request" });
  });

  it("ignores duplicate and late responses", async () => {
    const { port, sent, respond } = fakePort();
    const t = new PortTransport(port, { timeoutMs: 100 });
    const diagnostics: TransportDiagnostic[] = [];
    t.diagnostics.subscribe((d) => diagnostics.push(d));
    const p = t.request({ type: "config.list" });
    const reqId = sent[0]?.reqId ?? "";
    respond(reqId, 1);
    respond(reqId, 2);
    expect(await p).toBe(1);

    const late = t.request({ type: "config.list" });
    const lateId = sent[1]?.reqId ?? "";
    vi.advanceTimersByTime(101);
    await expect(late).rejects.toMatchObject({ code: "TIMEOUT", retryable: true });
    respond(lateId, 3);
    expect(diagnostics.filter((d) => d.type === "ignored")).toHaveLength(2);
    expect(diagnostics.some((d) => d.type === "timeout")).toBe(true);
  });

  it("turns error responses into ServiceErrors", async () => {
    const { port, sent, deliver } = fakePort();
    const t = new PortTransport(port);
    const p = t.request({ type: "config.list" });
    deliver({
      protocol: PROTOCOL_VERSION,
      kind: "response",
      reqId: sent[0]?.reqId,
      ok: false,
      error: { code: "CONFIG_LOCKED", message: "no", retryable: false },
    });
    const error: unknown = await p.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect(error).toMatchObject({ code: "CONFIG_LOCKED" });
  });

  it("forwards events and ignores malformed or foreign-protocol messages", () => {
    const { port, deliver } = fakePort();
    const t = new PortTransport(port);
    const events: unknown[] = [];
    const diagnostics: TransportDiagnostic[] = [];
    t.events.subscribe((e) => events.push(e));
    t.diagnostics.subscribe((d) => diagnostics.push(d));
    deliver({
      protocol: PROTOCOL_VERSION,
      kind: "event",
      event: { type: "fault.triggered", kind: "drop-response", at: 1 },
    });
    deliver({ nonsense: true });
    deliver({ protocol: 2, kind: "event", event: { type: "x" } });
    expect(events).toHaveLength(1);
    expect(diagnostics.map((d) => d.type === "ignored" && d.reason)).toEqual([
      "malformed",
      "protocol",
    ]);
  });

  it("rejects pending requests on close and refuses new ones", async () => {
    const { port, listeners } = fakePort();
    const t = new PortTransport(port);
    const p = t.request({ type: "config.list" });
    t.close();
    await expect(p).rejects.toMatchObject({ code: "TRANSPORT_CLOSED" });
    await expect(t.request({ type: "config.list" })).rejects.toMatchObject({
      code: "TRANSPORT_CLOSED",
    });
    expect(listeners.size).toBe(0);
    expect(t.pendingCount).toBe(0);
  });
});

describe("ServiceClient retry policy", () => {
  it("retries retryable failures with the same idempotency key and backoff", async () => {
    const bodies: unknown[] = [];
    let calls = 0;
    const transport = {
      request: (body: unknown) => {
        bodies.push(body);
        calls += 1;
        return calls < 3
          ? Promise.reject(new ServiceError("TIMEOUT", "slow"))
          : Promise.resolve({ round: null, balance: 0n });
      },
    } as unknown as ConstructorParameters<typeof ServiceClient>[0];
    const delays: number[] = [];
    const client = new ServiceClient(transport, {
      retry: { attempts: 3, baseDelayMs: 100 },
      sleep: (ms) => {
        delays.push(ms);
        return Promise.resolve();
      },
    });
    const retries: number[] = [];
    client.onRetry((e) => retries.push(e.attempt));
    await client.play("s1", 5, "fixed-key-1");
    expect(bodies).toHaveLength(3);
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
    expect(delays).toEqual([100, 200]);
    expect(retries).toEqual([1, 2]);
  });

  it("generates one key per action and reuses it across retries", async () => {
    const keys: string[] = [];
    let calls = 0;
    const transport = {
      request: (body: { idempotencyKey: string }) => {
        keys.push(body.idempotencyKey);
        calls += 1;
        return calls === 1
          ? Promise.reject(new ServiceError("STORAGE_FAILURE", "x"))
          : Promise.resolve({});
      },
    } as unknown as ConstructorParameters<typeof ServiceClient>[0];
    let n = 0;
    const client = new ServiceClient(transport, {
      sleep: () => Promise.resolve(),
      newKey: () => `key-${(n += 1)}`,
    });
    await client.play("s1", 5);
    await client.play("s1", 5);
    expect(keys).toEqual(["key-1", "key-1", "key-2"]);
  });

  it("does not retry non-retryable errors and gives up after the attempt limit", async () => {
    let calls = 0;
    const failing = (error: ServiceError) =>
      ({
        request: () => {
          calls += 1;
          return Promise.reject(error);
        },
      }) as unknown as ConstructorParameters<typeof ServiceClient>[0];
    const opts = { sleep: () => Promise.resolve(), retry: { attempts: 3, baseDelayMs: 1 } };
    await expect(
      new ServiceClient(failing(new ServiceError("INSUFFICIENT_FUNDS", "x")), opts).play("s", 5),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    expect(calls).toBe(1);
    calls = 0;
    await expect(
      new ServiceClient(failing(new ServiceError("TIMEOUT", "x")), opts).play("s", 5),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(calls).toBe(3);
  });
});
