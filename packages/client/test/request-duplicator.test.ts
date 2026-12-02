import { describe, expect, it } from "vitest";
import { RequestDuplicator } from "../src/index.js";

function fakePort() {
  const sent: unknown[] = [];
  return {
    sent,
    postMessage: (m: unknown) => sent.push(m),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
}

const request = (reqId: string, type: string) => ({
  protocol: 1,
  kind: "request",
  reqId,
  body: { type, idempotencyKey: "k-123456" },
});

describe("request duplicator", () => {
  it("forwards unchanged until armed", () => {
    const port = fakePort();
    const dup = new RequestDuplicator(port);
    dup.postMessage(request("a", "round.play"));
    expect(port.sent).toEqual([request("a", "round.play")]);
  });

  it("duplicates the next matching request once, with the same body and a new reqId", () => {
    const port = fakePort();
    const dup = new RequestDuplicator(port);
    dup.arm(["round.play"]);
    expect(dup.pending).toBe(1);
    dup.postMessage(request("a", "config.list"));
    dup.postMessage(request("b", "round.play"));
    dup.postMessage(request("c", "round.play"));
    expect(port.sent).toEqual([
      request("a", "config.list"),
      request("b", "round.play"),
      { ...request("b", "round.play"), reqId: "b~dup1" },
      request("c", "round.play"),
    ]);
    expect(dup.pending).toBe(0);
  });
});
