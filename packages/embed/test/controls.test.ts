import type { ControllerSnapshot } from "@lucky-garage/client";
import { CANONICAL_CONFIG, minor } from "@lucky-garage/domain";
import type { ConfigSnapshot, RoundView } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import { controlsState, stepCoinValue, tokenStore } from "../src/index.js";

const config: ConfigSnapshot = {
  summary: {
    hash: "h",
    id: CANONICAL_CONFIG.id,
    version: 1,
    title: "t",
    savedAt: 0,
    source: "bundled",
    warnings: [],
  },
  config: CANONICAL_CONFIG,
};

const snap = (overrides: Partial<ControllerSnapshot>): ControllerSnapshot => ({
  state: "IDLE",
  session: null,
  config,
  balance: minor(100_000),
  coinValue: 5,
  autoplay: null,
  round: null,
  lastError: null,
  ...overrides,
});

describe("controls state", () => {
  it("enables spin and bet changes only in IDLE", () => {
    expect(controlsState(snap({})).spin).toBe(true);
    for (const state of ["REQUESTING", "PRESENTING", "FEATURE_REQUESTING", "ERROR"] as const) {
      const c = controlsState(snap({ state }));
      expect([c.spin, c.betDown, c.betUp]).toEqual([false, false, false]);
    }
  });

  it("disables bet buttons at the ends of the range", () => {
    expect(controlsState(snap({ coinValue: 1 })).betDown).toBe(false);
    expect(controlsState(snap({ coinValue: 50 })).betUp).toBe(false);
    expect(controlsState(snap({ coinValue: 5 }))).toMatchObject({
      betDown: true,
      betUp: true,
      bet: "1.00",
    });
  });

  it("offers a refill only below the minimum bet, and disables spin when the bet is unaffordable", () => {
    const low = controlsState(snap({ balance: minor(19), coinValue: 1 }));
    expect(low).toMatchObject({ refill: true, spin: false });
    const enough = controlsState(snap({ balance: minor(50), coinValue: 5 }));
    expect(enough).toMatchObject({ refill: false, spin: false });
  });

  it("offers retry only in a recoverable error with a message", () => {
    const c = controlsState(
      snap({ state: "ERROR", lastError: { code: "TIMEOUT", message: "No response" } }),
    );
    expect(c).toMatchObject({ retry: true, error: "No response" });
  });

  it("does not show a settled win in the balance before it is presented", () => {
    const round = { state: "SETTLED", win: minor(300) } as unknown as RoundView;
    expect(
      controlsState(snap({ state: "PRESENTING", balance: minor(100_200), round })).balance,
    ).toBe("999.00");
    expect(
      controlsState(snap({ state: "AWAITING_ACK", balance: minor(100_200), round })).balance,
    ).toBe("1002.00");
  });
});

describe("coin value steps", () => {
  it("moves within the configured values", () => {
    const values = [1, 2, 5, 10];
    expect(stepCoinValue(values, 5, 1)).toBe(10);
    expect(stepCoinValue(values, 5, -1)).toBe(2);
    expect(stepCoinValue(values, 10, 1)).toBeNull();
    expect(stepCoinValue(values, 3, 1)).toBe(1);
  });
});

describe("resume token store", () => {
  it("namespaces tokens and survives unavailable storage", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
    } as unknown as Storage;
    tokenStore({ localStorage: storage }, "a").save("t1");
    expect(data.get("lucky-garage:a:resume")).toBe("t1");
    expect(tokenStore({ localStorage: storage }, "b").load()).toBeNull();

    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    } as unknown as Storage;
    const store = tokenStore({ localStorage: broken }, "a");
    store.save("t2");
    expect(store.load()).toBe("t2");
  });
});

describe("autoplay, turbo and sound controls", () => {
  it("disables spin and bet changes while autoplay runs, and offers stop", () => {
    const state = controlsState(
      snap({
        state: "PRESENTING",
        autoplay: { total: 10, played: 3, active: true, stopReason: null },
      }),
    );
    expect(state.spin).toBe(false);
    expect(state.betUp).toBe(false);
    expect(state.autoplay).toEqual({ enabled: true, running: true, remaining: 7 });
  });

  it("offers autoplay only from IDLE with an affordable bet", () => {
    expect(controlsState(snap({})).autoplay.enabled).toBe(true);
    expect(controlsState(snap({ state: "PRESENTING" })).autoplay.enabled).toBe(false);
    expect(controlsState(snap({ balance: minor(0) })).autoplay.enabled).toBe(false);
  });

  it("turbo is unavailable with reduced motion", () => {
    expect(
      controlsState(snap({}), { turbo: true, muted: false, reducedMotion: true }).turbo,
    ).toEqual({ enabled: false, on: false });
    expect(
      controlsState(snap({}), { turbo: true, muted: true, reducedMotion: false }),
    ).toMatchObject({ turbo: { enabled: true, on: true }, muted: true });
  });
});
