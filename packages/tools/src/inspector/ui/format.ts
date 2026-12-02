import { formatCredits } from "@lucky-garage/domain";
import type { Minor } from "@lucky-garage/domain";
import type { InspectorState } from "../model.js";

export const decimalsOf = (state: InspectorState): number =>
  state.snapshot.config?.config.stake.creditDecimals ?? 2;

export const credits = (amount: Minor | bigint | null | undefined, decimals: number): string =>
  amount === null || amount === undefined ? "—" : formatCredits(amount as Minor, decimals);

export const clock = (at: number): string => {
  const d = new Date(at);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
};

/** JSON with bigint support (money), for detail views. */
export const json = (value: unknown): string =>
  JSON.stringify(
    value ?? null,
    (_k, v: unknown) => (typeof v === "bigint" ? `${v.toString()}n` : v),
    2,
  );

export const short = (id: string | null | undefined, n = 10): string => (id ?? "—").slice(0, n);
