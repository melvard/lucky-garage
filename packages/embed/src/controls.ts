import { displayBalance } from "@lucky-garage/client";
import type { ControllerSnapshot } from "@lucky-garage/client";
import { formatCredits } from "@lucky-garage/domain";
import type { GameConfig } from "@lucky-garage/domain";

/**
 * What the player can do right now, derived from the controller snapshot.
 * Shared by the DOM accessibility layer and tests; the Pixi HUD applies the
 * same rules.
 */
export interface ControlsState {
  readonly spin: boolean;
  readonly betDown: boolean;
  readonly betUp: boolean;
  /** Shown only when the balance cannot cover the minimum bet. */
  readonly refill: boolean;
  /** Recoverable error: offer a retry. */
  readonly retry: boolean;
  readonly status: string;
  readonly balance: string;
  readonly bet: string;
  readonly error: string | null;
}

export function controlsState(snapshot: ControllerSnapshot): ControlsState {
  const config: GameConfig | undefined = snapshot.config?.config;
  const idle = snapshot.state === "IDLE";
  const values = config?.stake.coinValues ?? [];
  const coin = snapshot.coinValue ?? 0;
  const lines = config?.paylines.length ?? 0;
  const decimals = config?.stake.creditDecimals ?? 2;
  const bet = BigInt(coin) * BigInt(lines);
  const minimumBet = BigInt(values[0] ?? 0) * BigInt(lines);
  const balance = snapshot.balance;
  const shown = displayBalance(snapshot);
  const canAfford = balance !== null && balance >= bet;
  const fmt = (v: bigint): string =>
    formatCredits(v as Parameters<typeof formatCredits>[0], decimals);
  return {
    spin: idle && canAfford,
    betDown: idle && values.length > 0 && coin > (values[0] ?? coin),
    betUp: idle && values.length > 0 && coin < (values.at(-1) ?? coin),
    refill: idle && balance !== null && balance < minimumBet,
    retry: snapshot.state === "ERROR" && snapshot.lastError !== null,
    status: STATUS[snapshot.state],
    balance: shown === null ? "—" : fmt(shown),
    bet: config === undefined ? "—" : fmt(bet),
    error: snapshot.lastError?.message ?? null,
  };
}

const STATUS: Record<ControllerSnapshot["state"], string> = {
  BOOT: "Starting",
  LOADING_ASSETS: "Loading",
  CONNECTING: "Connecting to the game service",
  RECOVERING: "Restoring your unfinished round",
  IDLE: "Ready",
  REQUESTING: "Spinning",
  PRESENTING: "Showing result",
  FEATURE_INTRO: "Free spins",
  FEATURE_REQUESTING: "Free spin",
  FEATURE_PRESENTING: "Free spin result",
  FEATURE_OUTRO: "Free spins complete",
  AWAITING_ACK: "Finishing round",
  ERROR: "Something went wrong",
};

/** Next selectable coin value in `direction`, or null at the end of the range. */
export function stepCoinValue(
  values: readonly number[],
  current: number,
  direction: -1 | 1,
): number | null {
  const index = values.indexOf(current);
  if (index < 0) return values[0] ?? null;
  return values[index + direction] ?? null;
}
