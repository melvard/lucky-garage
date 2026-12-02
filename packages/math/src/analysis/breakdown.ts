import type { GameMode } from "@lucky-garage/domain";
import type { Model } from "../model.js";
import { ZERO_R, add, div, mul, rational } from "../rational.js";
import type { Rational } from "../rational.js";
import { analyticExpectation } from "./analytic.js";
import { analyticRound } from "./analytic-round.js";
import { buildTables } from "./tables.js";

/**
 * Exact RTP breakdown: how much each line pay (symbol × match count) and each
 * scatter pay contributes, in the base game and in free spins.
 *
 * Base game: the analytic tuple sum of `analyticExpectation`, attributed to
 * the pay that wins (the symbol pay, or the wild pay when that is higher,
 * exactly as `lineWinOf` decides). Every payline has the same distribution,
 * so a line component contributes lineCount · E[pay]/B = E[pay] per round.
 *
 * Free spins: a free spin's components are scaled by the expected number of
 * free spins per round, E[S] = Σ_k P(K = k) · E[N_{a_k}] (Wald's identity,
 * see `analyticRound`), and by the feature multiplier.
 *
 * The components sum exactly to the round RTP (tested).
 */
export interface RtpComponent {
  readonly mode: GameMode;
  readonly kind: "line" | "scatter";
  /** Symbol index (line pays) or null (scatter pays). */
  readonly symbol: number | null;
  /** Match count (line) or scatter count. */
  readonly count: number;
  /** Contribution to the round RTP. */
  readonly rtp: Rational;
}

export interface RtpBreakdown {
  readonly components: readonly RtpComponent[];
  readonly rtp: Rational;
  /** E[free spins per round]. */
  readonly freeSpinsPerRound: Rational;
}

/** Line pay and the (symbol, count) that earns it; mirrors `lineWinOf`. */
export function attributedLineWin(
  xs: readonly number[],
  wild: number,
  isRegular: Uint8Array,
  pays: Int32Array,
  stride: number,
): { pay: number; symbol: number; count: number } {
  let wildRun = 0;
  while (wildRun < xs.length && xs[wildRun] === wild) wildRun += 1;
  const wildPay = wildRun > 0 ? (pays[wild * stride + wildRun] ?? 0) : 0;
  if (wildRun === xs.length) return { pay: wildPay, symbol: wild, count: wildRun };
  const target = xs[wildRun] ?? -1;
  if (isRegular[target] !== 1) return { pay: wildPay, symbol: wild, count: wildRun };
  let count = wildRun + 1;
  while (count < xs.length && (xs[count] === target || xs[count] === wild)) count += 1;
  const symbolPay = pays[target * stride + count] ?? 0;
  return symbolPay >= wildPay
    ? { pay: symbolPay, symbol: target, count }
    : { pay: wildPay, symbol: wild, count: wildRun };
}

function modeComponents(model: Model, mode: GameMode, scale: Rational): RtpComponent[] {
  const t = buildTables(model, mode);
  const strips = model.strips[mode];
  const stride = model.reels + 1;
  const counts = strips.map((strip) => {
    const c = new Array<number>(model.symbols.length).fill(0);
    for (const s of strip) c[s] = (c[s] ?? 0) + 1;
    return c;
  });
  const present = counts.map((c) => c.flatMap((n, s) => (n > 0 ? [s] : [])));
  // weighted[symbol][count] = Σ pay · Π counts (exact in Number: bounded as in analytic.ts).
  const weighted = Array.from({ length: model.symbols.length }, () =>
    new Array<number>(stride).fill(0),
  );
  const xs = new Array<number>(model.reels).fill(0);
  const visit = (reel: number, weight: number): void => {
    if (reel === model.reels) {
      const w = attributedLineWin(xs, t.wild, t.isRegular, t.pays, stride);
      if (w.pay > 0) {
        const row = weighted[w.symbol] as number[];
        row[w.count] = (row[w.count] ?? 0) + weight * w.pay;
      }
      return;
    }
    for (const s of present[reel] ?? []) {
      xs[reel] = s;
      visit(reel + 1, weight * (counts[reel]?.[s] ?? 0));
    }
  };
  visit(0, 1);
  const combinations = strips.reduce((p, s) => p * BigInt(s.length), 1n);
  const m = rational(t.multiplier);
  const out: RtpComponent[] = [];
  weighted.forEach((row, symbol) => {
    row.forEach((sum, count) => {
      if (sum === 0) return;
      if (!Number.isSafeInteger(sum)) throw new RangeError("Breakdown exceeded exact range");
      // lineCount lines × E[pay] / B (B = lineCount) = E[pay] per round, × multiplier.
      const rtp = mul(mul(rational(BigInt(sum), combinations), m), scale);
      out.push({ mode, kind: "line", symbol, count, rtp });
    });
  });
  const analytic = analyticExpectation(model, mode);
  const B = rational(model.lineCount);
  analytic.scatterDistribution.forEach((p, k) => {
    const coins = t.scatterCoins[Math.min(k, model.reels)] ?? 0;
    if (coins === 0 || p.num === 0n) return;
    const rtp = mul(div(mul(mul(p, rational(coins)), m), B), scale);
    out.push({ mode, kind: "scatter", symbol: null, count: k, rtp });
  });
  return out;
}

export function rtpBreakdown(model: Model): RtpBreakdown {
  const round = analyticRound(model);
  const freeSpinsPerRound = round.expectedFreeSpinsPerRound;
  const components = [
    ...modeComponents(model, "base", rational(1)),
    ...modeComponents(model, "free", freeSpinsPerRound),
  ];
  const rtp = components.reduce((acc, c) => add(acc, c.rtp), ZERO_R);
  return { components, rtp, freeSpinsPerRound };
}
