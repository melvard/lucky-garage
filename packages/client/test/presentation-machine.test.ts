import { describe, expect, it } from "vitest";
import {
  InvalidPresentationTransition,
  PRESENTATION_EVENTS,
  PRESENTATION_STATES,
  PresentationMachine,
  nextPresentationState,
} from "../src/index.js";
import type { PresentationState } from "../src/index.js";

const EXPECTED: Record<string, PresentationState> = {
  "BOOT load": "LOADING_ASSETS",
  "LOADING_ASSETS assetsLoaded": "CONNECTING",
  "CONNECTING connected": "IDLE",
  "CONNECTING recover": "RECOVERING",
  "RECOVERING resumeSettled": "PRESENTING",
  "RECOVERING resumeFeature": "FEATURE_INTRO",
  "IDLE spin": "REQUESTING",
  "REQUESTING result": "PRESENTING",
  "REQUESTING requestFailed": "IDLE",
  "PRESENTING presented": "AWAITING_ACK",
  "PRESENTING featureTriggered": "FEATURE_INTRO",
  "FEATURE_INTRO introDone": "FEATURE_REQUESTING",
  "FEATURE_REQUESTING result": "FEATURE_PRESENTING",
  "FEATURE_PRESENTING presented": "FEATURE_REQUESTING",
  "FEATURE_PRESENTING featureEnded": "FEATURE_OUTRO",
  "FEATURE_OUTRO outroDone": "AWAITING_ACK",
  "AWAITING_ACK acked": "IDLE",
  "ERROR retry": "CONNECTING",
};

describe("presentation state machine", () => {
  const pairs = PRESENTATION_STATES.flatMap((s) => PRESENTATION_EVENTS.map((e) => [s, e] as const));

  it.each(pairs)("%s + %s follows the documented table", (state, event) => {
    const expected =
      event === "fail" ? (state === "ERROR" ? undefined : "ERROR") : EXPECTED[`${state} ${event}`];
    if (expected === undefined) {
      expect(() => nextPresentationState(state, event)).toThrow(InvalidPresentationTransition);
    } else {
      expect(nextPresentationState(state, event)).toBe(expected);
    }
  });

  it("accepts spin input only in IDLE", () => {
    for (const state of PRESENTATION_STATES) {
      const accepts = (() => {
        try {
          nextPresentationState(state, "spin");
          return true;
        } catch {
          return false;
        }
      })();
      expect(accepts).toBe(state === "IDLE");
    }
  });

  it("records history with timestamps and publishes transitions", () => {
    let t = 0;
    const machine = new PresentationMachine(() => (t += 10));
    const seen: string[] = [];
    machine.transitions.subscribe((tr) => seen.push(`${tr.from}>${tr.to}`));
    machine.send("load");
    machine.send("assetsLoaded");
    machine.send("connected");
    expect(machine.state).toBe("IDLE");
    expect(machine.history.map((h) => h.at)).toEqual([10, 20, 30]);
    expect(seen).toEqual(["BOOT>LOADING_ASSETS", "LOADING_ASSETS>CONNECTING", "CONNECTING>IDLE"]);
    expect(() => machine.send("acked")).toThrow(InvalidPresentationTransition);
    expect(machine.state).toBe("IDLE");
  });

  it("distinguishes recoverable and fatal errors", () => {
    const machine = new PresentationMachine();
    machine.send("load");
    machine.send("fail", "recoverable");
    expect(machine.errorKind).toBe("recoverable");
    expect(machine.can("retry")).toBe(true);
    machine.send("retry");
    expect(machine.state).toBe("CONNECTING");
    expect(machine.errorKind).toBeNull();
    machine.send("fail", "fatal");
    expect(machine.can("retry")).toBe(false);
    expect(() => machine.send("retry")).toThrow(InvalidPresentationTransition);
    expect(machine.can("fail")).toBe(false);
  });

  it("bounds the in-memory history", () => {
    const machine = new PresentationMachine(() => 0, 3);
    machine.send("load");
    machine.send("assetsLoaded");
    machine.send("connected");
    machine.send("spin");
    expect(machine.history).toHaveLength(3);
    expect(machine.history[0]?.event).toBe("assetsLoaded");
  });
});

describe("displayBalance", () => {
  const base = {
    session: null,
    config: null,
    coinValue: 5,
    lastError: null,
    autoplay: null,
  };
  const round = (state: string) => ({ state, win: 300n }) as never;

  it("holds back a settled win while the result is being revealed", async () => {
    const { displayBalance } = await import("../src/index.js");
    for (const state of [
      "REQUESTING",
      "PRESENTING",
      "FEATURE_PRESENTING",
      "FEATURE_OUTRO",
      "RECOVERING",
    ] as const) {
      expect(
        displayBalance({ ...base, state, balance: 1300n as never, round: round("SETTLED") }),
      ).toBe(1000n);
    }
    for (const state of ["AWAITING_ACK", "IDLE"] as const) {
      expect(
        displayBalance({ ...base, state, balance: 1300n as never, round: round("SETTLED") }),
      ).toBe(1300n);
    }
    // During a feature nothing has been credited yet.
    expect(
      displayBalance({
        ...base,
        state: "FEATURE_PRESENTING",
        balance: 1000n as never,
        round: round("FEATURE_ACTIVE"),
      }),
    ).toBe(1000n);
  });
});
