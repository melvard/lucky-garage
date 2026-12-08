import { CANONICAL_CONFIG, minor } from "@lucky-garage/domain";
import type { RoundView, SpinRecord, SymbolId } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import { describeRoundEnd, describeSpin, winLabel, winPresentation } from "../src/index.js";

const id = (s: string) => s as SymbolId;

const spin: SpinRecord = {
  index: 0,
  mode: "base",
  stops: [0, 0, 0, 0, 0],
  window: [
    [id("gear"), id("nut"), id("car")],
    [id("gear"), id("tyre"), id("car")],
    [id("gear"), id("plug"), id("wild")],
    [id("oilcan"), id("plug"), id("nut")],
    [id("wrench"), id("plug"), id("nut")],
  ],
  lineWins: [
    { paylineId: 2, symbol: id("gear"), count: 3, pay: 30, withWild: false, positions: [] },
  ],
  scatter: { count: 0, positions: [], pay: 0, freeSpinsAwarded: 0 },
  multiplier: 1,
  winCoins: 30,
  win: minor(150),
  retrigger: "none",
  added: 0,
};

const round = (winCoins: number): RoundView => ({
  id: "r1",
  sessionId: "s1",
  configHash: "h",
  configVersion: 1,
  state: "SETTLED",
  history: [],
  coinValue: minor(5),
  stake: minor(100),
  stakeCoins: 20,
  spins: [spin],
  feature: null,
  winCoins,
  win: minor(winCoins * 5),
  createdAt: 0,
  updatedAt: 0,
});

describe("win presentation (no celebration of net losses)", () => {
  it.each([
    [0, "none"],
    [1, "returned"],
    [20, "returned"],
    [21, "win"],
    [199, "win"],
    [200, "big"],
  ] as const)("%i coins on a 20-coin stake is %s", (win, expected) => {
    expect(winPresentation(win, 20)).toBe(expected);
  });

  it("labels returns plainly", () => {
    expect(winLabel("returned", "0.40")).toBe("Returned 0.40");
    expect(winLabel("none", "0.00")).toBe("");
  });
});

describe("screen-reader descriptions", () => {
  it("describes the window, line wins and amount", () => {
    const text = describeSpin(spin, round(30), CANONICAL_CONFIG);
    expect(text).toContain("reel 1: Gear, Hex Nut, Vintage Roadster");
    expect(text).toContain("Line 2: 3 Gear.");
    expect(text).toContain("Spin win 1.50 credits.");
  });

  it("says how many wilds a free spin leaves held (sticky wilds)", () => {
    const feature = { awarded: 8, played: 3, remaining: 5, retriggers: 0, winCoins: 0 };
    const free: SpinRecord = { ...spin, index: 3, mode: "free", multiplier: 2 };
    const held = (sticky?: readonly (readonly [number, number])[]): string =>
      describeSpin(
        free,
        {
          ...round(30),
          state: "FEATURE_ACTIVE",
          feature: { ...feature, ...(sticky ? { sticky } : {}) },
        },
        CANONICAL_CONFIG,
      );
    expect(held([[2, 2]])).toContain("1 wild held in place. 5 free spins remaining.");
    expect(
      held([
        [2, 2],
        [0, 1],
      ]),
    ).toContain("2 wilds held in place.");
    expect(held()).not.toContain("held");
  });

  it("states a return below the bet as a return, not a win", () => {
    expect(describeRoundEnd(round(10), CANONICAL_CONFIG)).toBe(
      "Round over. 0.50 credits returned on a bet of 1.00.",
    );
    expect(describeRoundEnd(round(30), CANONICAL_CONFIG)).toBe(
      "Round over. Won 1.50 credits on a bet of 1.00.",
    );
    expect(describeRoundEnd(round(0), CANONICAL_CONFIG)).toBe(
      "Round over. No win. Bet 1.00 credits.",
    );
  });
});
