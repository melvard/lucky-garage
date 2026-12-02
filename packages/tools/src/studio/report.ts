import { analyticRound, compileModel, toFractionString, toNumber } from "@lucky-garage/math";
import type { ValidatedConfig } from "@lucky-garage/domain";

/**
 * The math summary recomputed for every valid draft, and required before a
 * version can be activated. Exact (rational) and independent of strip
 * length: base and free spins analytically, the feature through its Markov
 * chain (`analyticRound`). Variance, hit frequency and the full distribution
 * need enumeration and live in the laboratory.
 */
export interface StudioReport {
  readonly totalBetCoins: number;
  readonly rtp: { readonly exact: string; readonly value: number };
  readonly rtpBase: number;
  readonly rtpFeature: number;
  /** 1 / P(trigger): on average one feature every this many base spins (null: unreachable). */
  readonly triggerEvery: number | null;
  readonly freeSpinsPerTrigger: number;
  readonly computeMs: number;
}

export function studioReport(
  config: ValidatedConfig,
  now: () => number = () => performance.now(),
): StudioReport {
  const start = now();
  const r = analyticRound(compileModel(config));
  const p = toNumber(r.triggerProbability);
  return {
    totalBetCoins: r.totalBet,
    rtp: { exact: toFractionString(r.rtp), value: toNumber(r.rtp) },
    rtpBase: toNumber(r.rtpBase),
    rtpFeature: toNumber(r.rtpFeature),
    triggerEvery: p > 0 ? 1 / p : null,
    freeSpinsPerTrigger: toNumber(r.expectedFreeSpinsPerTrigger),
    computeMs: now() - start,
  };
}

/**
 * Advisory notes on a report. They never block activation: bounded
 * parameters already keep a configuration sane, and the studio is not a tool
 * for steering RTP towards a target.
 */
export function reportNotes(report: StudioReport): string[] {
  const notes: string[] = [];
  if (report.rtp.value > 1)
    notes.push("RTP above 100%: on average this configuration returns more than it takes.");
  if (report.rtp.value < 0.85) notes.push("RTP below 85%: far below typical published games.");
  if (report.triggerEvery === null) notes.push("The base game cannot trigger free spins.");
  return notes;
}
