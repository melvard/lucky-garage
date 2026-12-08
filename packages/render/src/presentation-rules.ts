import { formatCredits } from "@lucky-garage/domain";
import type { GameConfig, Minor, RoundView, SpinRecord, SymbolId } from "@lucky-garage/domain";

/**
 * Presentation rules that keep the game honest (docs/GAME_RULES.md, fair play):
 *
 * - A win smaller than or equal to the bet is a net loss or break-even. It is
 *   shown plainly as an amount returned, with no celebration.
 * - Celebration scales with the win relative to the stake, never with time
 *   played, balance or anything about the player.
 */
export type WinPresentation = "none" | "returned" | "win" | "big";

/** `big` from this multiple of the stake. */
export const BIG_WIN_MULTIPLE = 10;

export function winPresentation(winCoins: number, stakeCoins: number): WinPresentation {
  if (winCoins <= 0) return "none";
  if (winCoins <= stakeCoins) return "returned";
  return winCoins >= stakeCoins * BIG_WIN_MULTIPLE ? "big" : "win";
}

export function winLabel(kind: WinPresentation, amount: string): string {
  switch (kind) {
    case "none":
      return "";
    case "returned":
      return `Returned ${amount}`;
    case "win":
      return `Win ${amount}`;
    case "big":
      return `Big win ${amount}`;
  }
}

export function credits(amount: Minor, config: GameConfig): string {
  return formatCredits(amount, config.stake.creditDecimals);
}

export function symbolName(config: GameConfig, id: SymbolId): string {
  return config.symbols.find((s) => s.id === id)?.name ?? id;
}

/** Text for screen readers after a spin stops (also used by the inspector log). */
export function describeSpin(spin: SpinRecord, round: RoundView, config: GameConfig): string {
  const reels = spin.window
    .map(
      (column, reel) =>
        `reel ${reel + 1}: ${column.map((id) => symbolName(config, id)).join(", ")}`,
    )
    .join("; ");
  const parts = [`${spin.mode === "free" ? `Free spin ${spin.index}` : "Spin"} result. ${reels}.`];
  for (const w of spin.lineWins) {
    parts.push(`Line ${w.paylineId}: ${w.count} ${symbolName(config, w.symbol)}.`);
  }
  if (spin.scatter.pay > 0 || spin.scatter.freeSpinsAwarded > 0) {
    parts.push(`${spin.scatter.count} scatters.`);
  }
  if (spin.added > 0) parts.push(`${spin.added} free spins added.`);
  if (spin.retrigger === "capped") parts.push("Retrigger limit reached: no spins added.");
  const amount = credits(spin.win, config);
  parts.push(spin.winCoins > 0 ? `Spin win ${amount} credits.` : "No win.");
  if (round.feature !== null && spin.mode === "free") {
    const held = round.feature.sticky?.length ?? 0;
    if (held > 0) parts.push(`${held} ${held === 1 ? "wild" : "wilds"} held in place.`);
    parts.push(`${round.feature.remaining} free spins remaining.`);
  }
  return parts.join(" ");
}

export function describeRoundEnd(round: RoundView, config: GameConfig): string {
  const kind = winPresentation(round.winCoins, round.stakeCoins);
  const bet = credits(round.stake, config);
  if (kind === "none") return `Round over. No win. Bet ${bet} credits.`;
  const amount = credits(round.win, config);
  return kind === "returned"
    ? `Round over. ${amount} credits returned on a bet of ${bet}.`
    : `Round over. Won ${amount} credits on a bet of ${bet}.`;
}
