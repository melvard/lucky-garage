import { ROUND_EVENTS, ROUND_STATES } from "@lucky-garage/domain";
import type { RoundState } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import {
  InvalidRoundTransition,
  ROUND_TRANSITIONS,
  applyRoundEvent,
  canTransition,
  nextRoundState,
} from "../src/index.js";

const EXPECTED: Record<string, RoundState> = {
  "CREATED validate": "VALIDATED",
  "CREATED reject": "REJECTED",
  "VALIDATED debit": "DEBIT_RECORDED",
  "VALIDATED reject": "REJECTED",
  "DEBIT_RECORDED outcome": "OUTCOME_RECORDED",
  "DEBIT_RECORDED void": "VOIDED",
  "OUTCOME_RECORDED settle": "SETTLED",
  "OUTCOME_RECORDED enterFeature": "FEATURE_ACTIVE",
  "OUTCOME_RECORDED void": "VOIDED",
  "FEATURE_ACTIVE freeSpin": "FEATURE_ACTIVE",
  "FEATURE_ACTIVE settle": "SETTLED",
  "FEATURE_ACTIVE void": "VOIDED",
  "SETTLED close": "CLOSED",
};

describe("round state machine", () => {
  const pairs = ROUND_STATES.flatMap((state) =>
    ROUND_EVENTS.map((event) => [state, event] as const),
  );

  it.each(pairs)("%s + %s follows the documented table", (state, event) => {
    const expected = EXPECTED[`${state} ${event}`];
    if (expected === undefined) {
      expect(canTransition(state, event)).toBe(false);
      expect(() => nextRoundState(state, event)).toThrow(InvalidRoundTransition);
    } else {
      expect(canTransition(state, event)).toBe(true);
      expect(nextRoundState(state, event)).toBe(expected);
    }
  });

  it("has exactly the documented transitions", () => {
    const count = Object.values(ROUND_TRANSITIONS).reduce(
      (n, row) => n + Object.keys(row).length,
      0,
    );
    expect(count).toBe(Object.keys(EXPECTED).length);
  });

  it("has terminal states CLOSED, REJECTED and VOIDED only", () => {
    const terminal = ROUND_STATES.filter((s) => Object.keys(ROUND_TRANSITIONS[s]).length === 0);
    expect(terminal.sort()).toEqual(["CLOSED", "REJECTED", "VOIDED"]);
  });

  it("reaches every state from CREATED", () => {
    const seen = new Set<RoundState>(["CREATED"]);
    const queue: RoundState[] = ["CREATED"];
    for (let s = queue.shift(); s !== undefined; s = queue.shift()) {
      for (const to of Object.values(ROUND_TRANSITIONS[s])) {
        if (!seen.has(to)) {
          seen.add(to);
          queue.push(to);
        }
      }
    }
    expect([...seen].sort()).toEqual([...ROUND_STATES].sort());
  });

  it("records every applied transition in the history", () => {
    let record = { state: "CREATED" as RoundState, history: [] as never[] };
    for (const [event, at] of [
      ["validate", 1],
      ["debit", 2],
      ["outcome", 3],
      ["settle", 4],
      ["close", 5],
    ] as const) {
      record = applyRoundEvent(record, event, at).record;
    }
    expect(record.state).toBe("CLOSED");
    expect(record.history.map((t: { event: string }) => t.event)).toEqual([
      "validate",
      "debit",
      "outcome",
      "settle",
      "close",
    ]);
  });
});
